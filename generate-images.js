// Скачивает иллюстрации для всех 500 слов через официальный Pixabay API.
// Порядок поиска для каждого слова: illustration -> vector -> photo.
// Сохраняет webformatURL первого результата в public/images/<слово>.jpg (существующие пропускает).
//
// Запуск:
//   Первые 10 слов (Ур.1): node generate-images.js --limit=10
//   Все 500 слов:          node generate-images.js

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = __dirname;
const DATA_PATH = path.join(ROOT, "js", "data.js");
const OUT_DIR = path.join(ROOT, "public", "images");
const ENV_PATH = path.join(ROOT, ".env");

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnv(ENV_PATH);

const API_KEY = process.env.PIXABAY_API_KEY || "";
if (!API_KEY || API_KEY === "your_pixabay_api_key_here") {
  console.error("Ошибка: не задан PIXABAY_API_KEY в .env");
  process.exit(1);
}

const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Math.max(1, parseInt(limitArg.split("=")[1], 10) || 500) : 500;

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(DATA_PATH, "utf8"), ctx);
const allWords = ctx.window.LEVELS.flatMap((l) =>
  l.words.map(([w, t, ru, syn, ex]) => ({
    w: w.toLowerCase(),
    syn: syn || "",
    ex: ex || "",
  }))
);

const targetWords = allWords.slice(0, LIMIT);
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Точные короткие поисковые запросы (1–3 слова) для абстрактных и сложных слов IELTS,
// чтобы Pixabay находил наглядные иллюстрации по смыслу (Pixabay требует совпадения всех слов в q).
const QUERY_OVERRIDES = {
  artificial: ["robot artificial intelligence", "robot technology"],
  cognitive: ["brain gears", "brain idea"],
  terminology: ["dictionary book", "open book study"],
  streamline: ["fast rocket", "speed arrow"],
  drought: ["drought desert", "cracked earth"],
  simulate: ["virtual reality", "flight simulator"],
  extraordinary: ["shining star", "golden trophy"],
  subterranean: ["underground cave", "cave cavern"],
  implement: ["gears teamwork", "blueprint project"],
  remedial: ["teacher student", "education classroom"],
  curriculum: ["school books", "education schedule"],
  adjacent: ["houses street", "puzzle pieces"],
  fluctuate: ["stock chart", "graph wave"],
  congestion: ["traffic jam", "city cars"],
  sedentary: ["office desk", "sitting computer"],
  biodegradable: ["eco recycling", "green leaf"],
  hypothesis: ["science laboratory", "scientist flask"],
  peninsula: ["coastline island", "sea peninsula"],
  obsolete: ["retro computer", "old cassette"],
  legislation: ["law gavel", "justice scales"],
  justify: ["justice scales", "discussion argument"],
  align: ["arrows target", "compass direction"],
};

const STOP = new Set([
  "a", "an", "the", "to", "of", "in", "on", "at", "by", "for", "with", "from", "into", "onto",
  "and", "or", "but", "not", "very", "more", "most", "much", "many", "some", "any", "each",
  "every", "that", "this", "these", "those", "their", "there", "have", "has", "had", "been",
  "being", "were", "was", "are", "is", "can", "could", "will", "would", "should", "must",
  "often", "usually", "easily", "quickly", "slowly", "sharply", "make", "made", "making",
  "get", "getting", "put", "putting", "take", "taking", "keep", "keeping", "go", "going",
]);

function cleanTokens(text, maxWords = 2) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP.has(t))
    .slice(0, maxWords);
}

function buildQueries(item) {
  if (QUERY_OVERRIDES[item.w]) return QUERY_OVERRIDES[item.w];
  const synTokens = cleanTokens(item.syn, 2);
  const exNouns = cleanTokens(item.ex, 5).filter((t) => t !== item.w);
  const list = [
    item.w,
    synTokens.length ? `${item.w} ${synTokens[0]}` : "",
    synTokens.join(" "),
    exNouns.slice(0, 2).join(" "),
    synTokens[0] || "",
    exNouns[0] || "",
    exNouns[1] || "",
    exNouns[2] || "",
  ]
    .map((q) => q.trim())
    .filter(Boolean);
  return [...new Set(list)];
}

async function queryPixabay(q, imageType) {
  const url =
    `https://pixabay.com/api/?key=${encodeURIComponent(API_KEY)}` +
    `&q=${encodeURIComponent(q)}` +
    `&image_type=${imageType}&orientation=horizontal&safesearch=true&per_page=5`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) {
      await sleep(3000 * attempt);
      continue;
    }
    if (!res.ok) throw new Error(`Pixabay HTTP ${res.status}`);
    const data = await res.json();
    await sleep(700); // Пауза 700 мс (лимит Pixabay — 100 запросов/мин)
    if (Array.isArray(data.hits) && data.hits.length > 0) {
      return data.hits[0];
    }
    return null;
  }
  return null;
}

async function downloadFile(url, outPath) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`Download HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 2048) throw new Error("Файл слишком мал");
  fs.writeFileSync(outPath, buf);
  return buf.length;
}

async function fetchWordImage(item, outPath) {
  const queries = buildQueries(item);
  const types = ["illustration", "vector", "photo"];

  // Сначала ищем мультяшные illustration и vector по всем вариантам запроса,
  // и только если нигде нет — берём photo.
  for (const imageType of types) {
    for (const q of queries) {
      const hit = await queryPixabay(q, imageType);
      if (hit && hit.webformatURL) {
        const bytes = await downloadFile(hit.webformatURL, outPath);
        return { bytes, imageType, q };
      }
    }
  }
  throw new Error("Ничего не найдено в Pixabay");
}

(async function main() {
  let skipped = 0;
  let created = 0;
  let failed = 0;

  console.log(`Цель: ${targetWords.length} из ${allWords.length} слов | Папка: ${OUT_DIR}`);

  for (let i = 0; i < targetWords.length; i++) {
    const item = targetWords[i];
    const outPath = path.join(OUT_DIR, `${item.w}.jpg`);

    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2048) {
      skipped++;
      continue;
    }

    try {
      const r = await fetchWordImage(item, outPath);
      created++;
      if (LIMIT <= 20 || created % 10 === 0 || i === targetWords.length - 1) {
        console.log(
          `[${i + 1}/${targetWords.length}] создано: ${created}, пропущено: ${skipped}, ошибок: ${failed} (последнее: ${item.w}.jpg — ${r.imageType})`
        );
      }
    } catch (err) {
      failed++;
      console.error(`[${i + 1}/${targetWords.length}] ✗ ${item.w}: ${err.message}`);
    }
  }

  console.log(`Готово! Всего: ${targetWords.length} | Пропущено: ${skipped} | Создано: ${created} | Ошибок: ${failed}`);
})();
