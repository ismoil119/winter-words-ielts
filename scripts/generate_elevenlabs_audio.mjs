// Generate American English MP3 audio files via ElevenLabs API for all 500 B2+/C1 words.
// - Reads ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, ELEVENLABS_MODEL_ID from .env / .env.local
// - Supports --dry-run (prints exact word count, character count, and estimated credits)
// - Supports --limit N (for smoke testing, e.g. --limit 5)
// - Controlled concurrency (2), exponential backoff on 429/5xx, resume-safe skipping (> 2 KB valid MP3)
// - Never generates dummy/silent MP3s; stops cleanly if key is missing or quota runs out.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WORDS_PATH = path.join(ROOT, "data_import", "b2c1_500", "words.json");
const OUT_DIR = path.join(ROOT, "public", "audio");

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

const DRY_RUN = process.argv.includes("--dry-run");
const limitIdx = process.argv.indexOf("--limit");
const LIMIT = limitIdx !== -1 ? Math.max(1, parseInt(process.argv[limitIdx + 1], 10) || 500) : Infinity;

const API_KEY = process.env.ELEVENLABS_API_KEY || "";
// Default neutral American English premade voice (Sarah — verified working on free/standard API plans)
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
const MODEL_ID = process.env.ELEVENLABS_MODEL_ID || "eleven_turbo_v2_5";
const CONCURRENCY = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isValidMp3(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const buf = fs.readFileSync(filePath);
  if (buf.length <= 2048) return false;
  const isId3 = buf.slice(0, 3).toString() === "ID3";
  const isSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isSync;
}

const words = JSON.parse(fs.readFileSync(WORDS_PATH, "utf8")).map((w) => ({
  word: String(w.word).trim(),
  audioFile: String(w.audioFile || `${String(w.word).toLowerCase()}.mp3`).trim(),
}));

fs.mkdirSync(OUT_DIR, { recursive: true });

const pending = [];
let validExisting = 0;
let totalChars = 0;
let pendingChars = 0;

for (const item of words) {
  totalChars += item.word.length;
  const outPath = path.join(OUT_DIR, item.audioFile);
  if (isValidMp3(outPath)) {
    validExisting++;
  } else {
    pendingChars += item.word.length;
    pending.push({ ...item, outPath });
  }
}

console.log(`=== ElevenLabs Audio Generator ===`);
console.log(`Voice ID: ${VOICE_ID} | Model: ${MODEL_ID}`);
console.log(`Total words: ${words.length} (${totalChars} chars)`);
console.log(`Already valid MP3 (>2KB): ${validExisting}`);
console.log(`Pending to generate: ${pending.length} (${pendingChars} chars)`);
console.log(`Estimated credits (turbo ~0.5/char, multilingual ~1/char): ${MODEL_ID.includes("turbo") || MODEL_ID.includes("flash") ? Math.ceil(pendingChars * 0.5) : pendingChars}–${pendingChars}`);

if (DRY_RUN) {
  console.log("DRY RUN complete — no API requests made.");
  process.exit(0);
}

if (!API_KEY || API_KEY.includes("your_elevenlabs")) {
  console.error("ERROR: ELEVENLABS_API_KEY is missing in .env / .env.local");
  process.exit(1);
}

const batch = pending.slice(0, Math.min(pending.length, LIMIT));
let created = 0;
let failed = 0;
let stopAll = false;
let stopReason = "";
const remainingWords = [];

async function synthesize(item) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}?output_format=mp3_44100_128`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "xi-api-key": API_KEY,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: item.word,
          model_id: MODEL_ID,
          voice_settings: {
            stability: 0.55,
            similarity_boost: 0.8,
            style: 0.0,
            use_speaker_boost: true,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 401 || res.status === 402) {
        const txt = await res.text().catch(() => "");
        stopAll = true;
        stopReason = `HTTP ${res.status}: ${txt.slice(0, 200)}`;
        return false;
      }
      if (res.status === 429 || res.status >= 500) {
        const txt = await res.text().catch(() => "");
        if (txt.includes("quota_exceeded")) {
          stopAll = true;
          stopReason = `Quota exceeded: ${txt.slice(0, 200)}`;
          return false;
        }
        if (attempt === 4) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 140)}`);
        await sleep(1200 * Math.pow(2, attempt - 1));
        continue;
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}: ${txt.slice(0, 160)}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length <= 2048) throw new Error(`Response MP3 too small (${buf.length} bytes)`);
      fs.writeFileSync(item.outPath, buf);
      if (!isValidMp3(item.outPath)) {
        fs.unlinkSync(item.outPath);
        throw new Error("Invalid MP3 header");
      }
      return true;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 4) {
        console.error(`ERR "${item.word}": ${err.message}`);
        return false;
      }
      await sleep(1200 * Math.pow(2, attempt - 1));
    }
  }
  return false;
}

let cursor = 0;
async function worker() {
  while (cursor < batch.length) {
    if (stopAll) return;
    const idx = cursor++;
    const item = batch[idx];
    const ok = await synthesize(item);
    if (ok) {
      created++;
      if (batch.length <= 15 || created % 20 === 0 || idx === batch.length - 1) {
        console.log(`[${created + failed}/${batch.length}] created=${created} failed=${failed} (last: ${item.audioFile})`);
      }
    } else {
      failed++;
      remainingWords.push(item.word);
      if (stopAll) return;
    }
    await sleep(180);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

const stillMissing = words.filter((w) => !isValidMp3(path.join(OUT_DIR, w.audioFile))).map((w) => w.word);
console.log(`DONE! Batch requested=${batch.length} | Created=${created} | Failed=${failed} | Total valid now=${words.length - stillMissing.length}/${words.length} | Remaining=${stillMissing.length}`);
if (stopAll) {
  console.error(`STOPPED EARLY: ${stopReason}`);
  console.error(`Remaining words (${stillMissing.length}): ${stillMissing.slice(0, 30).join(", ")}${stillMissing.length > 30 ? " ..." : ""}`);
  process.exit(2);
}
