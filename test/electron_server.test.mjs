// =============================================================
//  test/electron_server.test.mjs — سرور HTTP محلیِ پوستهٔ Electron
//  اجرا:  node test/electron_server.test.mjs
//
//  فایل‌ها باید از 127.0.0.1 سرو شوند (نه file://) تا Service
//  Worker و ماژول‌ها مثل PWA باشند؛ پوشه‌های داخلی (electron،
//  test و…) و فرار از ریشه باید بسته باشند.
// =============================================================
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { createStaticServer, DEFAULT_PORT, listenWithFallback } = require('../electron/server.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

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

// 🐛 رگرسیون نسخهٔ ۲٫۳٫۰: electron-updater در devDependencies بود و
// موقع اجرا «Cannot find module» می‌داد — باید در dependencies باشد
// تا electron-builder آن را داخل EXE بسته‌بندی کند.
{
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  check(
    !!(pkg.dependencies && pkg.dependencies['electron-updater']),
    'electron-updater در dependencies است (نه devDependencies) تا داخل EXE برود'
  );
  check(
    !(pkg.devDependencies && pkg.devDependencies['electron-updater']),
    'electron-updater در devDependencies نیست'
  );
  const mainSrc = readFileSync(join(ROOT, 'electron', 'main.js'), 'utf8');
  check(/try\s*\{[\s\S]*?require\('electron-updater'\)/.test(mainSrc), 'لودِ electron-updater در main.js دفاعی (try/catch) است');
}

const server = createStaticServer(ROOT);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

try {
  const home = await fetch(base + '/');
  const homeText = await home.text();
  check(home.status === 200, 'صفحهٔ اصلی روی / سرو می‌شود');
  check(homeText.includes('سوپرمارکت من'), 'محتوای index.html درست است');
  check((home.headers.get('content-type') || '').includes('text/html'), 'MIME صفحه HTML است');

  const js = await fetch(base + '/js/shell-update.js');
  check(js.status === 200 && (await js.text()).includes('electronShell'), 'ماژول‌های js سرو می‌شوند');

  const css = await fetch(base + '/css/style.css');
  check(css.status === 200, 'CSS سرو می‌شود');

  const sw = await fetch(base + '/sw.js');
  check(sw.status === 200, 'Service Worker سرو می‌شود (روی 127.0.0.1 ثبت شدنی است)');

  const manifest = await fetch(base + '/update-manifest.json');
  const mj = await manifest.json().catch(() => null);
  check(!!mj && typeof mj.version === 'string' && mj.downloadUrl.includes('-setup.exe'), 'update-manifest.json خوانا و کامل است');

  const deep = await fetch(base + '/games/borj/index.html');
  check(deep.status === 200, 'بازی‌های داخلی (borj) هم سرو می‌شوند');

  const deniedElectron = await fetch(base + '/electron/main.js');
  check(deniedElectron.status === 403, 'پوشهٔ electron از سرور محلی بیرون نمی‌رود');

  const deniedTest = await fetch(base + '/test/fps.test.mjs');
  check(deniedTest.status === 403, 'پوشهٔ test بیرون نمی‌رود');

  const missing = await fetch(base + '/no-such-file.txt');
  check(missing.status === 404, 'فایل ناموجود ۴۰۴ می‌دهد');

  // فرار از ریشه با مسیرِ کدگذاری‌شده (fetch مسیر را نرمال می‌کند، پس خام می‌فرستیم)
  const escape = await new Promise((resolve) => {
    import('node:http').then(({ default: http }) => {
      const req = http.get(
        { host: '127.0.0.1', port: server.address().port, path: '/%2e%2e/%2e%2e/etc/passwd' },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        }
      );
      req.on('error', () => resolve(0));
    });
  });
  check(escape === 403 || escape === 404, `فرار از ریشه بسته است (وضعیت ${escape})`);

  // 🐛 «یکبارمصرف بودن» نسخهٔ دسکتاپ: پورت باید ثابت بماند تا origin و
  // localStorage (پیشرفت بازی) بین اجراها حفظ شود.
  check(Number.isInteger(DEFAULT_PORT) && DEFAULT_PORT > 1024, 'پورتِ پیش‌فرضِ ثابت تعریف شده است');
  {
    const occupied = server.address().port; // سرور اول هنوز بالاست
    const s2 = createStaticServer(ROOT);
    const p2 = await listenWithFallback(s2, [occupied, 0]);
    check(p2 !== occupied && p2 > 0, 'پورتِ اشغال‌شده رد می‌شود و به پورت آزاد بعدی می‌رود');
    const r2 = await fetch(`http://127.0.0.1:${p2}/`);
    check(r2.status === 200, 'سرور دوم روی پورت جایگزین جواب می‌دهد');
    s2.close();

    // پورت آزادِ ترجیحی دقیقاً همان انتخاب می‌شود (origin ثابت می‌ماند)
    const probe = createStaticServer(ROOT);
    const freePort = await listenWithFallback(probe, [0]);
    await new Promise((r) => probe.close(r));
    const s3 = createStaticServer(ROOT);
    const p3 = await listenWithFallback(s3, [freePort, 0]);
    check(p3 === freePort, 'پورتِ ترجیحیِ آزاد عیناً انتخاب می‌شود — origin بین اجراها ثابت می‌ماند');
    s3.close();
  }
} finally {
  server.close();
}

console.log('');
console.log(`${passed} تست گذشت، ${failed} تست شکست`);
if (failed) process.exit(1);
