// =============================================================
//  test/shell_update.test.mjs — ماژول آپدیت پوستهٔ دسکتاپ
//  اجرا:  node test/shell_update.test.mjs
//
//  • در مرورگر (بدون window.electronShell) کاملاً بی‌اثر است.
//  • مقایسهٔ نسخه‌ها درست است (عددی، نه رشته‌ای).
//  • با پوستهٔ جعلیِ Electron: بلوک ساخته و به «فروشگاه من» چسبانده
//    می‌شود، مانیفستِ تازه‌تر دکمه‌های دانلود را نشان می‌دهد و
//    رویداد «آپدیت دانلود شد» دکمهٔ نصب را فعال می‌کند.
// =============================================================
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../js/shell-update.js', import.meta.url), 'utf8');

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

function makeSandbox(extra = {}) {
  const sandbox = { console, ...extra };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

// ---------- ۱) بی‌اثر در مرورگر + توابع خالص ----------
console.log('۱) محیط مرورگر: بی‌اثر و بدون خطا');
{
  const sb = makeSandbox(); // نه electronShell، نه document
  let threw = null;
  try {
    vm.runInContext(CODE, sb);
  } catch (e) {
    threw = e;
  }
  check(!threw, `در مرورگر خطا نمی‌دهد${threw ? ' — ' + threw.message : ''}`);
  const h = sb.MG_SHELL_UPDATE;
  check(!!h, 'توابع کمکی روی MG_SHELL_UPDATE در دسترس‌اند');
  check(h.compareVersions('2.3.0', '2.2.0') === 1, '۲٫۳٫۰ تازه‌تر از ۲٫۲٫۰ است');
  check(h.compareVersions('2.2.0', '2.3.0') === -1, '۲٫۲٫۰ قدیمی‌تر از ۲٫۳٫۰ است');
  check(h.compareVersions('2.3.0', '2.3.0') === 0, 'نسخه‌های برابر ۰ می‌دهند');
  check(h.compareVersions('2.10.0', '2.9.9') === 1, 'مقایسه عددی است نه رشته‌ای (۲٫۱۰ > ۲٫۹)');
  check(h.compareVersions('2.3', '2.3.0') === 0, 'بخشِ جاافتاده صفر حساب می‌شود');
  check(h.isNewer('3.0.0', '2.9.9') === true && !h.isNewer('2.0.0', '2.0.0'), 'isNewer درست کار می‌کند');
  check(h.CHECK_INTERVAL_MS === 15 * 60 * 1000, 'بررسی خودکار هر ۱۵ دقیقه است');
  check(h.MANIFEST_URL.includes('karoangus.github.io/market-game/update-manifest.json'), 'مانیفست از همان هاستِ PWA خوانده می‌شود');
}

// ---------- ۲) با پوستهٔ جعلی Electron ----------
console.log('۲) پوستهٔ Electron جعلی: بلوک آپدیت و جریان دانلود');
function fakeEl(tag) {
  const e = {
    tagName: (tag || 'div').toUpperCase(),
    children: [],
    style: {},
    textContent: '',
    parentNode: null,
    listeners: {},
    setAttribute() {},
    getAttribute() {
      return null;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    addEventListener(name, fn) {
      this.listeners[name] = fn;
    },
    click() {
      if (this.listeners.click) this.listeners.click({});
    },
  };
  return e;
}

{
  const created = [];
  const infoBody = fakeEl('div');
  infoBody.id = 'info-body';
  let updateCb = null;
  const opened = [];
  const fakeShell = {
    isElectron: true,
    appVersion: '2.2.0',
    getVersion: () => Promise.resolve('2.2.0'),
    checkForUpdates: () => Promise.resolve(true),
    downloadUpdate: () => Promise.resolve(true),
    quitAndInstall: () => {},
    openExternal: (u) => {
      opened.push(u);
      return Promise.resolve(true);
    },
    onUpdateEvent: (cb) => {
      updateCb = cb;
      return () => {};
    },
  };
  const fakeDocument = {
    createElement(tag) {
      const e = fakeEl(tag);
      created.push(e);
      return e;
    },
    getElementById(id) {
      return id === 'info-body' ? infoBody : null;
    },
    querySelector() {
      return null;
    },
    addEventListener() {},
  };
  const intervals = [];
  const sb = makeSandbox({
    document: fakeDocument,
    electronShell: fakeShell,
    fetch: () =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            version: '2.3.0',
            downloadUrl: 'https://github.com/karoangus/market-game/releases/download/v2.3.0/MarketGame-2.3.0-setup.exe',
            notes: 'نسخهٔ تستی',
          }),
      }),
    setTimeout: () => 0, // بررسی اول را دستی صدا می‌زنیم
    setInterval: (fn, ms) => {
      intervals.push(ms);
      return 0;
    },
    clearInterval: () => {},
  });
  sb.electronShell = fakeShell;
  sb.window.electronShell = fakeShell;

  let threw = null;
  try {
    vm.runInContext(CODE, sb);
  } catch (e) {
    threw = e;
  }
  check(!threw, `با پوستهٔ Electron خطا نمی‌دهد${threw ? ' — ' + threw.message : ''}`);
  check(infoBody.children.length === 1, 'بلوک آپدیت به پنل «فروشگاه من» چسبانده شد');
  check(intervals[0] === 15 * 60 * 1000, 'تایمر ۱۵ دقیقه‌ای آپدیت ثبت شد');

  const byText = (t) => created.find((e) => e.textContent.includes(t));
  const btnCheck = byText('بررسی به‌روزرسانی');
  check(!!btnCheck, 'دکمهٔ «بررسی به‌روزرسانی» ساخته شد');
  check(!!byText('به‌روزرسانی برنامه'), 'عنوان بلوک هست');
  check(!!byText('۱۰۰٪ آفلاین'), 'یادداشت «آفلاین بودن بازی» داخل بلوک هست');

  btnCheck.click();
  // چند دور میکروتسک تا زنجیرهٔ fetchها کامل شود
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));

  const status = created.find((e) => e.textContent.includes('نسخه جدید منتشر شده'));
  check(!!status, 'با دیدن نسخهٔ تازه‌تر، پیام «نسخه جدید منتشر شده» نمایش داده شد');
  const btnFull = byText('دانلود نسخه جدید');
  const btnDirect = byText('دانلود مستقیم');
  check(btnFull && btnFull.style.display !== 'none', 'دکمهٔ «دانلود نسخه جدید» نمایش داده شد');
  check(btnDirect && btnDirect.style.display !== 'none', 'دکمهٔ «دانلود مستقیم (کم‌حجم)» نمایش داده شد');

  btnFull.click();
  check(opened[0] && opened[0].includes('MarketGame-2.3.0-setup.exe'), 'دانلود کامل لینک EXE مانیفست را در مرورگر سیستم باز می‌کند');

  check(typeof updateCb === 'function', 'مشترک رویدادهای آپدیت (electron-updater) ثبت شد');
  updateCb({ type: 'update-downloaded', version: '2.3.0' });
  const btnInstall = byText('نصب با ریستارت');
  check(btnInstall && btnInstall.style.display !== 'none', 'بعد از دانلود، دکمهٔ «نصب با ریستارت» فعال شد');
}

console.log('');
console.log(`${passed} تست گذشت، ${failed} تست شکست`);
if (failed) process.exit(1);
