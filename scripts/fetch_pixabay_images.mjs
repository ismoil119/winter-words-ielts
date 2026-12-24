// Refresh Pixabay illustrations for all 500 B2+/C1 words using ./data_import/b2c1_500/pixabay_queries.csv
// - Reads PIXABAY_API_KEY from .env / .env.local (never hardcoded)
// - Scores hits by keyword overlap in tags, boosting cartoon/illustration/vector/icon/flat/drawing
//   and penalizing photo/background/wallpaper/texture/frame/banner/template/mockup
// - Prevents duplicate Pixabay IDs across words (usedIds)
// - Supports resuming via ./image_review_report.csv
// - Saves ./image_review_report.csv sorted lowest-score first
//
// Usage:
//   node scripts/fetch_pixabay_images.mjs
//   node scripts/fetch_pixabay_images.mjs --limit 10

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CSV_PATH = path.join(ROOT, "data_import", "b2c1_500", "pixabay_queries.csv");
const OUT_DIR = path.join(ROOT, "public", "images");
const REPORT_PATH = path.join(ROOT, "image_review_report.csv");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env"));

const API_KEY = process.env.PIXABAY_API_KEY || "";
if (!API_KEY || API_KEY.includes("your_pixabay")) {
  console.error("ERROR: PIXABAY_API_KEY is missing in .env / .env.local");
  process.exit(1);
}

const limitIdx = process.argv.indexOf("--limit");
const LIMIT = limitIdx !== -1 ? Math.max(1, parseInt(process.argv[limitIdx + 1], 10) || 500) : 500;
const FRESH = process.argv.includes("--fresh");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slugify = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]/g, "");

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === "," && !inQ) {
      out.push(cur); cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function csvEscape(val) {
  const s = String(val ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function loadRows() {
  const lines = fs.readFileSync(CSV_PATH, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const [word, cefr, imageQuery, audioFile] = parseCsvLine(lines[i]);
    if (!word) continue;
    rows.push({
      word: word.trim(),
      slug: slugify(word),
      cefr: (cefr || "").trim(),
      imageQuery: (imageQuery || "").trim(),
      audioFile: (audioFile || `${slugify(word)}.mp3`).trim(),
    });
  }
  return rows;
}

const BOOST_TAGS = ["cartoon", "illustration", "vector", "icon", "flat", "drawing"];
const PENALTY_TAGS = ["photo", "background", "wallpaper", "texture", "frame", "banner", "template", "mockup"];
const STOP = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "for", "with", "into", "from", "over", "away", "up", "out", "and", "or"]);

function queryKeywords(item) {
  const toks = `${item.imageQuery} ${item.word}`
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
  return [...new Set(toks)];
}

function scoreHit(hit, keywords, imageType) {
  const tagText = String(hit.tags || "").toLowerCase();
  const tagTokens = new Set(tagText.split(/[,\s]+/).filter(Boolean));
  let score = 0;

  for (const kw of keywords) {
    if (tagTokens.has(kw)) score += 4;
    else if (tagText.includes(kw)) score += 2;
  }
  for (const b of BOOST_TAGS) {
    if (tagText.includes(b)) score += 2;
  }
  for (const p of PENALTY_TAGS) {
    if (tagText.includes(p)) score -= 3;
  }
  if (imageType === "illustration") score += 2;
  else if (imageType === "vector") score += 1;
  else if (imageType === "photo") score -= 4;

  if ((hit.imageWidth || 0) >= (hit.imageHeight || 0)) score += 1;
  return score;
}

function buildFallbackQueries(item) {
  const qToks = item.imageQuery
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
  const candidates = [
    item.imageQuery,
    qToks.slice(0, 3).join(" "),
    qToks.slice(0, 2).join(" "),
    qToks[0] ? `${qToks[0]} ${qToks[2] || ""}`.trim() : "",
    item.word,
    qToks[0] || "",
    qToks[1] || "",
    qToks[2] || "",
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(candidates)];
}

async function queryPixabay(q, imageType) {
  const url =
    `https://pixabay.com/api/?key=${encodeURIComponent(API_KEY)}` +
    `&q=${encodeURIComponent(q)}` +
    `&image_type=${imageType}&safesearch=true&lang=en&per_page=15`;

  for (let attempt = 1; attempt <= 5; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 429) {
        const waitMs = 3000 * Math.pow(1.7, attempt - 1);
        console.warn(`  [429] Waiting ${Math.round(waitMs / 1000)}s...`);
        await sleep(waitMs);
        continue;
      }
      if (res.status >= 500) {
        await sleep(2000 * attempt);
        continue;
      }
      if (!res.ok) throw new Error(`Pixabay HTTP ${res.status}`);
      const data = await res.json();
      await sleep(620); // ~96 req/min ceiling
      return Array.isArray(data.hits) ? data.hits : [];
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 5) throw err;
      await sleep(2000 * attempt);
    }
  }
  return [];
}

async function downloadImage(url, outPath) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`Download HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 2048) throw new Error(`Image too small (${buf.length} bytes)`);
      fs.writeFileSync(outPath, buf);
      return buf.length;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 3) throw err;
      await sleep(1500 * attempt);
    }
  }
}

function loadExistingReport() {
  const map = new Map();
  if (FRESH || !fs.existsSync(REPORT_PATH)) return map;
  const lines = fs.readFileSync(REPORT_PATH, "utf8").split(/\r?\n/).filter((l) => l.trim());
  for (let i = 1; i < lines.length; i++) {
    const [word, cefr, score, pixabayId, imageType, query, tags, fileSize] = parseCsvLine(lines[i]);
    if (!word) continue;
    map.set(slugify(word), {
      word,
      cefr,
      score: Number(score) || 0,
      pixabayId: String(pixabayId || ""),
      imageType,
      query,
      tags,
      fileSize: Number(fileSize) || 0,
    });
  }
  return map;
}

function writeReport(reportMap) {
  const sorted = [...reportMap.values()].sort((a, b) => a.score - b.score || a.word.localeCompare(b.word));
  const lines = ["word,cefr,score,pixabayId,imageType,query,tags,fileSize"];
  for (const r of sorted) {
    lines.push([r.word, r.cefr, r.score, r.pixabayId, r.imageType, r.query, r.tags, r.fileSize].map(csvEscape).join(","));
  }
  fs.writeFileSync(REPORT_PATH, lines.join("\n") + "\n", "utf8");
}

function isValidImageFile(p) {
  if (!fs.existsSync(p)) return false;
  const buf = fs.readFileSync(p);
  if (buf.length < 2048) return false;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp = buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP";
  return isJpg || isPng || isWebp;
}

async function fetchBest(item, usedIds) {
  const keywords = queryKeywords(item);
  const queries = buildFallbackQueries(item);
  const tiers = ["illustration", "vector", "photo"];

  let bestOverall = null;

  for (const imageType of tiers) {
    for (let qi = 0; qi < queries.length; qi++) {
      const q = queries[qi];
      // For the primary query always check; for fallback queries skip once we have a solid match (score >= 4)
      if (qi >= 2 && bestOverall && bestOverall.score >= 4) break;
      const hits = await queryPixabay(q, imageType);
      for (const hit of hits) {
        const idStr = String(hit.id);
        if (usedIds.has(idStr) || !hit.webformatURL) continue;
        const score = scoreHit(hit, keywords, imageType);
        if (!bestOverall || score > bestOverall.score) {
          bestOverall = { hit, score, imageType, query: q, idStr };
        }
      }
      if (imageType === "illustration" && bestOverall && bestOverall.score >= 7) {
        return bestOverall;
      }
    }
    if (bestOverall && bestOverall.score >= 4) {
      return bestOverall;
    }
  }
  return bestOverall;
}

(async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rows = loadRows().slice(0, LIMIT);
  const reportMap = loadExistingReport();
  const usedIds = new Set([...reportMap.values()].map((r) => r.pixabayId).filter(Boolean));

  let skipped = 0;
  let downloaded = 0;
  let failed = 0;

  console.log(`Pixabay fetch: target=${rows.length} words | resume entries=${reportMap.size} | out=${OUT_DIR}`);

  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    const outPath = path.join(OUT_DIR, `${item.slug}.jpg`);

    // Resume-safe skip if already recorded in reportMap and file is valid
    if (!FRESH && reportMap.has(item.slug) && isValidImageFile(outPath)) {
      skipped++;
      continue;
    }

    try {
      const pick = await fetchBest(item, usedIds);
      if (!pick) {
        failed++;
        console.error(`[${i + 1}/${rows.length}] MISS: ${item.word} (${item.imageQuery})`);
        continue;
      }
      const bytes = await downloadImage(pick.hit.webformatURL, outPath);
      if (!isValidImageFile(outPath)) {
        fs.unlinkSync(outPath);
        throw new Error("Downloaded file failed magic-byte image check");
      }
      usedIds.add(pick.idStr);
      reportMap.set(item.slug, {
        word: item.word,
        cefr: item.cefr,
        score: pick.score,
        pixabayId: pick.idStr,
        imageType: pick.imageType,
        query: pick.query,
        tags: String(pick.hit.tags || ""),
        fileSize: bytes,
      });
      downloaded++;
      if (LIMIT <= 25 || downloaded % 20 === 0 || i === rows.length - 1) {
        console.log(
          `[${i + 1}/${rows.length}] downloaded=${downloaded} skipped=${skipped} failed=${failed} (last: ${item.word} score=${pick.score} ${pick.imageType})`
        );
        writeReport(reportMap);
      }
    } catch (err) {
      failed++;
      console.error(`[${i + 1}/${rows.length}] ERR ${item.word}: ${err.message}`);
    }
  }

  writeReport(reportMap);
  console.log(`DONE! total=${rows.length} downloaded=${downloaded} skipped=${skipped} failed=${failed}`);
  console.log(`Review report saved: ${REPORT_PATH}`);
})();
