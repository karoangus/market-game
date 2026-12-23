// =============================================================
//  test/bump.test.mjs — اسکریپت بامپ نسخه روی یک کپیِ موقت
//  اجرا:  node test/bump.test.mjs
//
//  عمداً روی کپی‌ای اجرا می‌شود که یک «وابستگیِ هم‌نسخه» دارد تا
//  ثابت شود بامپ فقط نسخهٔ روت را عوض می‌کند، نه وابستگی‌ها را.
// =============================================================
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'bump-version.mjs');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'mg-bump-'));
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'market-game', version: '2.2.0', private: true, scripts: { test: 'x' } }, null, 2) + '\n'
  );
  writeFileSync(
    join(dir, 'package-lock.json'),
    JSON.stringify(
      {
        name: 'market-game',
        version: '2.2.0',
        lockfileVersion: 3,
        packages: {
          '': { name: 'market-game', version: '2.2.0' },
          // وابستگیِ هم‌نسخه — نباید دست بخورد:
          'node_modules/xmlchars': { version: '2.2.0' },
        },
      },
      null,
      2
    ) + '\n'
  );
  writeFileSync(join(dir, 'app-version.json'), JSON.stringify({ version: '2.2.0' }, null, 2) + '\n');
  writeFileSync(
    join(dir, 'update-manifest.json'),
    JSON.stringify(
      {
        version: '2.2.0',
        downloadUrl:
          'https://github.com/karoangus/market-game/releases/download/v2.2.0/MarketGame-2.2.0-setup.exe',
        notes: 'تست',
      },
      null,
      2
    ) + '\n'
  );
  writeFileSync(join(dir, 'sw.js'), "const VERSION = 'market-game-v10';\n");
  return dir;
}

function run(dir, ...args) {
  return execFileSync(process.execPath, [SCRIPT, ...args, '--root', dir], { encoding: 'utf8' });
}

// ---------- dry-run چیزی را عوض نمی‌کند ----------
{
  const dir = makeFixture();
  try {
    const out = run(dir, 'patch', '--dry-run');
    check(out.includes('dry-run'), 'dry-run گزارش می‌دهد');
    check(JSON.parse(readFileSync(join(dir, 'app-version.json'), 'utf8')).version === '2.2.0', 'dry-run هیچ فایلی را عوض نکرد');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- minor: همهٔ نقاط ----------
{
  const dir = makeFixture();
  try {
    const out = run(dir, 'minor');
    check(out.includes('2.2.0') && out.includes('2.3.0'), 'خروجی نسخهٔ قبل/بعد را لیست می‌کند');
    check(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version === '2.3.0', 'package.json بامپ شد');
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    check(pkg.scripts.test === 'x', 'بقیهٔ package.json دست‌نخورده ماند');

    const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
    check(lock.version === '2.3.0' && lock.packages[''].version === '2.3.0', 'package-lock: نسخهٔ روت در هر دو جا بامپ شد');
    check(lock.packages['node_modules/xmlchars'].version === '2.2.0', 'وابستگیِ هم‌نسخه (xmlchars) دست نخورد');

    check(JSON.parse(readFileSync(join(dir, 'app-version.json'), 'utf8')).version === '2.3.0', 'app-version.json بامپ شد');

    const man = JSON.parse(readFileSync(join(dir, 'update-manifest.json'), 'utf8'));
    check(man.version === '2.3.0', 'update-manifest: نسخه بامپ شد');
    check(
      man.downloadUrl === 'https://github.com/karoangus/market-game/releases/download/v2.3.0/MarketGame-2.3.0-setup.exe',
      'update-manifest: downloadUrl با تگ و نام فایل تازه شد'
    );

    check(readFileSync(join(dir, 'sw.js'), 'utf8').includes("'market-game-v11'"), 'sw.js: شمارهٔ کش یکی بالا رفت');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- رگرسیون: minor بدون --root نباید patch شود ----------
{
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const cur = JSON.parse(readFileSync(join(repoRoot, 'app-version.json'), 'utf8')).version;
  const [a, b] = cur.split('.').map(Number);
  const expected = `${a}.${b + 1}.0`;
  const out = execFileSync(process.execPath, [SCRIPT, 'minor', '--dry-run'], { encoding: 'utf8' });
  check(out.includes(`→ بعدی: ${expected}`), `minor (بدون --root) درست تفسیر می‌شود: ${cur} → ${expected}`);
}

// ---------- نسخهٔ دقیق و حالت نامعتبر ----------
{
  const dir = makeFixture();
  try {
    run(dir, '3.1.4');
    check(JSON.parse(readFileSync(join(dir, 'app-version.json'), 'utf8')).version === '3.1.4', 'نسخهٔ دقیق x.y.z هم پذیرفته می‌شود');
    let code = 0;
    try {
      run(dir, 'banana');
    } catch (e) {
      code = e.status;
    }
    check(code === 2, 'حالت نامعتبر با کد خروج ۲ رد می‌شود');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log('');
console.log(`${passed} تست گذشت، ${failed} تست شکست`);
if (failed) process.exit(1);
