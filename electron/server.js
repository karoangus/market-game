// =============================================================
//  server.js — سرور HTTP محلی روی 127.0.0.1 برای پوستهٔ Electron
//
//  ⚠️ فایل‌های برنامه با file:// سرو نمی‌شوند؛ فقط از همین سرور
//     محلی. دلیل: Service Worker، ماژول‌های ES (ایمپورت‌مپ)، fetch
//     و localStorage فقط روی http/https دقیقاً مثل PWA رفتار
//     می‌کنند. 127.0.0.1 «مبدأ امن» (secure context) هم هست و
//     ثبت Service Worker روی آن کار می‌کند.
//
//  این فایل Node خالص است (بدون Electron) تا در تست Node هم
//  بالا بیاید و تست شود.
// =============================================================
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

// پوشه‌هایی که هرگز از سرور محلی بیرون نمی‌روند (حتی داخل asar)
const DENIED_PREFIXES = ['electron', 'scripts', 'test', '.github', 'node_modules', 'tools', 'dist'];

function isDenied(rel) {
  if (rel.startsWith('.')) return true; // دات‌فایل‌ها (.git و…)
  const first = rel.split(path.sep)[0];
  return DENIED_PREFIXES.includes(first);
}

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

/** یک سرور استاتیکِ فقط-خواندنی روی ریشهٔ rootDir می‌سازد */
function createStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Method Not Allowed');
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
    } catch (_) {
      send(res, 400, 'Bad Request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';

    const rel = path.relative(root, path.resolve(root, '.' + pathname));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      // rel خالی یعنی خودِ ریشه — که با '/' هندل شده؛ بقیه: فرار از ریشه
      if (rel) {
        send(res, 403, 'Forbidden');
        return;
      }
    }
    if (isDenied(rel)) {
      send(res, 403, 'Forbidden');
      return;
    }

    const file = path.join(root, rel);
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        send(res, 404, 'Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': st.size,
        'X-Content-Type-Options': 'nosniff',
        // فایل‌های اپ (HTML/SW/مانيفست) همیشه تازه — مثل استراتژی خودِ SW
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(file).pipe(res);
    });
  });
}

// =============================================================
//  پورتِ ثابت — تا پیشرفت بازی «یکبارمصرف» نشود
//
//  🐛 باگ نسخهٔ ۲٫۳٫۰: سرور روی پورت تصادفی (۰) بالا می‌آمد؛ یعنی
//     هر اجرا یک origin تازه (127.0.0.1:xxxxx) داشت. localStorage و
//     کش Service Worker به origin بسته‌اند، پس هر بار بستن/بازکردن
//     برنامه، ذخیرهٔ بازی از اول شروع می‌شد — انگار برنامه یکبارمصرف
//     است. حالا پورت ثابتِ پیش‌فرض داریم و پورتِ استفاده‌شده در
//     userData ذخیره می‌شود تا اجراهای بعدی همان origin را ببینند.
//     (تک‌نمونه‌بودن پنجره یعنی تصادم پورت با خودمان نداریم؛ اگر
//     برنامهٔ دیگری پورت را گرفته بود، به پورت بعدی می‌رویم.)
// =============================================================
const DEFAULT_PORT = 18765;

function listenOnCandidate(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    });
  });
}

/**
 * سرور را روی اولین پورتِ آزاد از فهرست candidates بالا می‌آورد.
 * ۰ یعنی «تصادفی» (فقط آخرین گزینهٔ fallback). شمارهٔ واقعی پورت را برمی‌گرداند.
 */
async function listenWithFallback(server, candidates) {
  const tried = [...new Set(candidates.filter((p) => Number.isInteger(p) && p >= 0))];
  let lastErr = null;
  for (const port of tried) {
    try {
      return await listenOnCandidate(server, port);
    } catch (err) {
      lastErr = err;
      if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') throw err;
    }
  }
  throw lastErr || new Error('هیچ پورت آزادی پیدا نشد');
}

module.exports = { createStaticServer, MIME, DENIED_PREFIXES, DEFAULT_PORT, listenWithFallback };
