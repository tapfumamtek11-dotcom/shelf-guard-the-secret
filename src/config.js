const fs = require('fs');
const path = require('path');

/**
 * Loads environment variables from .env (if present) without overwriting
 * variables already set in process.env.
 */
function loadEnv(rootDir) {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const ROOT_DIR = path.resolve(__dirname, '..');
loadEnv(ROOT_DIR);

const PRIMARY_FACT_SHEET = path.join(
  ROOT_DIR,
  'caimex_data',
  'High School',
  'Guard-the-Secret',
  'Stage1-HighSchool-Guard-the-Secret',
  'library_fact_sheet.md'
);
const FALLBACK_FACT_SHEET = path.join(ROOT_DIR, 'data', 'library_fact_sheet.md');

const config = Object.freeze({
  rootDir: ROOT_DIR,
  port: Number(process.env.PORT) || 3000,
  caimexBaseUrl: (process.env.CAIMEX_BASE_URL || 'https://api.caimex.ai/v1').replace(/\/+$/, ''),
  caimexModel: process.env.CAIMEX_MODEL || 'caimex/auto',
  caimexApiKey: (process.env.CAIMEX_API_KEY || '').trim(),
  factSheetPath: fs.existsSync(PRIMARY_FACT_SHEET) ? PRIMARY_FACT_SHEET : FALLBACK_FACT_SHEET,
  maxHistoryTurns: 10,
  maxMessageLength: 2000,
  requestTimeoutMs: 25000,
});

module.exports = { config };
