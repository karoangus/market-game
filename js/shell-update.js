// =============================================================
//  shell-update.js — ماژول به‌روزرسانیِ پوستهٔ دسکتاپ (Electron)
//
//  ⚠️ در مرورگر/PWA کاملاً بی‌اثر است: اگر window.electronShell
//     (که preload.js فقط داخل Electron می‌سازد) نباشد، همین ابتدا
//     برمی‌گردد و هیچ DOM، تایمر یا درخواستی ساخته نمی‌شود.
//     مسیر آپدیتِ وب (Service Worker) دست‌نخورده می‌ماند.
//
//  داخل Electron: یک بلوک کوچک «🔄 به‌روزرسانی برنامه» به‌صورت
//  افزوده‌ای (بدون دست‌کاری المان‌های موجود) به پنل «فروشگاه من»
//  اضافه می‌شود. مانیفست هر ۱۵ دقیقه گرفته می‌شود و دکمهٔ
//  «بررسی» هم هست. اگر نسخهٔ جدید بود دو راه دانلود هست:
//    ⬇️ دانلود کامل از صفحهٔ انتشار (مرورگر سیستم)
//    ⚡ دانلود مستقیمِ کم‌حجم با electron-updater + blockmap
//    ✅ نصب با ریستارت
//  اگر مانیفست در دسترس نباشد (مثلاً اینترنت ملی) پیام مؤدبانه +
//  لینک صفحهٔ انتشارها نشان داده می‌شود — خطای خشن یا کرش نه.
//  خودِ بازی ۱۰۰٪ آفلاین کار می‌کند؛ فقط آپدیت اینترنت جهانی می‌خواهد.
// =============================================================
(function () {
  'use strict';

  var MANIFEST_URL = 'https://karoangus.github.io/market-game/update-manifest.json';
  var RELEASES_URL = 'https://github.com/karoangus/market-game/releases';
  var CHECK_INTERVAL_MS = 15 * 60 * 1000; // هر ۱۵ دقیقه
  var FIRST_CHECK_DELAY_MS = 10000; // کمی بعد از بالا آمدن بازی

  // ---------- توابع خالص (در تست هم صدا زده می‌شوند) ----------
  function parseVersion(v) {
    return String(v == null ? '' : v)
      .split('.')
      .map(function (p) {
        var n = parseInt(p, 10);
        return isNaN(n) ? 0 : n;
      });
  }

  /** مقایسهٔ دو نسخه: ۱ اگر a تازه‌تر، -۱ اگر قدیمی‌تر، ۰ اگر برابر */
  function compareVersions(a, b) {
    var pa = parseVersion(a);
    var pb = parseVersion(b);
    var len = Math.max(pa.length, pb.length);
    for (var i = 0; i < len; i++) {
      var diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    }
    return 0;
  }

  function isNewer(remote, current) {
    return compareVersions(remote, current) > 0;
  }

  // در دسترس تست‌ها (و بی‌اثر در مرورگر)
  if (typeof globalThis !== 'undefined') {
    globalThis.MG_SHELL_UPDATE = {
      compareVersions: compareVersions,
      isNewer: isNewer,
      parseVersion: parseVersion,
      MANIFEST_URL: MANIFEST_URL,
      RELEASES_URL: RELEASES_URL,
      CHECK_INTERVAL_MS: CHECK_INTERVAL_MS,
    };
  }

  var shell = typeof window !== 'undefined' ? window.electronShell : undefined;
  if (!shell || typeof document === 'undefined') return; // مرورگر/PWA: بی‌اثر

  var currentVersion = shell.appVersion || '';
  var manifestNewer = null; // وقتی مانیفست نسخهٔ تازه‌تر نشان داد، آبجکتش این‌جاست
  var els = null;
  var appending = false;

  function faNum(n) {
    return String(n).replace(/[0-9]/g, function (d) {
      return '۰۱۲۳۴۵۶۷۸۹'[+d];
    });
  }

  function setStatus(text) {
    if (els && els.status) els.status.textContent = text;
  }

  function show(el, on) {
    if (el) el.style.display = on ? '' : 'none';
  }

  function buildBlock() {
    var box = document.createElement('section');
    box.id = 'shell-update-block';
    box.setAttribute(
      'style',
      'margin-top:18px;padding:14px;border-radius:14px;background:rgba(13,22,30,.85);' +
        'border:1px solid rgba(255,224,102,.35);color:#eaf4ff'
    );

    var title = document.createElement('div');
    title.setAttribute('style', 'font-weight:800;font-size:16px;margin-bottom:6px');
    title.textContent = '🔄 به‌روزرسانی برنامه';
    box.appendChild(title);

    var ver = document.createElement('div');
    ver.setAttribute('style', 'font-size:13px;opacity:.85;margin-bottom:8px');
    ver.textContent = currentVersion
      ? 'نسخهٔ فعلی برنامه: ' + currentVersion
      : 'نسخهٔ فعلی برنامه در پوستهٔ دسکتاپ';
    box.appendChild(ver);

    var status = document.createElement('div');
    status.id = 'shell-update-status';
    status.setAttribute('style', 'font-size:14px;line-height:1.9;margin-bottom:10px');
    status.textContent = 'هنوز بررسی نشده است.';
    box.appendChild(status);

    function mkBtn(label) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.setAttribute(
        'style',
        'display:block;width:100%;margin:6px 0;padding:10px 12px;border-radius:10px;' +
          'border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);' +
          'color:#fff;font-weight:700;font-size:14px;cursor:pointer'
      );
      box.appendChild(b);
      return b;
    }

    var btnCheck = mkBtn('🔍 بررسی به‌روزرسانی');
    var btnFull = mkBtn('⬇️ دانلود نسخه جدید');
    var btnDirect = mkBtn('⚡ دانلود مستقیم (کم‌حجم)');
    var btnInstall = mkBtn('✅ نصب با ریستارت');
    var btnReleases = mkBtn('📦 مشاهدهٔ صفحهٔ انتشارها');
    show(btnFull, false);
    show(btnInstall, false);

    var note = document.createElement('div');
    note.setAttribute('style', 'font-size:12px;opacity:.75;line-height:1.9;margin-top:8px');
    note.textContent =
      'بازی ۱۰۰٪ آفلاین کار می‌کند؛ فقط دریافت آپدیت به اینترنت جهانی نیاز دارد.';
    box.appendChild(note);

    els = {
      box: box,
      ver: ver,
      status: status,
      btnCheck: btnCheck,
      btnFull: btnFull,
      btnDirect: btnDirect,
      btnInstall: btnInstall,
      btnReleases: btnReleases,
    };

    btnCheck.addEventListener('click', function () {
      checkNow(true);
    });
    btnFull.addEventListener('click', function () {
      if (manifestNewer && manifestNewer.downloadUrl) {
        shell.openExternal(manifestNewer.downloadUrl);
      } else {
        shell.openExternal(RELEASES_URL);
      }
    });
    btnDirect.addEventListener('click', function () {
      show(btnInstall, false);
      setStatus('در حال دانلود بخش‌های تغییریافتهٔ نسخهٔ جدید…');
      shell.downloadUpdate();
    });
    btnInstall.addEventListener('click', function () {
      shell.quitAndInstall();
    });
    btnReleases.addEventListener('click', function () {
      shell.openExternal(RELEASES_URL);
    });
    return box;
  }

  /**
   * بلوک را به پنل «فروشگاه من» بچسبان — افزوده‌ای، بدون جایگزینی.
   * پنل هر بار بازشدن innerHTML می‌شود، پس با MutationObserver دوباره
   * چسبانده می‌شود.
   */
  function ensureBlock() {
    if (!els) buildBlock();
    var host = document.getElementById('info-body');
    if (!host) {
      var card = document.querySelector('#start-screen .start-card');
      if (card) host = card;
    }
    if (!host || els.box.parentNode === host || appending) return;
    appending = true;
    host.appendChild(els.box);
    appending = false;
  }

  function offlineStatus() {
    manifestNewer = null;
    show(els.btnFull, false);
    show(els.btnDirect, false);
    show(els.btnInstall, false);
    setStatus(
      'الان به مانیفست آپدیت دسترسی نیست — شاید اینترنت جهانی در دسترس نباشد. ' +
        'بازی همچنان کامل و آفلاین کار می‌کند؛ بعداً دوباره «بررسی» را بزن یا از صفحهٔ انتشارها دانلود کن.'
    );
  }

  function checkNow(manual) {
    if (!manual) setStatus('در حال بررسی خودکار به‌روزرسانی…');
    var handled = false;
    return fetch(MANIFEST_URL, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('manifest http ' + res.status);
        return res.json();
      })
      .then(function (manifest) {
        handled = true;
        // نسخهٔ فعلی را از پوسته تازه کن (preload مقدار می‌دهد)
        return shell
          .getVersion()
          .then(function (v) {
            if (v) currentVersion = v;
          })
          .catch(function () {})
          .then(function () {
            // از electron-updater هم بپرس تا مسیر کم‌حجم آماده باشد
            shell.checkForUpdates().catch(function () {});
            if (manifest && manifest.version && isNewer(manifest.version, currentVersion)) {
              manifestNewer = manifest;
              show(els.btnFull, true);
              show(els.btnDirect, true);
              show(els.btnInstall, false);
              setStatus(
                '🆕 نسخه جدید منتشر شده است: ' +
                  manifest.version +
                  (manifest.notes ? ' — ' + manifest.notes : '')
              );
            } else {
              manifestNewer = null;
              show(els.btnFull, false);
              show(els.btnDirect, false);
              show(els.btnInstall, false);
              setStatus(
                '✅ برنامه به‌روز است' +
                  (currentVersion ? ' (نسخهٔ ' + currentVersion + ')' : '') +
                  '.'
              );
            }
          });
      })
      .catch(function () {
        if (!handled) offlineStatus();
      });
  }

  // ---------- رویدادهای electron-updater ----------
  if (typeof shell.onUpdateEvent === 'function') {
    shell.onUpdateEvent(function (ev) {
      if (!ev || !els) return;
      switch (ev.type) {
        case 'update-available':
          setStatus(
            '🆕 نسخهٔ تازه آمادهٔ دانلود مستقیم است' +
              (ev.version ? ' (نسخهٔ ' + ev.version + ')' : '') +
              ' — دکمهٔ «⚡ دانلود مستقیم» را بزن.'
          );
          show(els.btnDirect, true);
          break;
        case 'update-not-available':
          // اگر مانیفست تازه‌تر نشان داده، دکمه‌ها می‌مانند (ممکن است
          // این نسخه هنوز روی کانال آپدیت منتشر نشده باشد)
          if (!manifestNewer) setStatus('✅ برنامه به‌روز است.');
          break;
        case 'download-progress':
          setStatus(
            '⏬ دانلود نسخهٔ جدید: ' +
              faNum(Math.round(ev.percent || 0)) +
              '٪ — فقط بخش‌های تغییریافته می‌آید.'
          );
          break;
        case 'update-downloaded':
          show(els.btnDirect, false);
          show(els.btnInstall, true);
          setStatus('✅ نسخهٔ جدید دانلود شد — برای نصب، برنامه را ریستارت کن.');
          break;
        case 'error':
          setStatus(
            'دانلود مستقیم الان ممکن نشد — می‌توانی با «⬇️ دانلود نسخه جدید» فایل کامل را از صفحهٔ انتشارها بگیری.'
          );
          break;
        case 'checking-for-update':
          break;
      }
    });
  }

  buildBlock();
  ensureBlock();
  var infoBody = document.getElementById('info-body');
  if (infoBody && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      ensureBlock();
    }).observe(infoBody, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', ensureBlock);
  setTimeout(function () {
    checkNow(false);
  }, FIRST_CHECK_DELAY_MS);
  setInterval(function () {
    checkNow(false);
  }, CHECK_INTERVAL_MS);
})();
