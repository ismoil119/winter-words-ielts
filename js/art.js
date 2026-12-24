// Мультяшные иллюстрации: сцены для слов и зимние аватарки (всё — встроенные SVG, без внешних картинок)
(function () {
  const PALETTES = [
    ["#8fd3ff", "#4f7dff"], ["#a6f0d8", "#2fb5a8"], ["#ffd6a5", "#ff8fab"], ["#c9b6ff", "#6f5bff"],
    ["#ffe29a", "#ffa86b"], ["#b8f2ff", "#5ab0ff"], ["#ffc4dd", "#a86bff"], ["#c3ffb0", "#3fbf8f"],
    ["#ffd1f0", "#ff7eb3"], ["#d4e4ff", "#7b8cff"], ["#fff0b3", "#7ad7ff"], ["#b0fff1", "#6a8bff"],
  ];

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let s = seed || 1;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function sceneSVG(word) {
    const h = hash(word);
    const r = rng(h);
    const night = h % 3 === 0;
    const a1 = 20 + r() * 25, a2 = 15 + r() * 25;
    const sunX = 40 + r() * 220, sunY = 28 + r() * 20;
    let deco = "";
    // солнце или луна
    if (night) {
      deco += `<circle cx="${sunX}" cy="${sunY}" r="16" fill="#fffbe0" opacity=".95"/><circle cx="${sunX + 7}" cy="${sunY - 5}" r="14" fill="rgba(0,0,0,.18)"/>`;
      for (let i = 0; i < 14; i++) deco += `<circle cx="${(r() * 300).toFixed(1)}" cy="${(r() * 80).toFixed(1)}" r="${(0.6 + r() * 1.3).toFixed(1)}" fill="#fff" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`;
    } else {
      deco += `<circle cx="${sunX}" cy="${sunY}" r="26" fill="#fff" opacity=".25"/><circle cx="${sunX}" cy="${sunY}" r="16" fill="#fff7c2" opacity=".9"/>`;
    }
    // облака
    for (let i = 0; i < 2; i++) {
      const cx = 30 + r() * 240, cy = 30 + r() * 30, s = 0.7 + r() * 0.6;
      deco += `<g opacity=".55" transform="translate(${cx} ${cy}) scale(${s})"><ellipse cx="0" cy="0" rx="22" ry="9" fill="#fff"/><ellipse cx="-10" cy="-5" rx="11" ry="9" fill="#fff"/><ellipse cx="8" cy="-7" rx="13" ry="10" fill="#fff"/></g>`;
    }
    // холмы
    const hill1 = `M0 ${130 - a1 / 2} C 70 ${110 - a1}, 140 ${140 - a1 / 3}, 300 ${118 - a1 / 2} L300 180 L0 180 Z`;
    const hill2 = `M0 ${150 - a2 / 3} C 90 ${128 - a2 / 2}, 200 ${160}, 300 ${140 - a2 / 3} L300 180 L0 180 Z`;
    // ёлочки
    let trees = "";
    const nt = 2 + Math.floor(r() * 3);
    for (let i = 0; i < nt; i++) {
      const x = r() < 0.5 ? 10 + r() * 70 : 220 + r() * 70; const y = 118 + r() * 18; const s = 0.6 + r() * 0.6;
      trees += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(2)})"><rect x="-2" y="0" width="4" height="8" fill="#7a5236"/><path d="M0 -30 L14 0 L-14 0 Z" fill="#2f9e74"/><path d="M0 -30 L8 -14 L-8 -14 Z" fill="#fff" opacity=".9"/><path d="M-14 0 L14 0 L10 -4 L-10 -4 Z" fill="#fff" opacity=".7"/></g>`;
    }
    // снежинки
    let flakes = "";
    for (let i = 0; i < 16; i++) flakes += `<circle cx="${(r() * 300).toFixed(1)}" cy="${(r() * 170).toFixed(1)}" r="${(0.8 + r() * 1.8).toFixed(1)}" fill="#fff" opacity="${(0.4 + r() * 0.5).toFixed(2)}"/>`;
    return `<svg class="scene-bg" viewBox="0 0 300 169" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      ${deco}
      <path d="${hill1}" fill="#ffffff" opacity=".35"/>
      ${trees}
      <path d="${hill2}" fill="#f4fbff" opacity=".9"/>
      ${flakes}
    </svg>`;
  }

  function scene(wordObj, opts = {}) {
    const p = PALETTES[hash(wordObj.w) % PALETTES.length];
    const slug = String(wordObj.slug || wordObj.w || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    const src = location.protocol === "file:" ? `public/images/${slug}.jpg` : `/images/${slug}.jpg`;
    return `<div class="scene ${opts.small ? "small" : ""}" style="--c1:${p[0]};--c2:${p[1]}">
      ${sceneSVG(wordObj.w)}
      <div class="scene-placeholder" aria-hidden="true">
        <svg class="placeholder-flake" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
          <line x1="32" y1="8" x2="32" y2="56"/><line x1="11.2" y1="20" x2="52.8" y2="44"/><line x1="52.8" y1="20" x2="11.2" y2="44"/>
          <polyline points="26,14 32,20 38,14"/><polyline points="26,50 32,44 38,50"/>
          <polyline points="14,28 21,26 19,19"/><polyline points="50,36 43,38 45,45"/>
          <polyline points="45,19 43,26 50,28"/><polyline points="19,45 21,38 14,36"/>
        </svg>
      </div>
      <img class="scene-img" src="${src}" alt="${String(wordObj.w || "illustration").replace(/"/g, "&quot;")}" onload="this.classList.add('loaded');this.parentElement.classList.add('has-img')" onerror="this.remove();this.parentElement.classList.add('no-img')" />
      ${opts.tag ? `<div class="scene-tag">${opts.tag}</div>` : ""}
    </div>`;
  }

  // ---------- Аватарки ----------
  const bg = (id, a, b) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><circle cx="50" cy="50" r="50" fill="url(#${id})"/>`;
  const snowDots = `<circle cx="18" cy="22" r="2" fill="#fff" opacity=".8"/><circle cx="82" cy="18" r="1.6" fill="#fff" opacity=".8"/><circle cx="86" cy="60" r="1.8" fill="#fff" opacity=".7"/><circle cx="12" cy="64" r="1.5" fill="#fff" opacity=".7"/>`;
  const eyes = (y, x1, x2, r = 3.6) => `<circle cx="${x1}" cy="${y}" r="${r}" fill="#1c2340"/><circle cx="${x2}" cy="${y}" r="${r}" fill="#1c2340"/><circle cx="${x1 + 1.2}" cy="${y - 1.2}" r="1.2" fill="#fff"/><circle cx="${x2 + 1.2}" cy="${y - 1.2}" r="1.2" fill="#fff"/>`;
  const blush = (y, x1, x2) => `<ellipse cx="${x1}" cy="${y}" rx="4" ry="2.4" fill="#ff8fab" opacity=".6"/><ellipse cx="${x2}" cy="${y}" rx="4" ry="2.4" fill="#ff8fab" opacity=".6"/>`;

  const AVATARS = {
    snowman: { name: "Снеговик", svg: `${bg("g1", "#8fd3ff", "#4f7dff")}${snowDots}
      <circle cx="50" cy="84" r="24" fill="#fff"/><circle cx="50" cy="48" r="20" fill="#fff"/>
      <rect x="34" y="18" width="32" height="6" rx="2" fill="#2a2f4f"/><rect x="39" y="2" width="22" height="18" rx="3" fill="#2a2f4f"/><rect x="39" y="14" width="22" height="4" fill="#ff5f7e"/>
      ${eyes(44, 43, 57)}<path d="M50 49 L64 52 L50 53 Z" fill="#ff9a3c"/>${blush(52, 38, 62)}
      <path d="M42 57 Q50 62 58 57" stroke="#1c2340" stroke-width="2" fill="none" stroke-linecap="round"/>
      <path d="M30 66 Q50 74 70 66 L70 72 Q50 80 30 72 Z" fill="#ff5f7e"/><rect x="60" y="70" width="7" height="16" rx="2" fill="#ff5f7e"/>` },
    penguin: { name: "Пингвин", svg: `${bg("g2", "#a6f0d8", "#2fb5a8")}${snowDots}
      <ellipse cx="50" cy="66" rx="30" ry="34" fill="#22284a"/><ellipse cx="50" cy="72" rx="20" ry="24" fill="#fff"/>
      <path d="M30 48 Q50 28 70 48 Q70 62 50 62 Q30 62 30 48 Z" fill="#fff"/>
      <path d="M26 34 Q50 4 74 34 Z" fill="#4f7dff"/><circle cx="50" cy="10" r="6" fill="#fff"/><rect x="24" y="30" width="52" height="8" rx="4" fill="#fff"/>
      ${eyes(48, 42, 58)}<path d="M45 54 L55 54 L50 60 Z" fill="#ff9a3c"/>${blush(55, 36, 64)}` },
    bear: { name: "Белый мишка", svg: `${bg("g3", "#c9b6ff", "#6f5bff")}${snowDots}
      <circle cx="26" cy="30" r="11" fill="#fff"/><circle cx="74" cy="30" r="11" fill="#fff"/><circle cx="26" cy="30" r="5" fill="#ffd1e0"/><circle cx="74" cy="30" r="5" fill="#ffd1e0"/>
      <circle cx="50" cy="56" r="32" fill="#fff"/><ellipse cx="50" cy="66" rx="14" ry="11" fill="#eef3ff"/>
      ${eyes(50, 39, 61)}<ellipse cx="50" cy="61" rx="5" ry="3.6" fill="#1c2340"/>
      <path d="M45 68 Q50 72 55 68" stroke="#1c2340" stroke-width="2" fill="none" stroke-linecap="round"/>${blush(62, 32, 68)}
      <path d="M20 84 Q50 96 80 84 L80 100 L20 100 Z" fill="#ff5f7e"/>` },
    fox: { name: "Лисёнок", svg: `${bg("g4", "#ffe29a", "#ffa86b")}${snowDots}
      <path d="M20 16 L40 38 L22 46 Z" fill="#ff7a2f"/><path d="M80 16 L60 38 L78 46 Z" fill="#ff7a2f"/><path d="M24 24 L35 37 L25 41 Z" fill="#2a2f4f"/><path d="M76 24 L65 37 L75 41 Z" fill="#2a2f4f"/>
      <path d="M18 46 Q50 22 82 46 Q82 76 50 88 Q18 76 18 46 Z" fill="#ff7a2f"/>
      <path d="M18 52 Q34 62 50 88 Q66 62 82 52 Q72 80 50 90 Q28 80 18 52 Z" fill="#fff"/>
      ${eyes(52, 38, 62)}<ellipse cx="50" cy="72" rx="5" ry="3.6" fill="#1c2340"/>${blush(62, 30, 70)}` },
    owl: { name: "Совушка", svg: `${bg("g5", "#d4e4ff", "#7b8cff")}${snowDots}
      <path d="M24 22 L34 34 L22 38 Z" fill="#8a5a3c"/><path d="M76 22 L66 34 L78 38 Z" fill="#8a5a3c"/>
      <ellipse cx="50" cy="60" rx="30" ry="34" fill="#a8714f"/><ellipse cx="50" cy="72" rx="18" ry="20" fill="#f2d7b6"/>
      <circle cx="38" cy="46" r="12" fill="#fff"/><circle cx="62" cy="46" r="12" fill="#fff"/>
      ${eyes(46, 38, 62, 5.5)}<path d="M46 54 L54 54 L50 62 Z" fill="#ffb02e"/>
      <path d="M40 72 q3 3 6 0 M48 78 q3 3 6 0 M54 72 q3 3 6 0" stroke="#c99c74" stroke-width="2" fill="none"/>` },
    bunny: { name: "Зайка", svg: `${bg("g6", "#ffc4dd", "#a86bff")}${snowDots}
      <ellipse cx="36" cy="22" rx="8" ry="22" fill="#fff"/><ellipse cx="64" cy="22" rx="8" ry="22" fill="#fff"/><ellipse cx="36" cy="24" rx="4" ry="15" fill="#ffc4dd"/><ellipse cx="64" cy="24" rx="4" ry="15" fill="#ffc4dd"/>
      <circle cx="50" cy="60" r="28" fill="#fff"/>
      ${eyes(56, 40, 60)}<path d="M47 64 L53 64 L50 68 Z" fill="#ff7eb3"/><path d="M50 68 Q46 73 43 70 M50 68 Q54 73 57 70" stroke="#1c2340" stroke-width="1.6" fill="none" stroke-linecap="round"/>${blush(66, 34, 66)}
      <path d="M24 86 Q50 96 76 86 L76 100 L24 100 Z" fill="#5ab0ff"/>` },
    deer: { name: "Оленёнок", svg: `${bg("g7", "#b0fff1", "#6a8bff")}${snowDots}
      <path d="M34 30 L28 10 M30 20 L20 16 M28 12 L24 4" stroke="#8a5a3c" stroke-width="4" stroke-linecap="round" fill="none"/>
      <path d="M66 30 L72 10 M70 20 L80 16 M72 12 L76 4" stroke="#8a5a3c" stroke-width="4" stroke-linecap="round" fill="none"/>
      <ellipse cx="24" cy="44" rx="10" ry="6" fill="#c98b5a"/><ellipse cx="76" cy="44" rx="10" ry="6" fill="#c98b5a"/>
      <path d="M28 42 Q50 24 72 42 Q74 72 50 88 Q26 72 28 42 Z" fill="#c98b5a"/><ellipse cx="50" cy="74" rx="13" ry="11" fill="#f2d7b6"/>
      ${eyes(52, 40, 60)}<circle cx="50" cy="70" r="6" fill="#ff3b5c"/><circle cx="48" cy="68" r="2" fill="#fff" opacity=".8"/>` },
    cat: { name: "Котик", svg: `${bg("g8", "#fff0b3", "#7ad7ff")}${snowDots}
      <path d="M22 22 L40 36 L22 50 Z" fill="#8c93b3"/><path d="M78 22 L60 36 L78 50 Z" fill="#8c93b3"/>
      <circle cx="50" cy="58" r="30" fill="#8c93b3"/><ellipse cx="50" cy="68" rx="14" ry="10" fill="#e6e9f5"/>
      ${eyes(54, 39, 61)}<path d="M47 63 L53 63 L50 66 Z" fill="#ff7eb3"/>
      <path d="M24 64 L38 66 M24 70 L38 69 M76 64 L62 66 M76 70 L62 69" stroke="#fff" stroke-width="1.5"/>
      <path d="M26 30 Q50 6 74 30 L70 36 Q50 22 30 36 Z" fill="#ff5f7e"/><circle cx="50" cy="12" r="5" fill="#fff"/>` },
  };

  function avatarHTML(avatar) {
    if (avatar && avatar.startsWith("data:")) return `<div class="avatar"><img src="${avatar}" alt="аватар"/></div>`;
    const key = (avatar || "").replace("preset:", "");
    const a = AVATARS[key] || AVATARS.penguin;
    return `<div class="avatar"><svg viewBox="0 0 100 100">${a.svg}</svg></div>`;
  }

  window.Art = { scene, avatarHTML, AVATARS };
})();
