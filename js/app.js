// Снежный словарь — логика приложения: отдельные аккаунты (localStorage), языки RU/UZ/EN, 50 уровней × 10 слов
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const sample = (a, n) => shuffle(a).slice(0, n);
  const range = (n) => [...Array(n).keys()];
  const wordRe = (w) => {
    const base = String(w || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stem = base.endsWith("e")
      ? base.slice(0, -1) + "(?:e|ed|es|ing)?"
      : base + "(?:s|es|ed|ing)?";
    return new RegExp(`\\b${stem}\\b`, "i");
  };
  const scrollTop = () => window.scrollTo({ top: 0, behavior: "smooth" });

  // Распаковка всех 500 слов B2+/C1 (RU + UZ + EN definition)
  const VOCAB_VERSION = window.VOCAB_VERSION || "2.0-b2c1";
  const W = window.LEVELS.map((L) =>
    L.words.map((a) => ({
      id: a.id,
      level: a.level,
      cefr: a.cefr || "B2",
      w: a.w,
      slug: a.slug || a.w.toLowerCase().replace(/[^a-z0-9-]/g, ""),
      pos: a.pos || "",
      t: a.t || "",
      ru: a.ru,
      uz: a.uz || a.ru,
      def: a.def || a.syn,
      syn: a.syn || (a.synonyms && a.synonyms[0]) || "",
      synonyms: Array.isArray(a.synonyms) ? a.synonyms : (a.syn ? [a.syn] : []),
      ex: a.ex,
      imageQuery: a.imageQuery || "",
      audioFile: a.audioFile || `${(a.slug || a.w).toLowerCase()}.mp3`,
    }))
  );
  const TOTAL = W.length;

  // ---------- Аккаунты и изолированное хранилище прогресса ----------
  const ACCOUNTS_KEY = "winter_words_accounts";
  const CURRENT_USER_KEY = "winter_words_current_user";
  const GLOBAL_LANG_KEY = "winter_words_lang";
  const USER_PREFIX = "winter_words_user_";

  const DEF = {
    vocabVersion: VOCAB_VERSION,
    name: "Snow Learner",
    avatar: "preset:penguin",
    lang: "ru",
    xp: 0,
    completed: [],
    unlockAll: false,
    streak: 0,
    bestStreak: 0,
    perfect: 0,
    synGames: 0,
    synCorrect: 0,
    synBest: 0,
  };

  function hashPin(username, pin) {
    const str = `${username.toLowerCase()}::${pin}::winter2026`;
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function loadAccounts() {
    try {
      const list = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  function saveAccounts(list) {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    } catch {
      toast(tr().storageFull);
    }
  }

  function loadUserProgress(username) {
    try {
      const raw = JSON.parse(localStorage.getItem(USER_PREFIX + username) || "{}");
      const safeCompleted = Array.isArray(raw.completed)
        ? [...new Set(raw.completed.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < TOTAL))]
        : [];
      const migrated = {
        ...DEF,
        ...raw,
        completed: safeCompleted,
        vocabVersion: VOCAB_VERSION,
      };
      if (raw.vocabVersion !== VOCAB_VERSION) {
        try { localStorage.setItem(USER_PREFIX + username, JSON.stringify(migrated)); } catch {}
      }
      return migrated;
    } catch {
      return { ...DEF, completed: [], vocabVersion: VOCAB_VERSION };
    }
  }

  let currentUser = localStorage.getItem(CURRENT_USER_KEY) || "";
  let globalLang = localStorage.getItem(GLOBAL_LANG_KEY) || "ru";
  if (!window.I18N[globalLang]) globalLang = "ru";

  // Проверяем, существует ли сохранённый текущий аккаунт
  if (currentUser && !loadAccounts().some((a) => a.username === currentUser)) {
    currentUser = "";
    localStorage.removeItem(CURRENT_USER_KEY);
  }

  let S = currentUser ? loadUserProgress(currentUser) : { ...DEF, lang: globalLang, completed: [] };

  function lang() {
    const l = currentUser ? S.lang : globalLang;
    return window.I18N[l] ? l : "ru";
  }
  function tr() {
    return window.I18N[lang()];
  }
  function meaning(w) {
    const l = lang();
    return l === "uz" ? w.uz : l === "en" ? w.def : w.ru;
  }
  function synMeaning(item) {
    const l = lang();
    return l === "uz" ? item.uz : l === "en" ? item.def : item.ru;
  }

  function save() {
    if (!currentUser) return;
    try {
      localStorage.setItem(USER_PREFIX + currentUser, JSON.stringify(S));
    } catch {
      toast(tr().storageFull);
    }
  }

  function setLanguage(newLang) {
    if (!window.I18N[newLang]) return;
    globalLang = newLang;
    try { localStorage.setItem(GLOBAL_LANG_KEY, newLang); } catch {}
    if (currentUser) {
      S.lang = newLang;
      save();
    }
    render({ silentAudio: true });
  }

  // ---------- Общие UI-помощники ----------
  const app = $("#app");
  let view = currentUser ? "levels" : "auth";
  let authMode = loadAccounts().length ? "login" : "register";
  let authPrefill = "";
  let session = null;
  let syn = null;

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }
  window.toast = toast;

  function addXP(n, fromEl) {
    if (n <= 0 || !currentUser) return;
    S.xp += n;
    save();
    $("#xpValue").textContent = S.xp;
    const chip = $("#xpChip");
    chip.classList.remove("bump");
    void chip.offsetWidth;
    chip.classList.add("bump");
    if (fromEl) {
      const r = fromEl.getBoundingClientRect();
      const f = document.createElement("div");
      f.className = "float-xp";
      f.textContent = `+${n} XP`;
      f.style.left = Math.max(8, Math.min(window.innerWidth - 90, r.left + r.width / 2 - 30)) + "px";
      f.style.top = Math.max(12, r.top - 10) + "px";
      document.body.appendChild(f);
      setTimeout(() => f.remove(), 1000);
    }
  }

  function progress(i, n, label) {
    return `<div class="progress-row"><div class="bar"><div style="width:${(i / n) * 100}%"></div></div><div class="bar-label"><span>${esc(label)}</span><span>${i} / ${n}</span></div></div>`;
  }
  const highlight = (ex, w) => ex.replace(wordRe(w), (m) => `<mark>${m}</mark>`);

  function renderNav() {
    const T = tr();
    document.documentElement.lang = lang();
    document.title = T.pageTitle;
    $("#logoText").innerHTML = `${esc(T.logoA)}<b>${esc(T.logoB)}</b>`;
    $("#tabLevelsText").textContent = T.tabLevels;
    $("#tabSynText").textContent = T.tabSyn;
    $("#tabSynShortText").textContent = T.tabSynShort;
    $("#xpChip").title = T.xpTitle;
    $("#profileBtn").setAttribute("aria-label", T.profileAria);
    $("#logoutBtn").setAttribute("aria-label", T.logoutAria);
    $("#logoutBtn").title = `${T.switchAccount} (@${currentUser})`;

    $$(".lang-btn").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang()));

    const logged = !!currentUser;
    $("#navTabs").hidden = !logged;
    $("#xpChip").hidden = !logged;
    $("#profileBtn").hidden = !logged;
    $("#logoutBtn").hidden = !logged;

    if (logged) {
      $("#xpValue").textContent = S.xp;
      $("#profileBtn").innerHTML = Art.avatarHTML(S.avatar);
      const active = view === "level" ? "levels" : view;
      $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.nav === active));
    }
  }

  function render(opts = {}) {
    if (!currentUser) view = "auth";
    renderNav();
    if (view === "auth") viewAuth();
    else if (view === "levels") viewLevels();
    else if (view === "synonyms") viewSyn();
    else if (view === "level") viewLevel(opts);
  }

  function navigate(to) {
    if (!currentUser) return;
    if (view === "level" && session && session.phase !== "result") {
      if (!confirm(tr().confirmLeave)) return;
    }
    Speech.stop();
    session = null;
    if (to === "synonyms" || view === "synonyms") syn = null;
    view = to;
    render();
    scrollTop();
  }

  function logoutAccount() {
    if (view === "level" && session && session.phase !== "result") {
      if (!confirm(tr().confirmLeave)) return;
    }
    Speech.stop();
    closeModal();
    session = null;
    syn = null;
    currentUser = "";
    localStorage.removeItem(CURRENT_USER_KEY);
    authMode = loadAccounts().length ? "login" : "register";
    view = "auth";
    render();
    scrollTop();
    toast(tr().authLoggedOut);
  }

  document.addEventListener("click", (e) => {
    const lb = e.target.closest("[data-lang]");
    if (lb) {
      setLanguage(lb.dataset.lang);
      return;
    }
    const n = e.target.closest("[data-nav]");
    if (n && currentUser) navigate(n.dataset.nav);
  });
  $("#profileBtn").addEventListener("click", () => currentUser && openProfile());
  $("#logoutBtn").addEventListener("click", () => currentUser && logoutAccount());

  document.addEventListener("keydown", (e) => {
    if ($(".modal-overlay")) {
      if (e.key === "Escape") closeModal();
      return;
    }
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if ((e.key === "Enter" && tag !== "BUTTON") || e.key === "ArrowRight") {
      const b = $("#next");
      if (b && !b.disabled && !b.hidden) {
        e.preventDefault();
        b.click();
      }
    } else if (e.key === "ArrowLeft") {
      const b = $("#prev");
      if (b) b.click();
    }
  });

  // ---------- Вход и регистрация аккаунтов ----------
  function loginAs(username) {
    currentUser = username;
    localStorage.setItem(CURRENT_USER_KEY, username);
    S = loadUserProgress(username);
    if (!window.I18N[S.lang]) S.lang = globalLang;
    globalLang = S.lang;
    try { localStorage.setItem(GLOBAL_LANG_KEY, S.lang); } catch {}
    session = null;
    syn = null;
    view = "levels";
    render();
    scrollTop();
  }

  function viewAuth() {
    const T = tr();
    const accounts = loadAccounts();
    const isReg = authMode === "register";

    app.innerHTML = `
      <section class="auth-card glass fade-in">
        <div class="result-emoji" style="font-size:3.2rem">❄️</div>
        <h1 class="stage-title">${esc(T.authWelcome)}</h1>
        <p class="stage-sub">${esc(T.authSub)}</p>

        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab ${!isReg ? "active" : ""}" data-amode="login">${esc(T.authTabLogin)}</button>
          <button type="button" class="auth-tab ${isReg ? "active" : ""}" data-amode="register">${esc(T.authTabReg)}</button>
        </div>

        <form class="auth-form" id="authForm" autocomplete="off">
          <div class="field">
            <label for="auLogin">${esc(T.authLoginLabel)}</label>
            <input class="text-input" id="auLogin" maxlength="20" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="${esc(T.authLoginPh)}" value="${esc(authPrefill)}" required />
          </div>
          ${isReg ? `
          <div class="field">
            <label for="auName">${esc(T.authNameLabel)}</label>
            <input class="text-input" id="auName" maxlength="24" placeholder="${esc(T.authNamePh)}" />
          </div>` : ""}
          <div class="field">
            <label for="auPin">${esc(T.authPinLabel)}</label>
            <input class="text-input" id="auPin" type="password" maxlength="24" placeholder="${esc(T.authPinPh)}" required />
          </div>
          <div class="auth-err" id="authErr"></div>
          <button class="btn" type="submit">${esc(isReg ? T.authSubmitReg : T.authSubmitLogin)}</button>
        </form>

        ${accounts.length ? `
        <div class="saved-accounts">
          <div class="saved-title">${esc(T.authSavedTitle)}</div>
          <div class="saved-list">
            ${accounts.map((a) => {
              const up = loadUserProgress(a.username);
              return `<button type="button" class="acc-chip" data-pick="${esc(a.username)}">
                <span class="acc-chip-av">${Art.avatarHTML(up.avatar)}</span>
                <span>@${esc(a.username)}</span>
              </button>`;
            }).join("")}
          </div>
        </div>` : ""}
      </section>`;

    $$("[data-amode]").forEach((b) => (b.onclick = () => {
      authMode = b.dataset.amode;
      render();
    }));

    $$("[data-pick]").forEach((b) => (b.onclick = () => {
      authPrefill = b.dataset.pick;
      authMode = "login";
      render();
      setTimeout(() => $("#auPin") && $("#auPin").focus(), 40);
    }));

    $("#authForm").onsubmit = (e) => {
      e.preventDefault();
      const errEl = $("#authErr");
      const rawLogin = ($("#auLogin").value || "").trim().toLowerCase();
      const pin = ($("#auPin").value || "").trim();

      if (!/^[a-z0-9_-]{2,20}$/.test(rawLogin)) {
        errEl.textContent = T.authErrLoginLen;
        return;
      }
      if (pin.length < 3) {
        errEl.textContent = T.authErrPinLen;
        return;
      }

      const list = loadAccounts();
      const found = list.find((a) => a.username === rawLogin);

      if (isReg) {
        if (found) {
          errEl.textContent = T.authErrExists;
          return;
        }
        const dispName = (($("#auName") && $("#auName").value) || "").trim() || rawLogin;
        const avatarKeys = Object.keys(Art.AVATARS);
        const pickAv = "preset:" + avatarKeys[list.length % avatarKeys.length];
        list.push({ username: rawLogin, pinHash: hashPin(rawLogin, pin), createdAt: Date.now() });
        saveAccounts(list);

        const fresh = { ...DEF, name: dispName, avatar: pickAv, lang: globalLang, completed: [] };
        localStorage.setItem(USER_PREFIX + rawLogin, JSON.stringify(fresh));
        authPrefill = "";
        loginAs(rawLogin);
        toast(tr().authCreated(rawLogin));
      } else {
        if (!found) {
          errEl.textContent = T.authErrNotFound;
          return;
        }
        if (found.pinHash !== hashPin(rawLogin, pin)) {
          errEl.textContent = T.authErrWrongPin;
          return;
        }
        authPrefill = "";
        loginAs(rawLogin);
        toast(tr().authLogged(S.name));
      }
    };
  }

  // ---------- Карта уровней ----------
  const isUnlocked = (i) => S.unlockAll || i === 0 || S.completed.includes(i - 1) || S.completed.includes(i);

  function viewLevels() {
    const T = tr();
    const done = S.completed.length;
    const current = range(TOTAL).find((i) => isUnlocked(i) && !S.completed.includes(i));
    app.innerHTML = `
      <section class="hero glass fade-in">
        <div>
          <h1>${esc(T.hello(S.name))}</h1>
          <p>${esc(T.heroDesc(TOTAL))}</p>
          <div class="hero-progress">
            <div class="bar"><div style="width:${(done / TOTAL) * 100}%"></div></div>
            <div class="bar-label"><span>${esc(T.levelsDone(done, TOTAL))}</span><span>${esc(T.wordsLearned(done * 10, TOTAL * 10))}</span></div>
          </div>
        </div>
        <div class="hero-actions">
          ${current !== undefined ? `<button class="btn" data-start="${current}">${esc(T.playLevel(current + 1))}</button>` : `<div class="btn good">${esc(T.allCompleted)}</div>`}
          <button class="btn ghost small" id="unlockAll">${esc(S.unlockAll ? T.lockBack : T.unlockAll)}</button>
        </div>
      </section>
      <div class="level-grid">
        ${window.LEVELS.map((L, i) => {
          const u = isUnlocked(i), d = S.completed.includes(i);
          const cls = d ? "done" : !u ? "locked" : i === current ? "current" : "";
          return `<button class="level-tile glass ${cls}" data-start="${i}" style="animation-delay:${Math.min(i * 12, 360)}ms" ${u ? "" : 'aria-disabled="true"'}>
            ${!u ? '<span class="lock-badge">🔒</span>' : ""}
            <span class="level-icon">${L.icon}</span>
            <span class="level-num">${esc(T.levelN(i + 1))}</span>
            <span class="level-meta">${esc(d ? T.levelPassed : u ? T.levelOpen : T.levelClosed)}</span>
          </button>`;
        }).join("")}
      </div>`;
    $$("[data-start]").forEach((b) => (b.onclick = () => {
      const i = +b.dataset.start;
      if (!isUnlocked(i)) return toast(tr().passPrevToast);
      startLevel(i);
    }));
    $("#unlockAll").onclick = () => {
      S.unlockAll = !S.unlockAll;
      save();
      render();
      toast(S.unlockAll ? tr().unlockedToast : tr().lockedToast);
    };
  }

  // ---------- Прохождение уровня ----------
  const MAIN = ["learn", "match", "spell", "context", "speak"];
  const REVIEW = ["reviewIntro", "learn", "spell", "translate", "speak"];

  function startLevel(i) {
    session = { level: i, review: false, round: 0, phase: "learn", queue: range(10), idx: 0, errors: new Set(), firstErrors: 0, everErrors: new Set(), cache: {} };
    view = "level";
    render();
    scrollTop();
  }
  const words = () => W[session.level];
  const cur = () => words()[session.queue[session.idx]];
  const addError = (qi) => session.errors.add(qi);

  function nextItem() {
    Speech.stop();
    session.idx++;
    if (session.idx >= session.queue.length) nextPhase();
    else render();
  }
  function nextPhase() {
    Speech.stop();
    const seq = session.review ? REVIEW : MAIN;
    const p = seq.indexOf(session.phase);
    session.idx = 0;
    session.cache = {};
    if (p < seq.length - 1) {
      session.phase = seq[p + 1];
      render();
      scrollTop();
    } else finishRound();
  }
  function finishRound() {
    if (session.errors.size === 0) return completeLevel();
    if (!session.review) session.firstErrors = session.errors.size;
    session.errors.forEach((e) => session.everErrors.add(e));
    session.queue = [...session.errors].sort((a, b) => a - b);
    session.errors = new Set();
    session.review = true;
    session.round++;
    session.phase = "reviewIntro";
    render();
    scrollTop();
  }

  function viewLevel(opts = {}) {
    const T = tr();
    const L = window.LEVELS[session.level];
    const seq = session.review ? REVIEW : MAIN;
    const pi = seq.indexOf(session.phase);
    let head = "";
    if (session.phase !== "result") {
      head = `<div class="level-head fade-in">
        <button class="btn ghost small" data-nav="levels">${esc(T.backLevels)}</button>
        <h2>${L.icon} ${esc(T.levelN(session.level + 1))}</h2>
        <div class="stepper">${seq.filter((s) => s !== "reviewIntro").map((s) => {
          const si = seq.indexOf(s);
          return `<span class="step ${si === pi ? "active" : si < pi ? "done" : ""}">${si < pi ? "✓ " : ""}${esc(T.steps[s])}</span>`;
        }).join("")}</div>
      </div>
      ${session.review ? `<div class="review-banner">${esc(T.reviewBanner(session.round, session.queue.length))}</div>` : ""}`;
    }
    app.innerHTML = head + '<div id="stage"></div>';
    const st = $("#stage");
    ({ learn: phLearn, match: phMatch, spell: phSpell, context: phContext, translate: phTranslate, speak: phSpeak, reviewIntro: phReviewIntro, result: phResult })[session.phase](st, opts);
  }

  const metaBadge = (w) => {
    const cls = w.cefr === "C1" ? "cefr-badge c1" : "cefr-badge";
    const label = w.pos ? `${w.cefr} · ${w.pos}` : w.cefr;
    return `<span class="${cls}">${esc(label)}</span>${w.t ? `<span>${esc(w.t)}</span>` : ""}`;
  };

  // Этап 0 — карточки
  function phLearn(st, opts = {}) {
    const T = tr();
    const n = session.queue.length, i = session.idx, w = cur();
    const synList = (w.synonyms && w.synonyms.length ? w.synonyms : [w.syn]).filter(Boolean).join(", ");
    st.innerHTML = `<div class="stage glass">
      ${Art.scene(w, { tag: esc(session.review ? T.tagReview : T.tagWordN(i + 1)) })}
      <div class="word-row"><h2 class="word-big">${esc(w.w)}</h2><button class="icon-btn" id="sayWord" title="${esc(T.listenTitle)}">🔊</button></div>
      <div class="ipa">${metaBadge(w)}</div>
      <div class="ru">${esc(meaning(w))}</div>
      <div class="syn">${esc(T.synonymLabel)}: <b>${esc(synList)}</b></div>
      <div class="example"><span>${highlight(w.ex, w.w)}</span></div>
      <div class="actions">
        ${i > 0 ? `<button class="btn ghost" id="prev">${esc(T.prevBtn)}</button>` : ""}
        <button class="btn" id="next">${esc(i === n - 1 ? (session.review ? T.toMiniTest : T.startTests) : T.nextBtn)}</button>
      </div>
      ${progress(i + 1, n, session.review ? T.progReview : T.progLearn)}
    </div>`;
    $("#sayWord").onclick = () => Speech.say(w.w);
    if ($("#prev")) $("#prev").onclick = () => { session.idx--; render(); };
    $("#next").onclick = nextItem;
    if (!opts.silentAudio) setTimeout(() => Speech.say(w.w), 280);
  }

  // Тест 1 — сопоставление (сохраняет состояние при переключении языка)
  function phMatch(st) {
    const T = tr();
    const qs = session.queue;
    const mc = (session.cache.match = session.cache.match || {
      left: shuffle(qs),
      right: shuffle(qs),
      done: new Set(),
    });
    st.innerHTML = `<div class="stage glass wide">
      <h3 class="stage-title">${esc(T.matchTitle)}</h3>
      <p class="stage-sub">${esc(T.matchSub)}</p>
      <div class="match-grid">
        <div class="match-col">${mc.left.map((q) => `<button class="match-item en-item ${mc.done.has(q) ? "matched" : ""}" data-q="${q}">${esc(words()[q].w)}</button>`).join("")}</div>
        <div class="match-col">${mc.right.map((q) => `<button class="match-item ru-item ${mc.done.has(q) ? "matched" : ""}" data-q="${q}">${esc(meaning(words()[q]))}</button>`).join("")}</div>
      </div>
      <div class="feedback" id="fb"></div>
      <div id="prog">${progress(mc.done.size, qs.length, T.progPairs)}</div>
    </div>`;
    let selEn = null, selRu = null;
    const fb = $("#fb");
    $$(".match-item", st).forEach((btn) => (btn.onclick = () => {
      if (btn.classList.contains("matched")) return;
      const isEn = btn.classList.contains("en-item");
      if (isEn) {
        if (selEn) selEn.classList.remove("selected");
        selEn = btn;
        Speech.say(words()[+btn.dataset.q].w);
      } else {
        if (selRu) selRu.classList.remove("selected");
        selRu = btn;
      }
      btn.classList.add("selected");
      if (!selEn || !selRu) return;
      const a = selEn, b = selRu;
      selEn = selRu = null;
      const qa = +a.dataset.q;
      if (qa === +b.dataset.q) {
        [a, b].forEach((x) => { x.classList.remove("selected"); x.classList.add("matched"); });
        mc.done.add(qa);
        $("#prog").innerHTML = progress(mc.done.size, qs.length, tr().progPairs);
        fb.className = "feedback ok";
        fb.textContent = `✅ ${words()[qa].w} — ${meaning(words()[qa])}`;
        if (mc.done.size === qs.length) {
          fb.textContent = tr().matchAllFound;
          setTimeout(nextPhase, 850);
        }
      } else {
        addError(qa);
        [a, b].forEach((x) => { x.classList.remove("selected"); x.classList.add("wrong"); setTimeout(() => x.classList.remove("wrong"), 500); });
        fb.className = "feedback bad";
        fb.textContent = tr().matchWrong(words()[qa].w, b.textContent);
      }
    }));
  }

  // Тест 2 — написание по картинке (удобно и на ПК, и на смартфоне)
  function phSpell(st) {
    const T = tr();
    const n = session.queue.length, i = session.idx, w = cur(), qi = session.queue[i], L = w.w.length;
    st.innerHTML = `<div class="stage glass">
      <h3 class="stage-title">${esc(T.spellTitle(session.review))}</h3>
      <p class="stage-sub">${esc(T.spellSub(L))}</p>
      ${Art.scene(w, { small: true })}
      <p class="hint">${esc(T.meaningLabel)}: <b>${esc(meaning(w))}</b></p>
      <div class="cells-wrap" id="cellsWrap">
        <div class="cells" id="cells">${'<span class="cell"></span>'.repeat(L)}</div>
        <input class="hidden-input" id="spIn" type="text" inputmode="text" enterkeyhint="done" maxlength="${L}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" aria-label="${esc(T.spellInputAria)}" />
      </div>
      <div class="tap-hint">${esc(T.tapToType)}</div>
      <div class="feedback" id="fb"></div>
      <div class="actions"><button class="btn" id="check">${esc(T.checkBtn)}</button><button class="btn" id="next" hidden>${esc(T.nextBtn)}</button></div>
      ${progress(i + 1, n, T.progWord)}
    </div>`;
    const inp = $("#spIn"), cells = $$(".cell", st), box = $("#cells"), fb = $("#fb");
    let done = false;
    const paint = () => {
      const v = inp.value;
      cells.forEach((c, k) => {
        c.textContent = v[k] || "";
        c.classList.toggle("filled", !!v[k]);
        c.classList.toggle("cursor", !done && k === v.length);
      });
    };
    $("#cellsWrap").onclick = () => { if (!done) inp.focus(); };
    inp.oninput = () => {
      inp.value = inp.value.toLowerCase().replace(/[^a-z]/g, "").slice(0, L);
      paint();
    };
    const check = () => {
      if (done) return;
      if (inp.value.length < L) {
        toast(tr().spellNeedLetters(L));
        inp.focus();
        return;
      }
      done = true;
      inp.readOnly = true;
      inp.blur();
      paint();
      const ok = inp.value === w.w;
      box.classList.add(ok ? "ok" : "bad");
      if (ok) {
        fb.className = "feedback ok";
        fb.innerHTML = tr().spellOk;
      } else {
        addError(qi);
        fb.className = "feedback bad";
        fb.innerHTML = tr().spellBad(esc(inp.value), esc(w.w));
        setTimeout(() => cells.forEach((c, k) => (c.textContent = w.w[k])), 450);
      }
      Speech.say(w.w);
      $("#check").hidden = true;
      $("#next").hidden = false;
    };
    inp.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        done ? nextItem() : check();
      }
    };
    $("#check").onclick = check;
    $("#next").onclick = nextItem;
    paint();
    if (window.innerWidth > 640) setTimeout(() => inp.focus(), 100);
  }

  // Варианты ответа (контекст / значение)
  function optionStage(st, { title, sub, bodyHTML, opts, correctQ, label, onAnswered }) {
    const T = tr();
    const n = session.queue.length, i = session.idx;
    st.innerHTML = `<div class="stage glass">
      <h3 class="stage-title">${esc(title)}</h3><p class="stage-sub">${esc(sub)}</p>
      ${bodyHTML}
      <div class="options">${opts.map((o) => `<button class="option" data-q="${o.q}">${esc(o.text)}</button>`).join("")}</div>
      <div class="feedback" id="fb"></div>
      <div class="actions"><button class="btn" id="next" hidden>${esc(T.nextBtn)}</button></div>
      ${progress(i + 1, n, label)}
    </div>`;
    $$(".option", st).forEach((b) => (b.onclick = () => {
      const ok = +b.dataset.q === correctQ;
      $$(".option", st).forEach((x) => {
        x.disabled = true;
        if (+x.dataset.q === correctQ) x.classList.add("correct");
      });
      if (!ok) {
        b.classList.add("wrong");
        addError(correctQ);
      }
      onAnswered(ok, $("#fb"));
      const nb = $("#next");
      nb.hidden = false;
      nb.focus();
    }));
    $("#next").onclick = nextItem;
  }
  function distractors(qi, k = 3) {
    return sample(range(10).filter((x) => x !== qi), k);
  }

  // Тест 3 — контекст
  function phContext(st) {
    const T = tr();
    const w = cur(), qi = session.queue[session.idx];
    const key = "ctx" + session.idx;
    session.cache[key] = session.cache[key] || shuffle([qi, ...distractors(qi)]);
    const blanked = w.ex.replace(wordRe(w.w), '<span class="blank" id="blank">?</span>');
    optionStage(st, {
      title: T.ctxTitle,
      sub: T.ctxSub,
      bodyHTML: `<div class="sentence"><span>${blanked}</span></div>`,
      opts: session.cache[key].map((q) => ({ q, text: words()[q].w })),
      correctQ: qi,
      label: T.progQuestion,
      onAnswered: (ok, fb) => {
        $("#blank").textContent = w.w;
        fb.className = "feedback " + (ok ? "ok" : "bad");
        fb.innerHTML = ok ? tr().ctxOk(esc(w.w), esc(meaning(w))) : tr().ctxBad(esc(w.w), esc(meaning(w)));
        Speech.say(w.w);
      },
    });
  }

  // Повтор — выбор значения
  function phTranslate(st, opts = {}) {
    const T = tr();
    const w = cur(), qi = session.queue[session.idx];
    const key = "tr" + session.idx;
    session.cache[key] = session.cache[key] || shuffle([qi, ...distractors(qi)]);
    optionStage(st, {
      title: T.trTitle,
      sub: T.trSub,
      bodyHTML: `${Art.scene(w, { small: true })}<div class="word-row"><h2 class="word-big">${esc(w.w)}</h2><button class="icon-btn" id="sayW">🔊</button></div><div class="ipa">${metaBadge(w)}</div>`,
      opts: session.cache[key].map((q) => ({ q, text: meaning(words()[q]) })),
      correctQ: qi,
      label: T.progWord,
      onAnswered: (ok, fb) => {
        fb.className = "feedback " + (ok ? "ok" : "bad");
        fb.innerHTML = ok ? tr().trOk : tr().trBad(esc(meaning(w)));
      },
    });
    $("#sayW").onclick = () => Speech.say(w.w);
    if (!opts.silentAudio) setTimeout(() => Speech.say(w.w), 280);
  }

  // Тест 4 — произношение (American Speaking Challenge)
  const FATAL = ["audio-capture", "not-allowed", "service-not-allowed", "network", "unsupported"];

  function phSpeak(st) {
    const T = tr();
    const n = session.queue.length, i = session.idx, w = cur(), qi = session.queue[i];
    const key = "sp" + i;
    const sp = (session.cache[key] = session.cache[key] || { attempts: 0, fails: 0, ok: false });
    st.innerHTML = `<div class="stage glass">
      <h3 class="stage-title">${esc(T.speakTitle(session.review))}</h3>
      <p class="stage-sub">${esc(T.speakSub)}</p>
      ${Art.scene(w, { small: true })}
      <div class="word-row"><h2 class="word-big">${esc(w.w)}</h2></div>
      <div class="ipa">${metaBadge(w)} <span>· ${esc(meaning(w))}</span></div>
      <div class="actions" style="margin-top:4px">
        <button class="btn ghost small" id="ref">${esc(T.listenRef)}</button>
        <button class="btn ghost small" id="refSlow">${esc(T.listenSlow)}</button>
      </div>
      <div class="mic-wrap">
        <button class="mic ${sp.ok ? "ok" : ""}" id="mic" aria-label="${esc(T.micAria)}">${sp.ok ? "✅" : "🎤"}</button>
        <div class="mic-label" id="micLabel">${esc(sp.ok ? T.micDone : T.micPrompt)}</div>
      </div>
      <div id="heard"></div>
      <div class="attempts" id="att"></div>
      <div class="actions" id="spActions"><button class="btn good" id="next" ${sp.ok ? "" : "disabled"}>${esc(T.nextBtn)}</button></div>
      ${progress(i + 1, n, T.progWord)}
    </div>`;
    const mic = $("#mic"), label = $("#micLabel"), heard = $("#heard"), att = $("#att"), next = $("#next");
    let listening = false;
    $("#ref").onclick = () => Speech.say(w.w, { rate: 0.9 });
    $("#refSlow").onclick = () => Speech.say(w.w, { rate: 0.55 });
    next.onclick = nextItem;

    const showSkip = () => {
      if ($("#skip")) return;
      const b = document.createElement("button");
      b.className = "btn ghost small";
      b.id = "skip";
      b.textContent = tr().skipMic;
      b.onclick = nextItem;
      $("#spActions").appendChild(b);
    };
    const updAtt = () => {
      att.textContent = sp.attempts ? tr().attemptsText(sp.attempts, sp.fails >= 2) : "";
    };
    updAtt();

    if (!Speech.srSupported) {
      heard.className = "heard info";
      heard.textContent = T.srErrors.unsupported;
      showSkip();
    }

    function evaluate(transcript, conf, alts) {
      const T2 = tr();
      const list = Array.isArray(alts) && alts.length ? alts : [{ transcript, confidence: conf }];
      const res = Speech.scorePronunciation(w.w, list);
      const shownHeard = res.bestHeard || transcript || "…";
      sp.attempts++;
      if (res.passed) {
        sp.ok = true;
        mic.classList.add("ok");
        mic.textContent = "✅";
        label.textContent = T2.micDone;
        heard.className = "heard ok";
        heard.innerHTML = T2.speakPerfect(esc(shownHeard), res.scorePct);
        next.disabled = false;
        next.focus();
      } else {
        sp.fails++;
        if (sp.fails >= 2) addError(qi);
        heard.className = "heard bad";
        heard.innerHTML = res.scorePct >= 60
          ? T2.speakLowConf(esc(shownHeard), res.scorePct)
          : T2.speakMismatch(esc(shownHeard), res.scorePct);
        setTimeout(() => Speech.say(w.w, { rate: 0.8 }), 350);
      }
      updAtt();
    }

    mic.onclick = () => {
      if (sp.ok || listening) return;
      if (!Speech.srSupported) return toast(tr().srToastUnsupported);
      listening = true;
      mic.classList.add("listening");
      label.textContent = tr().micListening;
      heard.className = "";
      heard.innerHTML = "";
      Speech.listen({
        onInterim: (txt) => {
          if (!sp.ok && listening) {
            heard.className = "heard info";
            heard.textContent = `“${txt}…”`;
          }
        },
        onResult: evaluate,
        onError: (err) => {
          const T2 = tr();
          heard.className = "heard info";
          heard.textContent = T2.srErrors[err] || T2.srErrGeneric(err);
          if (FATAL.includes(err)) showSkip();
        },
        onEnd: () => {
          listening = false;
          mic.classList.remove("listening");
          if (!sp.ok) label.textContent = tr().micRetry;
        },
      });
    };
  }

  // Вступление к работе над ошибками
  function phReviewIntro(st) {
    const T = tr();
    st.innerHTML = `<div class="stage glass" style="text-align:center">
      <div class="result-emoji">🧊</div>
      <h3 class="stage-title">${esc(T.revIntroTitle)}</h3>
      <p class="stage-sub">${esc(T.revIntroSub)}</p>
      <div class="chips">${session.queue.map((q) => `<span class="chip">${esc(words()[q].w)}</span>`).join("")}</div>
      <div class="actions"><button class="btn" id="next">${esc(T.revStartBtn)}</button></div>
    </div>`;
    $("#next").onclick = nextPhase;
  }

  function completeLevel() {
    const i = session.level, perfect = session.everErrors.size === 0, replay = S.completed.includes(i);
    const k = replay ? 0.5 : 1;
    const rawLines = [];
    if (perfect) {
      S.streak++;
      S.perfect++;
      rawLines.push(["pass", 100], ["noErr", 50], ["streak", Math.min(S.streak, 10) * 10, S.streak]);
    } else {
      S.streak = 0;
      rawLines.push(["pass", Math.max(50, 100 - 5 * session.firstErrors)]);
    }
    rawLines.forEach((l) => (l[1] = Math.round(l[1] * k)));
    S.bestStreak = Math.max(S.bestStreak, S.streak);
    const total = rawLines.reduce((s, l) => s + l[1], 0);
    if (!replay) S.completed.push(i);
    save();
    addXP(total);
    session.phase = "result";
    session.result = { perfect, rawLines, total, replay, errors: session.firstErrors };
    render();
    scrollTop();
    Confetti.burst(perfect ? 1 : 0.6);
  }

  function phResult(st) {
    const T = tr();
    const r = session.result, i = session.level;
    const lineLabel = (l) => (l[0] === "pass" ? T.xpPass : l[0] === "noErr" ? T.xpNoErr : T.xpStreak(l[2]));
    st.innerHTML = `<div class="stage glass" style="text-align:center">
      <div class="result-emoji">${r.perfect ? "🏆" : "🎉"}</div>
      <h3 class="stage-title">${esc(r.perfect ? T.resPerfectTitle : T.resGoodTitle)}</h3>
      <p class="stage-sub">${esc(r.perfect ? T.resPerfectSub : T.resGoodSub(r.errors))}
        ${i < TOTAL - 1 ? T.resNextOpen(i + 2) : T.resAllBeat}</p>
      <div class="xp-lines">
        ${r.rawLines.map((l) => `<div class="xp-line"><span>${esc(lineLabel(l))}</span><b>+${l[1]} XP</b></div>`).join("")}
        <div class="xp-line total"><span>${esc(T.xpTotal)}</span><b>+${r.total} XP</b></div>
      </div>
      ${r.replay ? `<p class="hint">${esc(T.resReplayHint)}</p>` : ""}
      <div class="actions">
        ${i < TOTAL - 1 ? `<button class="btn" id="nextLvl">${esc(T.nextLevelBtn(i + 2))}</button>` : ""}
        <button class="btn ghost" id="again">${esc(T.playAgainBtn)}</button>
        <button class="btn ghost" data-nav="levels">${esc(T.toMapBtn)}</button>
      </div>
    </div>`;
    if ($("#nextLvl")) $("#nextLvl").onclick = () => startLevel(i + 1);
    $("#again").onclick = () => startLevel(i);
  }

  // ---------- Мини-тесты: синонимы ----------
  const wordSynMap = new Map(
    W.flat().map((w) => [
      w.w.toLowerCase(),
      new Set([w.w.toLowerCase(), ...(w.synonyms || []).map((s) => s.toLowerCase())]),
    ])
  );
  const sameGroup = (a, b) => {
    const sa = wordSynMap.get(String(a || "").toLowerCase());
    const sb = wordSynMap.get(String(b || "").toLowerCase());
    if (!sa || !sb) return false;
    for (const x of sa) if (sb.has(x)) return true;
    return false;
  };

  function buildSynGame() {
    const learned = S.completed.flatMap((li) =>
      W[li].map((w) => ({ q: w.syn, a: w.w, ru: w.ru, uz: w.uz, def: w.def, learned: true }))
    );
    const base = window.SYN_BASE.map(([q, a, ru, uz, def]) => ({ q, a, ru, uz: uz || ru, def: def || q }));
    const pickL = sample(learned, Math.min(5, learned.length));
    const used = new Set(pickL.map((x) => x.a));
    const pickB = sample(base.filter((x) => !used.has(x.a)), 10 - pickL.length);
    const qs = shuffle([...pickL, ...pickB]);
    const all = [...base, ...W.flat().map((w) => ({ q: w.syn, a: w.w }))];
    const pool = [...new Set(all.map((x) => x.a))];
    qs.forEach((x) => {
      const bad = new Set(all.filter((y) => y.q === x.q).map((y) => y.a));
      const ds = sample(pool.filter((p) => p !== x.a && !bad.has(p) && !sameGroup(p, x.a)), 3);
      x.opts = shuffle([x.a, ...ds]);
    });
    return { qs, idx: 0, score: 0, xp: 0, finished: false };
  }

  function viewSyn() {
    if (!syn) return synIntro();
    if (syn.idx >= syn.qs.length) return synEnd();
    synQuestion();
  }

  function synIntro() {
    const T = tr();
    const learnedCount = S.completed.length * 10;
    app.innerHTML = `<div class="stage glass wide">
      <div class="result-emoji">⚡</div>
      <h3 class="stage-title">${esc(T.synTitle)}</h3>
      <p class="stage-sub">${esc(T.synSub)}</p>
      <div class="syn-intro-list">
        ${window.SYN_BASE.slice(0, 3).map(([q, a]) => `<div class="syn-example">${esc(q)} → <span>${esc(a)}</span></div>`).join("")}
      </div>
      <p class="hint">${esc(learnedCount ? T.synHintLearned(learnedCount) : T.synHintNone)}<br>
        ${T.synRules(S.synBest)}</p>
      <div class="actions"><button class="btn" id="next">${esc(T.synStartBtn)}</button></div>
    </div>`;
    $("#next").onclick = () => {
      syn = buildSynGame();
      render();
    };
  }

  function synQuestion() {
    const T = tr();
    const x = syn.qs[syn.idx];
    app.innerHTML = `<div class="stage glass">
      <div class="syn-meta"><span>${esc(T.synQCount(syn.idx + 1, syn.qs.length))}</span><span>✅ ${syn.score} · +${syn.xp} XP</span></div>
      <p class="stage-sub" style="margin-bottom:0">${esc(T.synPrompt)}</p>
      <div class="syn-q">${esc(x.q)}</div>
      ${x.learned ? `<p class="hint">${esc(T.synFromLearned)}</p>` : ""}
      <div class="options">${x.opts.map((o) => `<button class="option" data-a="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      <div class="feedback" id="fb"></div>
      ${progress(syn.idx, syn.qs.length, T.progProgress)}
    </div>`;
    $$(".option").forEach((b) => (b.onclick = () => {
      const ok = b.dataset.a === x.a;
      $$(".option").forEach((o) => {
        o.disabled = true;
        if (o.dataset.a === x.a) o.classList.add("correct");
      });
      const fb = $("#fb");
      const m = synMeaning(x);
      if (ok) {
        syn.score++;
        syn.xp += 10;
        addXP(10, b);
        fb.className = "feedback ok";
        fb.innerHTML = `✅ ${esc(x.q)} → <b>${esc(x.a)}</b> (${esc(m)})`;
      } else {
        b.classList.add("wrong");
        fb.className = "feedback bad";
        fb.innerHTML = tr().synBad(esc(x.a), esc(m));
      }
      Speech.say(x.a);
      setTimeout(() => {
        if (view === "synonyms" && syn) {
          syn.idx++;
          render();
        }
      }, ok ? 1200 : 2100);
    }));
  }

  function synEnd() {
    const T = tr();
    if (!syn.finished) {
      syn.finished = true;
      if (syn.score === syn.qs.length) {
        syn.xp += 20;
        addXP(20);
      }
      S.synGames++;
      S.synCorrect += syn.score;
      S.synBest = Math.max(S.synBest, syn.score);
      save();
      if (syn.score >= 8) Confetti.burst(syn.score === 10 ? 1 : 0.5);
    }
    const s = syn.score;
    app.innerHTML = `<div class="stage glass" style="text-align:center">
      <div class="result-emoji">${s === 10 ? "🏆" : s >= 7 ? "🌟" : s >= 4 ? "⛄" : "🧊"}</div>
      <h3 class="stage-title">${esc(T.synResTitle(s, syn.qs.length))}</h3>
      <p class="stage-sub">${esc(s === 10 ? T.synRes10 : s >= 7 ? T.synRes7 : T.synResLow)}</p>
      <div class="xp-lines"><div class="xp-line total"><span>${esc(T.synEarned)}</span><b>+${syn.xp} XP</b></div><div class="xp-line"><span>${esc(T.synBest)}</span><b>${S.synBest}/10</b></div></div>
      <div class="actions"><button class="btn" id="next">${esc(T.synAgain)}</button><button class="btn ghost" data-nav="levels">${esc(T.synToLevels)}</button></div>
    </div>`;
    $("#next").onclick = () => {
      syn = buildSynGame();
      render();
    };
  }

  // ---------- Профиль ----------
  function closeModal() {
    $("#modalRoot").innerHTML = "";
  }

  function openProfile() {
    const T = tr();
    let temp = S.avatar;
    const done = S.completed.length;
    const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`;
    $("#modalRoot").innerHTML = `<div class="modal-overlay" id="ov"><div class="modal glass" role="dialog" aria-label="${esc(T.profileAria)}">
      <button class="icon-btn modal-close" id="mClose" aria-label="${esc(T.closeAria)}">✕</button>
      <h3 class="stage-title" style="text-align:left">${esc(T.profTitle)}</h3>
      <div class="acc-badge">${esc(T.accountTag(currentUser))}</div>
      <div class="profile-top">
        <div class="profile-avatar" id="pAv">${Art.avatarHTML(temp)}</div>
        <div class="field"><label for="pName">${esc(T.nameLabel)}</label><input class="text-input" id="pName" maxlength="24" value="${esc(S.name)}" /></div>
      </div>
      <div class="section-label">${esc(T.avatarSection)}</div>
      <div class="avatar-grid">
        ${Object.entries(Art.AVATARS).map(([k, a]) => `<button class="avatar-opt" type="button" data-av="preset:${k}" title="${esc(a.name)}">${Art.avatarHTML("preset:" + k)}</button>`).join("")}
        <button class="avatar-opt avatar-upload" type="button" id="upBtn" title="${esc(T.uploadTitle)}">📷</button>
      </div>
      <input type="file" id="upFile" accept="image/*" hidden />
      <div class="section-label">${esc(T.statsSection)}</div>
      <div class="stats">
        ${stat(`${done}/${TOTAL}`, T.stLevels)}
        ${stat(done * 10, T.stWords)}
        ${stat(S.xp, T.stXp)}
        ${stat(S.perfect, T.stPerfect)}
        ${stat(S.bestStreak, T.stStreak)}
        ${stat(S.synGames, T.stSyn)}
      </div>
      <div class="actions">
        <button class="btn" type="button" id="pSave">${esc(T.saveBtn)}</button>
        <button class="btn ghost small" type="button" id="pSwitch">🚪 ${esc(T.switchAccount)}</button>
        <button class="btn danger small" type="button" id="pReset">${esc(T.resetBtn)}</button>
      </div>
    </div></div>`;
    const mark = () => $$(".avatar-opt[data-av]").forEach((b) => b.classList.toggle("active", b.dataset.av === temp));
    const setTemp = (v) => {
      temp = v;
      $("#pAv").innerHTML = Art.avatarHTML(temp);
      mark();
    };
    mark();
    $("#ov").onclick = (e) => {
      if (e.target.id === "ov") closeModal();
    };
    $("#mClose").onclick = closeModal;
    $$(".avatar-opt[data-av]").forEach((b) => (b.onclick = () => setTemp(b.dataset.av)));
    $("#upBtn").onclick = () => $("#upFile").click();
    $("#upFile").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (!f.type.startsWith("image/")) return toast(tr().pickImageToast);
      try {
        setTemp(await resizeImage(f, 256));
        toast(tr().photoLoadedToast);
      } catch {
        toast(tr().photoErrToast);
      }
    };
    $("#pSave").onclick = () => {
      S.name = $("#pName").value.trim() || currentUser;
      S.avatar = temp;
      save();
      closeModal();
      render();
      toast(tr().profSavedToast);
    };
    $("#pSwitch").onclick = () => logoutAccount();
    $("#pReset").onclick = () => {
      if (!confirm(tr().confirmReset)) return;
      S = { ...DEF, name: S.name, avatar: S.avatar, lang: S.lang, completed: [] };
      save();
      closeModal();
      session = null;
      syn = null;
      view = "levels";
      render();
      toast(tr().resetDoneToast);
    };
  }

  function resizeImage(file, size) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const ctx = c.getContext("2d");
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject();
      };
      img.src = url;
    });
  }

  // ---------- Снег ----------
  (function snow() {
    const c = $("#snow"), ctx = c.getContext("2d");
    let w, h, flakes = [];
    const mk = (init) => ({ x: Math.random() * w, y: init ? Math.random() * h : -10, r: 0.8 + Math.random() * 2.8, s: 0.3 + Math.random() * 1.1, d: Math.random() * 6.28, o: 0.35 + Math.random() * 0.6 });
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = innerWidth;
      h = innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = w < 600 ? 55 : 135;
      flakes = Array.from({ length: count }, () => mk(true));
    }
    resize();
    addEventListener("resize", resize);
    (function loop() {
      if (!document.hidden) {
        ctx.clearRect(0, 0, w, h);
        for (const f of flakes) {
          f.y += f.s;
          f.d += 0.012;
          f.x += Math.sin(f.d) * 0.5;
          if (f.y > h + 5) Object.assign(f, mk(false));
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, 6.283);
          ctx.fillStyle = `rgba(255,255,255,${f.o})`;
          ctx.fill();
          if (f.r > 2.6) {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 2.2, 0, 6.283);
            ctx.fillStyle = `rgba(200,230,255,${f.o * 0.12})`;
            ctx.fill();
          }
        }
      }
      requestAnimationFrame(loop);
    })();
  })();

  // ---------- Конфетти ----------
  const Confetti = {
    burst(power = 1) {
      const c = $("#confetti"), ctx = c.getContext("2d");
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = innerWidth, h = innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const colors = ["#7cc8ff", "#ffd56b", "#ff8fab", "#5ef0b0", "#c9b6ff", "#ffffff"];
      const parts = Array.from({ length: Math.round(170 * power) }, () => ({
        x: w / 2 + (Math.random() - 0.5) * w * 0.4,
        y: h * 0.38,
        vx: (Math.random() - 0.5) * 16,
        vy: -Math.random() * 15 - 4,
        size: 5 + Math.random() * 7,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.3,
        color: colors[(Math.random() * colors.length) | 0],
        flake: Math.random() < 0.3,
      }));
      const start = performance.now();
      (function frame(t) {
        const el = t - start;
        ctx.clearRect(0, 0, w, h);
        for (const p of parts) {
          p.vy += 0.32;
          p.vx *= 0.99;
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vr;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(0, 1 - el / 3800);
          if (p.flake) {
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 1.6;
            for (let k = 0; k < 3; k++) {
              ctx.rotate(Math.PI / 3);
              ctx.beginPath();
              ctx.moveTo(-p.size, 0);
              ctx.lineTo(p.size, 0);
              ctx.stroke();
            }
          } else {
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          }
          ctx.restore();
        }
        if (el < 3800) requestAnimationFrame(frame);
        else ctx.clearRect(0, 0, w, h);
      })(start);
    },
  };

  render();
})();
