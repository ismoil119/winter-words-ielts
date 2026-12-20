// Озвучка слов (реальные MP3 от ElevenLabs из /audio/<слово>.mp3) и распознавание речи (SpeechRecognition, en-US)
(function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // Варианты написания и частые омофоны распознавания en-US для слов из базы IELTS B2–C1
  const ALIASES = {
    analyze: ["analyse"],
    emphasize: ["emphasise"],
    scrutinize: ["scrutinise"],
    urbanize: ["urbanise"],
    synchronize: ["synchronise"],
    enrollment: ["enrolment"],
    memorization: ["memorisation"],
    soar: ["sore"],
    plateau: ["plateaus"],
    biometric: ["biometrics"],
    extracurricular: ["extra curricular"],
    interdisciplinary: ["inter disciplinary"],
    postgraduate: ["post graduate"],
    cybersecurity: ["cyber security"],
    biodegradable: ["bio degradable"],
    cardiovascular: ["cardio vascular"],
    subterranean: ["sub terranean"],
    overcrowded: ["over crowded"],
    outsource: ["out source"],
    outdated: ["out dated"],
    breakthrough: ["break through"],
    watershed: ["water shed"],
    landfill: ["land fill"],
    wetland: ["wet land"],
    blueprint: ["blue print"],
    bandwidth: ["band width"],
    malfunction: ["mal function"],
    streamline: ["stream line"],
    bipartisan: ["bi partisan"],
    reforestation: ["re forestation"],
    deforestation: ["de forestation"],
    minimize: ["minimise"],
    jeopardize: ["jeopardise"],
    endeavor: ["endeavour"],
    throwaway: ["throw away"],
    safeguard: ["safe guard"],
    painstaking: ["pains taking"],
    onshore: ["on shore"],
    benchmark: ["bench mark"],
    highlight: ["high light"],
    offset: ["off set"],
    drawback: ["draw back"],
    output: ["out put"],
    unchallenged: ["un challenged"],
    untouched: ["un touched"],
  };

  function normalize(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z\s'-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function matches(transcript, target) {
    const h = normalize(transcript);
    const t = normalize(target);
    if (!h || !t) return false;
    if (h === t) return true;
    if (t.endsWith("ize") && h === t.slice(0, -3) + "ise") return true;
    if (h.replace(/\s+/g, "") === t) return true;
    const list = ALIASES[t];
    return Array.isArray(list) && list.includes(h);
  }

  let currentAudio = null;

  function stopAudio() {
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch (e) {}
      currentAudio = null;
    }
  }

  function say(text, opts = {}) {
    stopAudio();
    const clean = String(text || "").trim().toLowerCase();
    if (!/^[a-z]+$/.test(clean)) {
      if (opts.onend) opts.onend();
      return null;
    }
    const src = location.protocol === "file:" ? `public/audio/${clean}.mp3` : `/audio/${clean}.mp3`;
    const audio = new Audio(src);
    audio.playbackRate = opts.rate ? Math.max(0.5, Math.min(1.5, opts.rate / 0.9)) : 1;
    currentAudio = audio;
    if (opts.onend) {
      audio.onended = opts.onend;
      audio.onerror = opts.onend;
    }
    audio.play().catch((err) => {
      if (currentAudio === audio) currentAudio = null;
      if (err && err.name !== "NotAllowedError" && window.toast) {
        toast(`Не удалось воспроизвести /audio/${clean}.mp3`);
      }
      if (opts.onend) opts.onend();
    });
    return audio;
  }

  let active = null;
  function listen({ onResult, onError, onEnd }) {
    if (!SR) {
      onError && onError("unsupported");
      return null;
    }
    stopAudio();
    stop();
    const r = new SR();
    r.lang = "en-US"; // жёстко американский английский
    r.interimResults = false;
    r.continuous = false;
    r.maxAlternatives = 3;
    let got = false;
    r.onresult = (e) => {
      if (r._aborted) return;
      got = true;
      const res = e.results[0];
      const alt = res[0];
      const alts = Array.from(res).map((a) => ({ transcript: a.transcript, confidence: a.confidence }));
      onResult && onResult(alt.transcript, alt.confidence, alts);
    };
    r.onerror = (e) => {
      if (r._aborted) return;
      got = true;
      onError && onError(e.error);
    };
    r.onend = () => {
      if (active === r) active = null;
      if (r._aborted) return;
      if (!got) onError && onError("no-speech");
      onEnd && onEnd();
    };
    try {
      r.start();
      active = r;
    } catch (err) {
      onError && onError("start-failed");
    }
    return r;
  }

  function stop() {
    stopAudio();
    if (active) {
      active._aborted = true;
      try {
        active.abort();
      } catch (e) {}
      active = null;
    }
  }

  window.Speech = { say, listen, stop, matches, normalize, srSupported: !!SR };
})();
