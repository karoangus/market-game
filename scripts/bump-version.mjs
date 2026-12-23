// =============================================================
//  bump-version.mjs — بامپِ نسخه در همهٔ نقاطِ تکرارشده با یک دستور
//
//  اجرا:
//    node scripts/bump-version.mjs            ← پچ (۲٫۲٫۰ → ۲٫۲٫۱)
//    node scripts/bump-version.mjs minor      ← ماینر (۲٫۲٫۰ → ۲٫۳٫۰)
//    node scripts/bump-version.mjs major      ← ماژور (۲٫۲٫۰ → ۳٫۰٫۰)
//    node scripts/bump-version.mjs 2.4.1      ← نسخهٔ دقیق
//    node scripts/bump-version.mjs minor --dry-run   ← فقط گزارش، بدون نوشتن
//    node scripts/bump-version.mjs minor --root DIR  ← روی کپیِ موقت (تست)
//
//  نقاطی که بامپ می‌شوند:
//    • package.json            (فیلد version — جایگزینی هدفمند، نه بازنویسی کل فایل)
//    • package-lock.json       (فقط نسخهٔ پکیجِ روت: جفتِ name/version، نه وابستگی‌ها)
//    • app-version.json        (منبع نسخه برای گردش‌کار ساخت انتشار)
//    • update-manifest.json    (version + تگ/نام فایل در downloadUrl)
//    • sw.js                   (VERSION ...vN — عددش یکی بالا می‌رود تا کش‌ها تازه شوند)
//
//  Service Workerهای دو بازیِ «ابسیدین» و «برج» مستقل‌اند و دست نمی‌خورند.
//  ذکرهای تاریخی نسخه در README هم عمداً دست‌نخورده می‌مانند.
// =============================================================
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const rootIdx = args.indexOf('--root');
const root =
  rootIdx >= 0 && args[rootIdx + 1]
    ? resolve(args[rootIdx + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..');
// مقدارِ بعد از --root نباید حالت حساب شود (و وقتی --root نیست rootIdx=-1 است!)
const positional = args.filter((a, i) => !a.startsWith('--') && !(rootIdx >= 0 && i === rootIdx + 1));
const mode = positional[0] || 'patch';

const SEMVER = /^\d+\.\d+\.\d+$/;
if (!/^(patch|minor|major)$/.test(mode) && !SEMVER.test(mode)) {
  console.error(`حالت نامعتبر: ${mode} — یکی از patch|minor|major یا x.y.z بده`);
  process.exit(2);
}

function readJson(rel) {
  const p = join(root, rel);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

const pkgPath = join(root, 'package.json');
if (!existsSync(pkgPath)) {
  console.error(`package.json در ${root} پیدا نشد — --root درست است؟`);
  process.exit(1);
}
const current =
  (readJson('app-version.json') || {}).version || (readJson('package.json') || {}).version;
if (!current || !SEMVER.test(current)) {
  console.error(`نسخهٔ فعلی نامعتبر است: ${current}`);
  process.exit(1);
}

function bumpedFrom(v, m) {
  const [a, b, c] = v.split('.').map(Number);
  if (SEMVER.test(m)) return m;
  if (m === 'major') return `${a + 1}.0.0`;
  if (m === 'minor') return `${a}.${b + 1}.0`;
  return `${a}.${b}.${c + 1}`;
}

const next = bumpedFrom(current, mode);
const changes = [];

function applyText(rel, transform) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    changes.push(`${rel}: پیدا نشد — رد شد`);
    return;
  }
  const before = readFileSync(p, 'utf8');
  const { text, label } = transform(before);
  if (text === before) {
    changes.push(`${rel}: تغییری نکرد (${label})`);
    return;
  }
  changes.push(`${rel}: ${label}`);
  if (!dryRun) writeFileSync(p, text);
}

function applyJson(rel, mutate, label) {
  const p = join(root, rel);
  if (!existsSync(p)) {
    changes.push(`${rel}: پیدا نشد — رد شد`);
    return;
  }
  const obj = JSON.parse(readFileSync(p, 'utf8'));
  const before = JSON.stringify(obj);
  mutate(obj);
  if (JSON.stringify(obj) === before) {
    changes.push(`${rel}: تغییری نکرد (${label})`);
    return;
  }
  changes.push(`${rel}: ${label}`);
  if (!dryRun) writeFileSync(p, JSON.stringify(obj, null, 2) + '\n');
}

applyText('package.json', (t) => {
  const out = t.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`);
  return { text: out, label: `${current} ← ${next}` };
});

applyText('package-lock.json', (t) => {
  // فقط جفت‌های («name»: «market-game» + «version») — نسخهٔ وابستگی‌ها دست‌نخورده
  let n = 0;
  const out = t.replace(/("name"\s*:\s*"market-game",\s*\n\s*"version"\s*:\s*")[^"]+(")/g, (_, p1, p2) => {
    n++;
    return `${p1}${next}${p2}`;
  });
  return { text: out, label: `${n} نقطهٔ روت به‌روز شد` };
});

applyJson(
  'app-version.json',
  (o) => {
    o.version = next;
  },
  `${current} ← ${next}`
);

applyJson(
  'update-manifest.json',
  (o) => {
    o.version = next;
    if (typeof o.downloadUrl === 'string') {
      o.downloadUrl = o.downloadUrl
        .replace(/\/v[^/]+\//, `/v${next}/`)
        .replace(/-\d+\.\d+\.\d+-setup/, `-${next}-setup`);
    }
  },
  `${current} ← ${next} (+ downloadUrl)`
);

applyText('sw.js', (t) => {
  const out = t.replace(/const VERSION = 'market-game-v(\d+)'/, (_, n) => {
    return `const VERSION = 'market-game-v${Number(n) + 1}'`;
  });
  const m = out.match(/const VERSION = '(market-game-v\d+)'/);
  return { text: out, label: m ? `کش تازه: ${m[1]}` : 'الگوی VERSION پیدا نشد' };
});

console.log(`نسخهٔ فعلی: ${current} → بعدی: ${next}${dryRun ? ' (dry-run — چیزی نوشته نشد)' : ''}`);
for (const c of changes) console.log(`  • ${c}`);
