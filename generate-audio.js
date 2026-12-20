// Генератор реальных MP3-озвучек (en-US) через ElevenLabs API для всех 500 слов из js/data.js.
// Сохраняет файлы в public/audio/<слово_в_нижнем_регистре>.mp3.
// Уже существующие файлы пропускаются, чтобы не тратить кредиты повторно.
//
// Запуск:
//   1. Создай файл .env на основе .env.example и укажи ELEVENLABS_API_KEY
//   2. Выполни: node generate-audio.js
//   (Для проверки без траты кредитов: node generate-audio.js --dry-run)

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = __dirname;
const DATA_PATH = path.join(ROOT, "js", "data.js");
const OUT_DIR = path.join(ROOT, "public", "audio");
const ENV_PATH = path.join(ROOT, ".env");

// Загружаем .env (если существует) без внешних зависимостей
function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv(ENV_PATH);

const DRY_RUN = process.argv.includes("--dry-run");
const API_KEY = process.env.ELEVENLABS_API_KEY || "";
// По умолчанию Sarah (американский premade-голос, работает и на бесплатном тарифе ElevenLabs)
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
const MODEL_ID = process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2";

// Читаем все 500 уникальных слов из базы js/data.js
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(DATA_PATH, "utf8"), ctx);
const words = [...new Set(ctx.window.LEVELS.flatMap((l) => l.words.map((w) => w[0].toLowerCase())))];

fs.mkdirSync(OUT_DIR, { recursive: true });

if (!DRY_RUN && (!API_KEY || API_KEY === "your_elevenlabs_api_key_here")) {
  console.error("Ошибка: не задана переменная окружения ELEVENLABS_API_KEY.");
  console.error("Скопируй .env.example в .env и укажи свой ключ ElevenLabs, затем запусти: node generate-audio.js");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesizeElevenLabs(word, outPath) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": API_KEY,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: word,
      model_id: MODEL_ID,
      voice_settings: {
        stability: 0.55,
        similarity_boost: 0.8,
        style: 0.0,
        use_speaker_boost: true,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ElevenLabs HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 256) throw new Error("Пустой MP3-ответ от ElevenLabs");
  fs.writeFileSync(outPath, buf);
}

(async function main() {
  let skipped = 0;
  let created = 0;
  let failed = 0;

  console.log(`Слов в базе: ${words.length} (уровней: ${ctx.window.LEVELS.length})`);
  console.log(`Папка вывода: ${OUT_DIR}`);
  console.log(`Голос: ${VOICE_ID} | Модель: ${MODEL_ID}`);
  if (DRY_RUN) console.log("Режим --dry-run: запросы к ElevenLabs не отправляются.");

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const outPath = path.join(OUT_DIR, `${word}.mp3`);

    // Пропускаем уже существующие файлы, чтобы не тратить кредиты повторно
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 256) {
      skipped++;
      continue;
    }

    if (DRY_RUN) {
      created++;
      continue;
    }

    try {
      await synthesizeElevenLabs(word, outPath);
      created++;
      if (created % 10 === 0 || i === words.length - 1) {
        console.log(`[${i + 1}/${words.length}] создано: ${created}, пропущено: ${skipped}, ошибок: ${failed}`);
      }
      // Небольшая пауза, чтобы не превысить rate limit ElevenLabs
      await sleep(150);
    } catch (err) {
      failed++;
      console.error(`Ошибка для "${word}": ${err.message}`);
      if (String(err.message).includes("HTTP 401") || String(err.message).includes("HTTP 402") || String(err.message).includes("quota_exceeded")) {
        console.error("Остановка: требуется проверка ключа, голоса или квоты ElevenLabs.");
        break;
      }
      if (String(err.message).includes("429")) await sleep(2000);
    }
  }

  console.log(
    `Готово! Всего: ${words.length} | Пропущено (уже есть): ${skipped} | ${DRY_RUN ? "К генерации" : "Создано"}: ${created} | Ошибок: ${failed}`
  );
})();
