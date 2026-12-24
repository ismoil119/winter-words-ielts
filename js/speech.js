// Озвучка слов (ElevenLabs MP3 из /audio/<слово>.mp3 с fallback на en-US SpeechSynthesis)
// и улучшенный движок распознавания/оценки американского произношения (en-US).
(function (root) {
  "use strict";

  const hasWindow = typeof window !== "undefined";
  const SR = hasWindow ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const synth = hasWindow && "speechSynthesis" in window ? window.speechSynthesis : null;

  // ---------- Нормализация и фонетический скелет ----------
  function slugify(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9-]/g, "");
  }

  function normalizeText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[-_’'`]/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function collapse(s) {
    return normalizeText(s).replace(/\s+/g, "");
  }

  // Лёгкий фонетический скелет для частых опечаток/ошибок SpeechRecognition (th/t, v/w, ph/f, z/s, ize/ise, double letters)
  function phoneticSkeleton(s) {
    return collapse(s)
      .replace(/ize$/g, "ise")
      .replace(/ization$/g, "isation")
      .replace(/ph/g, "f")
      .replace(/th/g, "t")
      .replace(/qu/g, "kw")
      .replace(/ck/g, "k")
      .replace(/c([eiy])/g, "s$1")
      .replace(/c/g, "k")
      .replace(/w/g, "v")
      .replace(/z/g, "s")
      .replace(/y/g, "i")
      .replace(/([a-z])\1+/g, "$1")
      .replace(/al([bcdfghjklmnpqrstvwxz])/g, "ol$1")
      .replace(/ologi$/g, "olg");
  }

  // Срез базовых суффиксов для сравнения корня (-s, -es, -ies/-y, -ed, -d, -ing)
  function stemVariants(word) {
    const w = collapse(word);
    const out = new Set([w]);
    if (w.length <= 3) return [...out];
    if (w.endsWith("ies") && w.length > 4) out.add(w.slice(0, -3) + "y");
    if (w.endsWith("ing") && w.length > 5) {
      out.add(w.slice(0, -3));
      out.add(w.slice(0, -3) + "e");
    }
    if (w.endsWith("ed") && w.length > 4) {
      out.add(w.slice(0, -2));
      out.add(w.slice(0, -1));
    }
    if (w.endsWith("es") && w.length > 4) {
      out.add(w.slice(0, -2));
      out.add(w.slice(0, -1));
    }
    if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) {
      out.add(w.slice(0, -1));
    }
    // Также нормализация -ize / -ise
    for (const v of [...out]) {
      if (v.endsWith("ize")) out.add(v.slice(0, -3) + "ise");
      if (v.endsWith("ise")) out.add(v.slice(0, -3) + "ize");
      if (v.endsWith("our")) out.add(v.slice(0, -3) + "or");
      if (v.endsWith("or") && v.length > 4) out.add(v.slice(0, -2) + "our");
    }
    return [...out].filter((v) => v.length >= 2);
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[n];
  }

  function levSim(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    const maxLen = Math.max(a.length, b.length);
    return 1 - levenshtein(a, b) / maxLen;
  }

  // Извлекаем кандидатов из фразы: вся строка слитно + отдельные токены + биграммы + триграммы
  function candidateForms(transcript) {
    const norm = normalizeText(transcript);
    if (!norm) return [];
    const tokens = norm.split(" ").filter(Boolean);
    const cands = new Set([tokens.join("")]);
    if (tokens.length <= 8) {
      for (let i = 0; i < tokens.length; i++) {
        cands.add(tokens[i]);
        if (i + 1 < tokens.length) cands.add(tokens[i] + tokens[i + 1]);
        if (i + 2 < tokens.length) cands.add(tokens[i] + tokens[i + 1] + tokens[i + 2]);
      }
    }
    return [...cands].filter(Boolean);
  }

  function thresholdsFor(targetLen) {
    if (targetLen <= 5) return { sim: 0.72, phon: 1.0, exactPhonOnly: true };
    if (targetLen <= 8) return { sim: 0.74, phon: 0.80, exactPhonOnly: false };
    return { sim: 0.76, phon: 0.80, exactPhonOnly: false };
  }

  function scoreOne(targetClean, candidate) {
    const targetStems = stemVariants(targetClean);
    const candStems = stemVariants(candidate);
    const targetPhon = phoneticSkeleton(targetClean);
    const candPhon = phoneticSkeleton(candidate);

    let bestSim = levSim(candidate, targetClean);
    let bestPhon = levSim(candPhon, targetPhon);

    // Сравнение корней (например, terminologies vs terminology, fluctuated vs fluctuate)
    for (const ts of targetStems) {
      for (const cs of candStems) {
        const s = levSim(cs, ts);
        if (s > bestSim) bestSim = s;
        const ps = levSim(phoneticSkeleton(cs), phoneticSkeleton(ts));
        if (ps > bestPhon) bestPhon = ps;
      }
    }

    // Точное совпадение подстроки для коротких слов внутри фразы (например, "say subtle")
    if (targetClean.length >= 4 && candidate === targetClean) {
      bestSim = 1;
      bestPhon = 1;
    }

    return { sim: bestSim, phon: bestPhon };
  }

  /**
   * Оценка произношения по ВСЕМ альтернативам Web Speech API.
   * @param {string} target — целевое английское слово
   * @param {Array<string|{transcript:string,confidence?:number}>} alternatives — список вариантов
   */
  function scorePronunciation(target, alternatives) {
    const targetClean = collapse(target);
    const th = thresholdsFor(targetClean.length);
    const list = (Array.isArray(alternatives) ? alternatives : [alternatives])
      .map((a) => (typeof a === "string" ? { transcript: a, confidence: 0 } : a || {}))
      .filter((a) => normalizeText(a.transcript).length > 0);

    if (!list.length || !targetClean) {
      return {
        passed: false,
        scorePct: 0,
        bestHeard: "",
        similarity: 0,
        phoneticSimilarity: 0,
        thresholdPct: Math.round(th.sim * 100),
      };
    }

    let best = {
      passed: false,
      score: -1,
      sim: 0,
      phon: 0,
      heard: list[0].transcript || "",
    };

    for (const alt of list) {
      const forms = candidateForms(alt.transcript);
      for (const cand of forms) {
        // Не даём коротким случайным предлогам ("a", "to") проходить длинное слово
        if (targetClean.length >= 5 && cand.length < Math.ceil(targetClean.length * 0.45)) continue;
        const { sim, phon } = scoreOne(targetClean, cand);
        const passed = th.exactPhonOnly
          ? sim >= th.sim || phon === 1.0
          : sim >= th.sim || phon >= th.phon;
        const combined = Math.max(sim, phon * (th.exactPhonOnly ? 0.92 : 0.96));
        if (
          (passed && !best.passed) ||
          (passed === best.passed && combined > best.score)
        ) {
          best = { passed, score: combined, sim, phon, heard: alt.transcript };
        }
      }
    }

    // Если все токены были слишком короткими (например, услышано только "a"), показываем первый transcript
    if (best.score < 0) {
      const first = list[0].transcript;
      const { sim, phon } = scoreOne(targetClean, collapse(first));
      best = { passed: false, score: Math.max(sim, phon), sim, phon, heard: first };
    }

    const scorePct = Math.round(Math.max(0, Math.min(1, best.score)) * 100);
    return {
      passed: best.passed,
      scorePct,
      bestHeard: String(best.heard || "").trim(),
      similarity: Number(best.sim.toFixed(3)),
      phoneticSimilarity: Number(best.phon.toFixed(3)),
      thresholdPct: Math.round(th.sim * 100),
    };
  }

  function matches(transcript, target) {
    return scorePronunciation(target, [transcript]).passed;
  }

  // ---------- Воспроизведение (ElevenLabs MP3 → fallback Web Speech en-US) ----------
  let currentAudio = null;
  let usVoice = null;

  function pickUsVoice() {
    if (!synth) return null;
    try {
      const all = synth.getVoices() || [];
      const us = all.filter((v) => /^en[-_]US$/i.test(v.lang));
      const pref = ["Google US English", "Microsoft Aria", "Microsoft Jenny", "Samantha", "Alex", "Microsoft Zira"];
      usVoice = pref.map((p) => us.find((v) => v.name && v.name.includes(p))).find(Boolean) || us[0] || null;
    } catch {
      usVoice = null;
    }
    return usVoice;
  }
  if (synth) {
    pickUsVoice();
    synth.addEventListener?.("voiceschanged", pickUsVoice);
  }

  function stopAudio() {
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {}
      currentAudio = null;
    }
    if (synth) {
      try {
        synth.cancel();
      } catch {}
    }
  }

  function speakFallback(text, opts = {}) {
    if (!synth) {
      if (opts.onend) opts.onend();
      return null;
    }
    if (!usVoice) pickUsVoice();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = "en-US";
      if (usVoice) u.voice = usVoice;
      u.rate = opts.rate ? Math.max(0.5, Math.min(1.5, opts.rate)) : 0.9;
      u.pitch = 1;
      if (opts.onend) {
        u.onend = opts.onend;
        u.onerror = opts.onend;
      }
      setTimeout(() => synth.speak(u), 30);
      return u;
    } catch {
      if (opts.onend) opts.onend();
      return null;
    }
  }

  function say(text, opts = {}) {
    if (!hasWindow) {
      if (opts.onend) opts.onend();
      return null;
    }
    stopAudio();
    const raw = String(text || "").trim();
    const slug = slugify(raw);
    const isSingleWord = /^[a-z0-9-]+$/i.test(raw) && slug.length > 0;
    if (!isSingleWord) {
      return speakFallback(raw, opts);
    }

    const src = location.protocol === "file:" ? `public/audio/${slug}.mp3` : `/audio/${slug}.mp3`;
    const audio = new Audio(src);
    audio.playbackRate = opts.rate ? Math.max(0.5, Math.min(1.5, opts.rate / 0.9)) : 1;
    currentAudio = audio;

    let handled = false;
    const fallback = () => {
      if (handled) return;
      handled = true;
      if (currentAudio === audio) currentAudio = null;
      speakFallback(raw, opts);
    };

    audio.onended = () => {
      if (handled) return;
      handled = true;
      if (currentAudio === audio) currentAudio = null;
      if (opts.onend) opts.onend();
    };
    audio.onerror = fallback;
    audio.play().catch((err) => {
      if (err && err.name === "NotAllowedError") {
        if (currentAudio === audio) currentAudio = null;
        if (opts.onend) opts.onend();
        return;
      }
      fallback();
    });
    return audio;
  }

  // ---------- Распознавание речи (en-US, anti-echo, interim, grace window, watchdog) ----------
  let active = null;
  let startDelayTimer = null;
  let graceTimer = null;
  let watchdogTimer = null;

  function clearTimers() {
    if (startDelayTimer) { clearTimeout(startDelayTimer); startDelayTimer = null; }
    if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
    if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
  }

  function listen({ onInterim, onResult, onError, onEnd, onStart } = {}) {
    if (!SR) {
      onError && onError("unsupported");
      return null;
    }
    stop();
    stopAudio();

    const r = new SR();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 5;
    active = r;

    let finalized = false;
    let bestFinal = [];
    let bestInterim = [];
    let hasError = false;

    const finish = (errCode) => {
      if (finalized || r._aborted) return;
      finalized = true;
      clearTimers();
      if (active === r) active = null;

      const alts = bestFinal.length ? bestFinal : bestInterim;
      if (alts.length) {
        const first = alts[0];
        onResult && onResult(first.transcript, first.confidence, alts);
      } else if (errCode) {
        onError && onError(errCode);
      } else if (!hasError) {
        onError && onError("no-speech");
      }
      onEnd && onEnd();
    };

    r.onresult = (e) => {
      if (r._aborted || finalized) return;
      const interimList = [];
      const finalList = [];

      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        for (let k = 0; k < res.length; k++) {
          const item = { transcript: String(res[k].transcript || "").trim(), confidence: res[k].confidence || 0 };
          if (!item.transcript) continue;
          if (res.isFinal) finalList.push(item);
          else interimList.push(item);
        }
      }

      if (interimList.length) {
        bestInterim = interimList;
        onInterim && onInterim(interimList[0].transcript);
      }
      if (finalList.length) {
        bestFinal = finalList;
        finish();
      }
    };

    r.onspeechend = () => {
      if (r._aborted || finalized) return;
      if (!graceTimer) {
        graceTimer = setTimeout(() => {
          try { r.stop(); } catch {}
          graceTimer = setTimeout(() => finish(), 150);
        }, 350);
      }
    };

    r.onerror = (e) => {
      if (r._aborted || finalized) return;
      hasError = true;
      // Если уже успели поймать interim/final при "no-speech" — используем его вместо ошибки
      if (e.error === "no-speech" && (bestFinal.length || bestInterim.length)) {
        finish();
        return;
      }
      finish(e.error);
    };

    r.onend = () => {
      if (r._aborted || finalized) return;
      // Короткое окно ожидания 350ms, чтобы не обрезать последние кадры одиночного слова
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = setTimeout(() => finish(), 350);
    };

    // Пауза 200ms после остановки аудио, чтобы микрофон не записал эхо из динамиков
    startDelayTimer = setTimeout(() => {
      if (r._aborted || finalized) return;
      try {
        r.start();
        onStart && onStart();
        // Watchdog 7 секунд (для мобильного Chrome / iOS Safari)
        watchdogTimer = setTimeout(() => {
          if (r._aborted || finalized) return;
          try { r.stop(); } catch {}
          graceTimer = setTimeout(() => finish(), 350);
        }, 7000);
      } catch (err) {
        hasError = true;
        finish("start-failed");
      }
    }, 200);

    return r;
  }

  function stop() {
    clearTimers();
    stopAudio();
    if (active) {
      active._aborted = true;
      try {
        active.abort();
      } catch {}
      active = null;
    }
  }

  const API = {
    say,
    stopAudio,
    listen,
    stop,
    matches,
    scorePronunciation,
    normalize: normalizeText,
    normalizeText,
    collapse,
    phoneticSkeleton,
    levenshtein,
    levSim,
    slugify,
    srSupported: !!SR,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (root) {
    root.Speech = API;
  }
})(typeof window !== "undefined" ? window : globalThis);
