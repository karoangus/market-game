// =============================================================
//  test/fps.test.mjs — منطق کنترل اول‌شخص (بدون مرورگر)
//
//  اجرا:  npm run test:fps
//
//  چی چک می‌شود؟
//   • زاویه‌ها و محدودهٔ نگاه (pitch/yaw)
//   • حرکت با برخورد: بازیکن از دیوار رد نشود ولی کنارش «بلغزد»
//   • نقطهٔ شروع بازی جایی آزاد روی نقشه باشد (رگرسیون رایج!)
//   • کراس‌هیر: قفسه/صندوق فقط وقتی فعال شود که جلوی صورتت و نزدیک باشد
// =============================================================
import { NavGrid } from '../js/nav.js';
import {
  FirstPerson,
  clampPitch,
  normalizeAngle,
  yawPitchToward,
  slideMove,
  pickAimTarget,
  PLAYER_SPAWN,
  EYE_HEIGHT,
  WALK_SPEED,
  RUN_SPEED,
  PLAYER_RADIUS,
  computeBaseFov,
  touchLookSens,
  detectTouchMode,
  keyToCanonicalCodes,
  setKeyState,
  BASE_FOV,
  PORTRAIT_FOV_MAX,
  RUN_FOV_BOOST,
} from '../js/fps.js';
import { ROOM, SHELF_SLOTS, REGISTER, NAV } from '../js/layout.js';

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
const near = (a, b, eps = 1e-3) => Math.abs(a - b) < eps;

// ---------- ۱) زاویه‌ها ----------
console.log('۱) زاویه‌ها و محدودهٔ نگاه');
{
  check(clampPitch(0.5) === 0.5, 'pitch داخل محدوده همان می‌ماند');
  check(near(clampPitch(3), 1.45), 'pitch زیادی بالا، به سقف می‌خورد');
  check(near(clampPitch(-3), -1.45), 'pitch زیادی پایین، به کف می‌خورد');
  check(near(normalizeAngle(Math.PI * 3), Math.PI), 'زاویهٔ ۳π همان π است');
  check(near(normalizeAngle(Math.PI / 2), Math.PI / 2), 'زاویهٔ کوچک دست‌نخورده');
  check(near(normalizeAngle(-Math.PI * 2.5), -Math.PI / 2), 'زاویهٔ منفی هم می‌چرخد');
}

// ---------- ۲) yawPitchToward ----------
console.log('۲) yawPitchToward — چرخش درست به سمت هدف');
{
  // نگاه به -z : yaw باید ۰ باشد
  const a = yawPitchToward({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -2 });
  check(near(a.yaw, 0, 1e-6), `نگاه به ‎-z‎ یعنی yaw=۰ (بود ${a.yaw.toFixed(3)})`);
  check(near(a.pitch, 0, 1e-6), 'هدف هم‌سطح یعنی pitch=۰');
  // نگاه به +x : yaw باید -π/2 باشد
  const b = yawPitchToward({ x: 0, y: 1.6, z: 0 }, { x: 2, y: 1.6, z: 0 });
  check(near(b.yaw, -Math.PI / 2, 1e-6), `نگاه به ‎+x‎ یعنی yaw=‎-π/2 (بود ${b.yaw.toFixed(3)})`);
  // هدف پایین‌تر: pitch منفی
  const c = yawPitchToward({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0.4, z: -2 });
  check(c.pitch < -0.3 && c.pitch > -1.2, `نگاه به پایین: pitch منفی (${c.pitch.toFixed(2)})`);
}

// ---------- ۳) حرکت با برخورد ----------
console.log('۳) حرکت با برخورد روی شبکهٔ واقعی نقشه');
{
  const nav = new NavGrid();

  // نقطهٔ شروع بازیکن باید آزاد باشد — وگرنه بازی اول‌شخص داخل دیوار اسپاون می‌شود!
  check(nav.isFree(PLAYER_SPAWN.x, PLAYER_SPAWN.z), 'نقطهٔ شروع بازیکن آزاد است (داخل دیوار نیست)');

  // حرکت آزاد در راهرو: هر دو محور جابه‌جا می‌شوند
  {
    const pos = { x: 0.3, z: 0.9 };
    const r = slideMove(nav, pos, 0.1, -0.1);
    check(r.movedX !== 0 && r.movedZ !== 0, 'در فضای باز حرکت قطری کامل انجام می‌شود');
    check(near(pos.x, 0.4) && near(pos.z, 0.8), `جای جدید درست است (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`);
  }

  // فشار به دیوار جلو: نباید عبور کنی، ولی باید بتوانی کنارش بلغزی
  {
    const pos = { x: 0.0, z: 1.7 };
    slideMove(nav, pos, 0, 0.3);
    check(near(pos.z, 1.7), 'دیوار جلو را سوراخ نمی‌کنی');
    const r2 = slideMove(nav, pos, 0.12, 0.2);
    check(r2.movedX !== 0 && r2.movedZ === 0, 'همان لحظه می‌توانی امتداد دیوار بلغزی (سر خوردن)');
    check(near(pos.z, 1.7), '…ولی باز هم داخل دیوار نمی‌روی');
  }

  // نه حرکت به درون قفسهٔ دیوار پشت
  {
    const pos = { x: -1.7, z: -1.3 };
    slideMove(nav, pos, 0, -0.3);
    check(pos.z > -1.45, 'قفسه‌ها هم مانعند — از داخلشان رد نمی‌شوی');
  }

  // بیرون از مغازه آزاد است: روی پیاده‌رو می‌شود قدم زد
  {
    const pos = { x: 1.2, z: 3.0 };
    const r = slideMove(nav, pos, 0.2, 0.2);
    check(r.movedX !== 0 || r.movedZ !== 0, 'روی پیاده‌روِ بیرون هم راه می‌روی');
  }

  // ولی از مرز نقشه بیرون نمی‌روی (محدودهٔ سخت داخل کلاس کنترل)
  {
    const { fp } = makeFakeFirstPerson(nav);
    fp.attract = false;
    fp.yaw = Math.PI; // رو به +z — یعنی بیرون مغازه
    fp.pos.set(1.2, 0, NAV.maxZ - 0.24);
    fp.keys.KeyW = true;
    for (let i = 0; i < 90; i++) fp.update(1 / 60, false);
    check(fp.pos.z <= NAV.maxZ - 0.2 + 1e-6, `از انتهای نقشه بیرون نمی‌پری (z = ${fp.pos.z.toFixed(2)})`);
    check(fp.pos.z > NAV.maxZ - 0.6, '…ولی تا لبهٔ نقشه هم رفتی — نه اینکه گیر کرده باشی');
  }
}

// ---------- ۴) کراس‌هیر و انتخاب هدف ----------
console.log('۴) pickAimTarget — تعامل فقط وقتی جلوی صورتت و نزدیک است');
{
  const shelves = SHELF_SLOTS.map((s, i) => ({ id: `shelf${i}`, x: s.x, z: s.z }));

  // روبه‌روی قفسهٔ دیوار پشت ایستاده‌ای و به آن نگاه می‌کنی (نگاه به -z → yaw=0)
  {
    const aim = pickAimTarget({
      pos: { x: -1.72, z: -1.1 },
      yaw: 0,
      shelves,
      register: REGISTER.counter,
    });
    check(aim && aim.type === 'shelf' && aim.id === 'shelf0', 'قفسهٔ جلوی صورتت انتخاب می‌شود');
  }

  // پشت به همان قفسه → هیچ هدفی (صندوق هم دور است)
  {
    const aim = pickAimTarget({
      pos: { x: -1.72, z: -1.1 },
      yaw: Math.PI,
      shelves,
      register: REGISTER.counter,
    });
    check(aim === null || aim.type !== 'shelf' || aim.id !== 'shelf0', 'وقتی پشتت به قفسه است انتخاب نمی‌شود');
  }

  // کنار صندوق ایستاده‌ای و به میز نگاه می‌کنی (صندوق سمت -z توست → yaw=0)
  {
    const aim = pickAimTarget({
      pos: { x: REGISTER.counter.x, z: REGISTER.counter.z + 0.9 },
      yaw: 0,
      shelves,
      register: REGISTER.counter,
    });
    check(aim && aim.type === 'register', 'صندوق از فاصلهٔ نزدیک انتخاب می‌شود');
  }

  // روی پیاده‌رو، پشت به فروشگاه → هیچ هدفی در دید نیست
  {
    const aim = pickAimTarget({
      pos: { x: 1.2, z: 3.4 },
      yaw: Math.PI, // نگاه به +z یعنی دور از فروشگاه
      shelves,
      register: REGISTER.counter,
    });
    check(aim === null, 'به فضای خالی نگاه می‌کنی → هیچ هدفی انتخاب نمی‌شود');
  }

  // از راه دور: حتی روبه‌رو هم باشد شمرده نمی‌شود
  {
    const aim = pickAimTarget({
      pos: { x: REGISTER.counter.x, z: REGISTER.counter.z + 5.0 },
      yaw: 0,
      shelves,
      register: REGISTER.counter,
    });
    check(aim === null || aim.type !== 'register', 'از پنج‌متری نمی‌شود با صندوق تعامل کرد');
  }
}

// ---------- ۵) ثابت‌های بازیکن سالم‌اند ----------
console.log('۵) ثابت‌های بازیکن');
{
  check(EYE_HEIGHT > 1.3 && EYE_HEIGHT < ROOM.h - 0.4, `ارتفاع چشم منطقی است (${EYE_HEIGHT})`);
  check(RUN_SPEED > WALK_SPEED, 'تندروی از راه‌رفتن تندتر است');
  check(PLAYER_RADIUS > 0.1 && PLAYER_RADIUS < 0.5, 'شعاع بدن بازیکن معقول است');
  const sp = PLAYER_SPAWN;
  check(Math.abs(sp.x) < ROOM.w / 2 && Math.abs(sp.z) < ROOM.d / 2, 'نقطهٔ شروع داخل فروشگاه است');
}

// ---------- ۶) کنترل‌کنندهٔ کامل (بدون DOM) ----------
console.log('۶) کنترل‌کنندهٔ FirstPerson در محیط بدون مرورگر کار می‌کند');

/**
 * بدون هیچ DOM/WebGL یک FirstPerson واقعی می‌سازد (کلاس طوری نوشته شده
 * که بدون سند کار کند — برای تست). دوربین و سه‌بعدی جعلی‌اند.
 */
function makeFakeFirstPerson(nav) {
  const calls = { camPos: [], camRot: [] };
  const camera = {
    position: { set(x, y, z) { calls.camPos.push([x, y, z]); } },
    rotation: { order: '', set(x, y, z) { calls.camRot.push([x, y, z]); } },
    aspect: 1,
  };
  const canvas = { addEventListener() {}, style: {} };
  const world = { shelves: {}, nav, setDoor() {}, headless: false };
  const fp = new FirstPerson({ camera, canvas, world, isBlocked: () => false });
  return { fp, calls };
}

{
  const nav = new NavGrid();
  const { fp, calls } = makeFakeFirstPerson(nav);

  // قبل از شروع بازی: attract روشن است و دوربین آرام می‌چرخد
  check(fp.attract === true, 'در ابتدا حالت attract فعال است (دوربین نمایشی)');
  fp.update(0.016, false);
  fp.update(0.016, false);
  check(calls.camPos.length > 0, 'دوربین هر فریم به‌روزرسانی می‌شود');

  // خواندن ورودی و حرکت
  fp.attract = false;
  fp.keys.KeyW = true;
  const z0 = fp.pos.z;
  for (let i = 0; i < 60; i++) fp.update(1 / 60, false);
  const dz = Math.abs(fp.pos.z - z0) + Math.abs(fp.pos.x - PLAYER_SPAWN.x);
  check(dz > 0.15, `با نگه‌داشتن W حرکت می‌کنی (${dz.toFixed(2)} متر)`);

  // وقتی رابط باز است (blocked)، ورودی نمی‌خوانَد
  const px = fp.pos.x;
  const pz = fp.pos.z;
  for (let i = 0; i < 30; i++) fp.update(1 / 60, true);
  check(
    Math.abs(fp.pos.x - px) + Math.abs(fp.pos.z - pz) < 0.06,
    'با باز بودن پنل، ورودی حرکت خوانده نمی‌شود'
  );

  // ریست نرم به نقطهٔ شروع (کلید را رها کرده‌ایم)
  fp.keys = Object.create(null);
  fp.resetToSpawn();
  for (let i = 0; i < 60; i++) fp.update(1 / 60, false);
  check(
    near(fp.pos.x, PLAYER_SPAWN.x, 1e-6) && near(fp.pos.z, PLAYER_SPAWN.z, 1e-6),
    'دکمهٔ «برگشت» بازیکن را نرم به نقطهٔ شروع برمی‌گرداند'
  );
  check(fp.mode === 'play', 'بعد از ریست، حالت بازی برمی‌گردد');

  // اینترو در را باز و در پایان بسته می‌کند؛ حالت به play برمی‌گردد
  let doorLog = [];
  const world2 = { shelves: {}, nav, setDoor: (o) => doorLog.push(o), headless: false };
  const fp2 = new FirstPerson({
    camera: { position: { set() {} }, rotation: { order: '', set() {} } },
    canvas: { addEventListener() {}, style: {} },
    world: world2,
    isBlocked: () => false,
  });
  fp2.playIntro();
  for (let i = 0; i < 260; i++) fp2.update(1 / 60, false);
  check(fp2.mode === 'play', 'اینترو تمام می‌شود و کنترل آزاد می‌شود');
  check(doorLog.includes(true), 'در حین اینترو در باز شد');
  check(doorLog[doorLog.length - 1] === false, 'بعد از ورود، در بسته شد');
  check(near(fp2.pos.x, PLAYER_SPAWN.x, 1e-6) && near(fp2.pos.z, PLAYER_SPAWN.z, 1e-6),
    'اینترو دقیقاً روی نقطهٔ شروع بازیکن تمام می‌شود');
}

// ---------- ۷) FOV پویا: حالت عمودی + تندروی ----------
console.log('۷) computeBaseFov — FOV بر اساس جهت‌گیری صفحه');
{
  check(computeBaseFov(16 / 9) === BASE_FOV, 'حالت افقی: FOV عمودی همان ۶۸ می‌ماند');
  check(computeBaseFov(1) === BASE_FOV, 'صفحهٔ مربع: FOV پایه');
  const p = computeBaseFov(390 / 844); // موبایلِ رایج، عمودی
  check(
    p > BASE_FOV && p <= PORTRAIT_FOV_MAX,
    `حالت عمودی: دید پهن‌تر می‌شود ولی فیش‌ای نمی‌شود (${p.toFixed(1)}°)`
  );
  check(
    computeBaseFov(0.5) > computeBaseFov(0.85),
    'هرچه صفحه باریک‌تر، FOV پهن‌تر'
  );
  check(computeBaseFov(0) === BASE_FOV, 'aspect نامعتبر → مقدار پیش‌فرض');
  check(computeBaseFov(NaN) === BASE_FOV, 'aspect NaN → مقدار پیش‌فرض');
  check(computeBaseFov(-2) === BASE_FOV, 'aspect منفی → مقدار پیش‌فرض');
}

console.log('۸) touchLookSens — حساسیت نگاهِ لمسی با اندازهٔ صفحه مقیاس می‌شود');
{
  check(touchLookSens(400) > 0, 'حساسیت مثبت است');
  check(touchLookSens(1000) >= touchLookSens(400), 'صفحهٔ بزرگ‌تر → حساسیتِ کمتر/مساوی در هر پیکسل');
  check(touchLookSens(100) === touchLookSens(200), 'صفحه‌های خیلی کوچک قفل (clamp) می‌شوند');
  check(touchLookSens(1000) === touchLookSens(1600), 'صفحه‌های خیلی بزرگ قفل (clamp) می‌شوند');
}

console.log('۹) کنترل‌کننده: FOV عمودی، همگام‌سازی نرم، و بولستِ تندروی');
{
  const nav = new NavGrid();
  const { fp } = makeFakeFirstPerson(nav);

  // در حالت عمودی، FOV پایه باید پهن‌تر از حالت افقی شود
  fp.setAspect(16 / 9);
  check(fp.baseFov === BASE_FOV, 'setAspect افقی → FOV پایه');
  fp.setAspect(390 / 844);
  check(fp.baseFov > BASE_FOV, `setAspect عمودی → FOV پایه پهن‌تر (${fp.baseFov.toFixed(1)})`);
  check(fp.portrait === true, 'پرچم portrait روشن می‌شود');

  // دوربین واقعی (شبه‌three.js): FOV باید به‌آرامی به مقصد برسد
  let camFov = 68;
  const cam = {
    position: { set() {} },
    rotation: { order: '', set() {} },
    fov: 68,
    updateProjectionMatrix() {
      camFov = this.fov;
    },
  };
  const world = { shelves: {}, nav, setDoor() {}, headless: false };
  const fp2 = new FirstPerson({ camera: cam, canvas: { addEventListener() {}, style: {} }, world, isBlocked: () => false });
  fp2.attract = false;
  fp2.setAspect(390 / 844);
  for (let i = 0; i < 120; i++) fp2.update(1 / 60, false);
  check(camFov > 68 && camFov <= PORTRAIT_FOV_MAX + 1, `دوربین به FOV عمودی همگام شد (${camFov.toFixed(1)}°)`);

  // هنگام تندروی، FOV هدف کمی باز‌تر است
  fp2.keys.KeyW = true;
  fp2.touchRun = true; // معادلِ نگه‌داشتنِ دکمهٔ 🏃
  fp2.update(1 / 60, false);
  check(
    fp2.fovTarget === fp2.baseFov + RUN_FOV_BOOST,
    `تندروی → FOV هدف ${RUN_FOV_BOOST} درجه باز‌تر (${fp2.fovTarget.toFixed(1)})`
  );

  // با رهاکردن، FOV هدف به پایه برمی‌گردد
  fp2.keys.KeyW = false;
  fp2.touchRun = false;
  fp2.update(1 / 60, false);
  check(fp2.fovTarget === fp2.baseFov, 'پایان تندروی → FOV هدف به پایه برمی‌گردد');
}

console.log('۱۰) دسکتاپ: تشخیص لمسی، نگاشت کلیدِlayoutها، و نگاه با کشیدنِ ماوس');
{
  // لپ‌تاپ لمسی ویندوزی: هم coarse هم fine → ماوس برنده است (باگ قدیمی:
  // maxTouchPoints>0 کافی بود و Pointer Lock هرگز درخواست نمی‌شد)
  check(detectTouchMode({ coarse: true, fine: true, maxTouchPoints: 10 }) === false, 'لپ‌تاپ لمسی با ماوس → حالت ماوس، نه لمسی');
  check(detectTouchMode({ coarse: true, fine: false }) === true, 'گوشی/تبلتِ لمسیِ خالص → حالت لمسی');
  check(detectTouchMode({ coarse: false, fine: true }) === false, 'فقط ماوس/ترک‌پد → حالت ماوس');
  check(detectTouchMode({ coarse: false, fine: false, maxTouchPoints: 5 }) === true, 'بدون اطلاعات دقیق → حدسِ لمسی از maxTouchPoints');
  check(detectTouchMode({}) === false, 'بدون هیچ اطلاعاتی → ماوس');

  // نگاشت بر اساس e.key: چیدمان فارسی (ص ش س ی) و AZERTY ‏(ZQSD)
  check(keyToCanonicalCodes('', 'w').includes('KeyW'), 'حرف w → جلو');
  check(keyToCanonicalCodes('', 'z').includes('KeyW'), 'AZERTY: حرف z → جلو');
  check(keyToCanonicalCodes('', 'ص').includes('KeyW'), 'فارسی: ص (جای W) → جلو');
  check(keyToCanonicalCodes('', 'ش').includes('KeyA'), 'فارسی: ش (جای A) → چپ');
  check(keyToCanonicalCodes('', 'س').includes('KeyS'), 'فارسی: س (جای S) → عقب');
  check(keyToCanonicalCodes('', 'ی').includes('KeyD'), 'فارسی: ی (جای D) → راست');
  check(keyToCanonicalCodes('KeyW', 'ص').filter((c) => c === 'KeyW').length === 1, 'code و key هر دو KeyW بدهند → یکی حساب می‌شود');
  check(keyToCanonicalCodes('', ' ').includes('Space'), 'Space با e.key هم شناخته می‌شود');
  check(keyToCanonicalCodes('', 'Shift').includes('ShiftLeft'), 'Shift با e.key هم شناخته می‌شود');

  // setKeyState بالا/پایین
  {
    const keys = Object.create(null);
    setKeyState(keys, '', 'w', true);
    check(keys.KeyW === true, 'setKeyState پایین: KeyW روشن');
    setKeyState(keys, '', 'w', false);
    check(!keys.KeyW, 'setKeyState بالا: KeyW خاموش');
  }

  // حرکت فقط با حرفِ کلید (بدون e.code) — سناریوی کیبورد فارسی
  {
    const nav = new NavGrid();
    const { fp } = makeFakeFirstPerson(nav);
    fp.attract = false;
    setKeyState(fp.keys, '', 'ص', true);
    const z0 = fp.pos.z;
    for (let i = 0; i < 60; i++) fp.update(1 / 60, false);
    check(Math.abs(fp.pos.z - z0) > 0.1, 'با حرف فارسیِ «ص» هم به جلو حرکت می‌کنی');
  }

  // کشیدنِ ماوس = نگاه (وقتی Pointer Lock نیست)
  {
    const nav = new NavGrid();
    const { fp } = makeFakeFirstPerson(nav);
    fp.attract = false;
    const yaw0 = fp.yaw;
    fp._setTouchMode(true);
    fp._onPointerDown({ pointerType: 'mouse', pointerId: 7, clientX: 10, clientY: 10 });
    check(fp.touchMode === false, 'اولین کلیکِ واقعیِ ماوس روی لپ‌تاپ لمسی → حالت لمسی اصلاح می‌شود');
    fp._startDragLook({ pointerId: 7, clientX: 100, clientY: 100 });
    fp._onMouseDragMove({ pointerId: 7, clientX: 140, clientY: 100 });
    check(fp.yaw < yaw0 - 0.05, `کشیدنِ ماوس به راست نگاه را می‌چرخاند (${(yaw0 - fp.yaw).toFixed(3)} رادیان)`);
    check(fp._suppressClick === true, 'کلیکِ پایانیِ درگ سرکوب می‌شود تا قفل را ناخواسته تریگر نکند');
    fp._onPointerUp({ pointerId: 7 });
    check(fp._dragLook === null, 'با رهاکردنِ دکمه، درگ تمام می‌شود');
  }
}

console.log('۱۱) کلید T: سوییچِ موس بین نگاه و نشانگر آزاد');
{
  check(keyToCanonicalCodes('', 't').includes('KeyT'), 'حرف t → KeyT');
  check(keyToCanonicalCodes('', 'ف').includes('KeyT'), 'فارسی: ف (جای T) → KeyT');

  const nav = new NavGrid();
  const { fp } = makeFakeFirstPerson(nav);
  fp.attract = false;
  fp.touchMode = false;
  let lockCalls = 0;
  fp.canvas.requestPointerLock = () => {
    lockCalls++;
  };

  // موس آزاد → T قفل می‌کند (نگاه با موس)
  fp.locked = false;
  fp.toggleMouseLock();
  check(lockCalls === 1, 'با موسِ آزاد، T قفلِ نگاه را درخواست می‌کند');

  // موس قفل → T آزادش می‌کند (نشانگر برای کلیک روی HUD)
  fp.locked = true;
  fp.toggleMouseLock();
  check(fp.locked === false, 'با موسِ قفل‌شده، T نشانگر را آزاد می‌کند');

  // روی موبایل بی‌اثر است
  fp.touchMode = true;
  fp.locked = false;
  fp.toggleMouseLock();
  check(lockCalls === 1, 'در حالت لمسی، T قفلِ ماوس درخواست نمی‌کند');

  // در حالت attract (منوی شروع) هم کاری نمی‌کند
  fp.touchMode = false;
  fp.attract = true;
  fp.toggleMouseLock();
  check(lockCalls === 1, 'در منوی شروع، T کاری نمی‌کند');
}

console.log('');
console.log(`${passed} تست گذشت، ${failed} تست شکست`);
if (failed) process.exit(1);
