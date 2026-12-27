/* page.js: everything around the cup. In order: the heating estimate, the heat field behind the page,
   the big COLD / HOT letters, the pull, one pose of the cup per section, the controls, and the frame loop. */

(() => {
'use strict';

/* Paste the address of a sign-up form here and "Join the list" buttons appear. Left empty, they stay hidden. */
const SIGNUP = '';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
const seg = (x, a, b) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };      // smooth 0 to 1 between a and b
const DEG = Math.PI / 180;

/* ---------- 1. the heating estimate ----------
   One row every 10 seconds after the pull: drink, heater, outside of the sleeve, in Celsius.
   From a simple heat balance: 100 g of lime, 55 mL of water, 355 mL of drink starting at 20. Not measured. */
const CURVE = [[20, 20, 20], [20, 23, 20.1], [20, 26, 20.3], [20, 29, 20.7], [20, 33, 21.2], [20, 37, 21.8], [20, 42, 22.6], [20, 48, 23.6], [20, 55, 24.9], [20, 65, 26.4], [20, 81, 28.5],
  [22.6, 100, 31.4], [29.5, 100, 34.3], [35.8, 100, 37], [41.2, 100, 39.4], [45.9, 100, 41.5], [49.9, 100, 43.4], [53.4, 100, 45.2], [56.4, 100, 46.8], [59, 100, 48.2], [61.2, 100, 49.4],
  [63.1, 100, 50.6], [64.8, 100, 51.6], [66.3, 100, 52.5], [67.5, 100, 53.4]];
const READY = 210;                                              // seconds: about 3 and a half minutes
const at = (t, i) => { const k = clamp(t / 10, 0, CURVE.length - 1), a = Math.floor(k), b = Math.min(a + 1, CURVE.length - 1); return mix(CURVE[a][i], CURVE[b][i], k - a); };
const clockText = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
/* what the inside of the cup looks like t seconds after the pull */
const inside = t => ({ td: at(t, 0), th: at(t, 1), ts: at(t, 2), ember: seg(t, 8, 100), front: mix(40, 176, seg(t, 82, 128)), gas: .95 * seg(t, 78, 112), puff: seg(t, 185, 215),
  plume: seg(t, 188, 214), water: 1 - seg(t, .5, 7), rain: seg(t, .5, 2) * (1 - seg(t, 8, 12)), tab: 44 * seg(t, 0, 2) });

/* ---------- 2. the heat field: a small grid of temperatures, spread and cooled every frame, coloured and stretched over the page ---------- */
const field = (() => {
  const c = $('#field'), g = c.getContext('2d', { alpha: false }), LUT = new Uint8ClampedArray(1024 * 3);
  const stops = [[0, 18, 52, 206], [.07, 28, 73, 255], [.24, 72, 58, 255], [.38, 142, 42, 240], [.5, 216, 34, 150], [.62, 255, 56, 78], [.78, 255, 90, 31], [.9, 255, 140, 32], [1, 255, 200, 64]];
  for (let i = 0, s = 0; i < 1024; i++) {
    const x = i / 1023; while (x > stops[s + 1][0]) s++;
    const k = (x - stops[s][0]) / (stops[s + 1][0] - stops[s][0]);
    for (let j = 0; j < 3; j++) LUT[i * 3 + j] = mix(stops[s][j + 1], stops[s + 1][j + 1], k);
  }
  let W = 0, H = 0, a, b, img;
  function size(w, h) {
    const nw = Math.round(Math.sqrt(9000 * w / h)), nh = Math.round(9000 / nw);       // about 9000 cells whatever the window's shape
    if (nw === W && nh === H) return;
    W = c.width = nw; H = c.height = nh; a = new Float32Array(W * H).fill(.07); b = new Float32Array(W * H); img = g.createImageData(W, H); img.data.fill(255);
  }
  function warm(px, py, amount, r) {                             // a fingerprint: x and y are 0 to 1 across the window
    const cx = px * W, cy = py * H, R = r * W;
    for (let y = Math.max(0, cy - R * 2 | 0); y < Math.min(H, cy + R * 2); y++) for (let x = Math.max(0, cx - R * 2 | 0); x < Math.min(W, cx + R * 2); x++) {
      const d = ((x - cx) ** 2 + (y - cy) ** 2) / (R * R); a[y * W + x] = Math.min(1, a[y * W + x] + amount * Math.exp(-d * 2));
    }
  }
  /* heat 0 to 1 is the level; when "from" is given the heat rises like a tide from that point across the page */
  function step(dt, t, heat, from, rate) {
    const k = 1 - Math.exp(-dt * rate), D = .22, col = [], sin = Math.sin, cos = Math.cos;
    for (let x = 0; x < W; x++) { const u = x / W; col.push([sin(u * 5.1 + t * .35) * .5, sin(u * 2.2 + t * .21) * .5, cos(u * 2.2 + t * .21) * .5, from ? 1.3 - heat * 1.75 + Math.abs(u - from.x) * .34 * (1 - heat) + sin(u * 8 + t * .4) * .02 : 0]); }
    for (let y = 0, i = 0; y < H; y++) {
      const v = y / H, r0 = sin(v * 4.3 - t * .27), r1 = cos(v * 3.1), r2 = sin(v * 3.1), hotRow = .77 + (v - .55) * .10;
      for (let x = 0; x < W; x++, i++) {
        const c = col[x], wob = c[0] * r0 + c[1] * r1 - c[2] * r2, q = from ? clamp((v - c[3]) / .2) : heat;      // wob: slow drifting unevenness
        const base = mix(.07 + wob * .022, hotRow + wob * .03, q) + q * (1 - q) * .17;                             // a brighter rim where hot meets cold
        const m = a[i], s = m + (a[x ? i - 1 : i] + a[x < W - 1 ? i + 1 : i] + a[y ? i - W : i] + a[y < H - 1 ? i + W : i] - 4 * m) * D;
        b[i] = s + (base - s) * k;
      }
    }
    [a, b] = [b, a];
  }
  function paint() {
    const d = img.data;
    for (let i = 0, j = 0; i < a.length; i++, j += 4) { const q = clamp(a[i]) * 1023 | 0; d[j] = LUT[q * 3]; d[j + 1] = LUT[q * 3 + 1]; d[j + 2] = LUT[q * 3 + 2]; }
    g.putImageData(img, 0, 0);
  }
  return { size, warm, step, paint };
})();

/* ---------- 3. the big letters: C(cup)LD and H(cup)T ---------- */
const word = { cold: $('#cold'), hot: $('#hot'), wide: true, H: 0, top: 0, cw: 62, hw: 100, vw: 0, vh: 0 };
const CUP_W = 94.7 / 180.5;                                      // the cup's width for each unit of height
function layWord() {
  const vw = word.vw = root.clientWidth, vh = word.vh = $('#hero').offsetHeight, pen = document.createElement('canvas').getContext('2d');
  pen.font = '900 200px Anybody'; const m = pen.measureText('H'), cap = m.actualBoundingBoxAscent / 200, up = m.fontBoundingBoxAscent / 200, down = m.fontBoundingBoxDescent / 200;
  word.wide = vw > 620;
  const room = vw - (word.wide ? 2 * Math.max(vw * .035, 16) : 32), wOf = (el, wd) => { el.style.setProperty('--wd', wd + '%'); let s = 0; for (const i of el.children) if (!word.wide || !i.classList.contains('o')) s += i.getBoundingClientRect().width; return s; };
  if (word.wide) {
    word.H = Math.min(vh * .585, vw * .452, vh - 326); word.top = Math.max(94, Math.min((vh - word.H) * .27, 180));
  } else {
    word.H = clamp(vh * .2, 100, 210); word.top = 92;
  }
  const fs = word.H / cap;
  for (const el of [word.cold, word.hot]) {
    el.classList.toggle('swap', word.wide);
    el.style.setProperty('--fs', fs + 'px'); el.style.top = word.top + 'px'; el.style.height = word.H + 'px'; el.style.lineHeight = word.H + 'px';
    el.style.gap = word.H * (word.wide ? .035 : .01) + 'px';
    for (const i of el.children) { i.style.transform = `translateY(${word.H - ((word.H - (up + down) * fs) / 2 + up * fs)}px)`; if (i.classList.contains('o')) i.style.width = word.wide ? word.H * CUP_W * 1.02 + 'px' : ''; }
  }
  const fit = (el, lo, hi) => {                                  // the widest setting that still fits the window
    const want = room - (word.wide ? word.H * CUP_W * 1.02 : 0) - (el.children.length - 1) * word.H * (word.wide ? .035 : .01);
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; wOf(el, mid) > want ? hi = mid : lo = mid; } return lo;
  };
  word.low = $('.hero-foot').offsetTop;                          // on a phone the cup fills the space down to the text
  word.cw = fit(word.cold, 50, 100); word.hw = fit(word.hot, 50, 150);
}
function drawWord(heat, t) {
  const vh = innerHeight, box = word.cold.getBoundingClientRect(), tide = (1.12 - heat * 1.32) * vh;      // where the heat has risen to
  word.cold.style.setProperty('--wd', mix(word.cw * .94, word.cw * 1.12, heat) + '%');
  word.hot.style.setProperty('--wd', mix(Math.max(50, word.hw * .7), word.hw, seg(heat, .25, 1)) + '%');
  const edge = [], n = 16, y = x => clamp(tide - box.top + Math.sin(x * 9 + t * 5) * 7 * (heat > 0 && heat < 1), -400, 4000);
  for (let i = 0; i <= n; i++) edge.push(`${i / n * 100}% ${y(i / n).toFixed(1)}px`);
  word.cold.style.clipPath = heat <= 0 ? '' : `polygon(0 -400px, 100% -400px, ${edge.slice().reverse().join(',')})`;
  word.hot.style.clipPath = heat >= 1 ? '' : `polygon(${edge.join(',')}, 100% 4000px, 0 4000px)`;
  word.cold.style.visibility = heat < 1 ? 'visible' : 'hidden'; word.hot.style.visibility = heat > 0 ? 'visible' : 'hidden';
}

/* ---------- 4. the pull ---------- */
const S = { phase: 'cold', t0: 0, clock: 0, heat: 0, tab: 0, tabGoal: 0, drag: null, plume: 0, hotAt: 0 };
const say = s => { $('#say').textContent = s; };
function setPhase(p) {
  S.phase = p; root.classList.toggle('is-cold', p === 'cold');
  $('#pull').textContent = p === 'cold' ? 'Pull the tab' : 'Cool it down';
  $('#grab').hidden = p !== 'cold';
}
function heatUp() {
  if (S.phase !== 'cold') return;
  S.t0 = performance.now(); S.tabGoal = 44; setPhase('heating'); say('Heating');
  if (calm) { S.clock = READY; S.heat = 1; S.tab = 44; done(); }
}
function done() { S.hotAt = performance.now(); setPhase('hot'); say('Hot. The drink is at about ' + Math.round(at(READY, 0)) + ' degrees.'); }
function coolDown() { S.t0 = performance.now(); S.from = S.heat; S.tabGoal = 0; setPhase('cooling'); if (calm) { S.heat = S.clock = S.tab = 0; setPhase('cold'); } }
function runPull(now, dt) {
  if (S.phase === 'heating') {
    const k = (now - S.t0) / 7000; S.clock = READY * clamp(k); S.heat = seg(k, .08, .95);
    if (k >= 1.02) { S.heat = 1; done(); }
  } else if (S.phase === 'cooling') {
    const k = (now - S.t0) / 1100; S.heat = S.from * (1 - seg(k, 0, 1)); S.clock = Math.min(S.clock, READY * S.heat);
    if (k >= 1) { S.heat = S.clock = 0; setPhase('cold'); say('Cold again'); }
  }
  if (!S.drag) S.tab += (S.tabGoal - S.tab) * (1 - Math.exp(-dt * (S.tabGoal ? 16 : 11)));
  const puff = S.phase === 'heating' ? seg(S.clock, 186, 208) : S.phase === 'hot' ? mix(1, .5, seg(now - S.hotAt, 2500, 7000)) : 0;
  S.plume += (puff - S.plume) * (1 - Math.exp(-dt * 5));
}
$('#pull').onclick = () => S.phase === 'cold' ? heatUp() : coolDown();
$('#again').onclick = () => { scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); if (S.phase !== 'cold') coolDown(); };
const grab = $('#grab');
grab.onpointerdown = e => { S.drag = { y: e.clientY, x: e.clientX, tab: S.tab, far: 0 }; grab.setPointerCapture(e.pointerId); };
grab.onpointermove = e => { if (!S.drag) return; const d = (e.clientY - S.drag.y) / mm; S.drag.far = Math.max(S.drag.far, Math.abs(d) * mm); S.tab = clamp(S.drag.tab + (d > 44 ? 44 + (d - 44) * .15 : d), 0, 50); if (S.tab >= 43) { S.drag = null; heatUp(); } };
grab.onpointerup = grab.onpointercancel = e => { if (!S.drag) return; const { far } = S.drag; S.drag = null; if (S.tab > 24) heatUp(); else S.tabGoal = 0; grab.skip = far > 6; };
grab.onclick = () => { if (!grab.skip) heatUp(); grab.skip = false; };

/* ---------- 5. one pose of the cup for each section ---------- */
let cup = null, mm = 2, now0 = 0;                                // mm: how many pixels one millimetre of the cup takes up
const sections = $$('main > section'), stageOf = s => $('.stage', s);
const IN = { t: 150, scan: .5, run: false }, PICK = { name: null, last: null, k: 0 };
const PART = {                                                   // middle height and size of each part, for the close-up
  lid: [174, 94], film: [170, 90], flap: [168, 96], wall: [117, 108], sleeve: [83, 166], body: [86, 172], strip: [40, 88], pouch: [25, 70], tub: [35, 74], base: [4, 78] };
const SIDE = { lid: -1, film: -1, flap: -1, wall: -1, sleeve: -1, body: 1, strip: 1, pouch: 1, tub: 1, base: 1 }, SHIFT = { lid: 44, film: 28, flap: 12, wall: -26, sleeve: -108, body: 38, strip: -8, pouch: -48, tub: -100, base: -128 };

const poses = {
  hero(t) {
    const h = word.H, vw = root.clientWidth, idle = calm ? 0 : 1, scroll = -$('#hero').getBoundingClientRect().top;
    let cx = vw / 2, cy, px;
    if (word.wide) { const o = w => { const r = w.children[1].getBoundingClientRect(); return r.left + r.width / 2; }; cx = mix(o(word.cold), o(word.hot), seg(S.heat, .05, .9)); px = h; cy = word.top + h / 2 - scroll; }
    else { const top = word.top + h * .52; px = Math.min(word.low - 30 - top, word.vh * .42, vw * .95); cy = top + px / 2 - scroll - S.tab / 44 * px * .17; }     // it lifts a little as the tab comes out
    const nudge = S.phase === 'cold' && !S.drag && !grab.used ? Math.max(0, Math.sin(t * 1.9)) ** 6 * 4 * idle : 0;                  // the tab bobs until someone takes the hint
    return { cx, cy, px, yaw: (-9 + Math.sin(t * .55) * 6 * idle) * DEG, pitch: 7 * DEG, tab: S.tab + nudge, glow: seg(S.clock, 4, 120) * (S.phase === 'hot' ? .8 : 1), plume: S.plume, warm: S.heat };
  },
  how(t, r, p) {
    const q = p * 4, a = k => seg(q, k[0], k[1]), small = root.clientWidth <= 860;        // on a phone, leave room for the tab above the words
    return { ...r, px: r.px * mix(.70, small ? .74 : .8, a([.9, 1.2])) * mix(1, small ? .84 : .94, a([3, 3.4])),
      cy: r.cy + r.px * (.115 * (1 - a([.85, 1.1])) + .03 * a([1.95, 2.3]) - (small ? .05 : 0) * a([.9, 1.2])),
      yaw: mix(mix(22, -84, a([1, 1.3])), 26, a([3, 3.4])) * DEG, pitch: mix(mix(30, 7, a([.85, 1.1])), 34, a([3.15, 3.7])) * DEG, roll: -9 * a([3.15, 3.7]) * DEG,
      lid: 46 * a([.08, .34]) * (1 - a([.8, .98])), film: .001 + .999 * a([.32, .72]), slice: a([1.02, 1.3]) * (1 - a([2.96, 3.2])),
      tab: 44 * a([1.32, 1.6]), water: 1 - a([1.44, 1.86]), rain: a([1.42, 1.5]) * (1 - a([1.84, 1.96])), ember: a([1.55, 2]), glow: .9 * a([3, 3.3]),
      gas: a([1.95, 2.15]), front: mix(44, 176, a([2, 2.5])), plume: a([2.45, 2.75]) * (1 - .55 * a([3.1, 3.5])), puff: a([2.45, 2.75]), warm: a([1.6, 2.4]) };
  },
  inside(t, r) { const n = inside(IN.t); const small = root.clientWidth <= 860; return { ...r, px: r.px * (small ? .8 : .86), cy: r.cy - r.px * (small ? .08 : .035), yaw: -90 * DEG, pitch: 3 * DEG, slice: 1, film: 1, therm: 1, scan: r.left + r.w * IN.scan, warm: .5, ...n }; },
  parts(t, r) {
    const k = PICK.k, n = PICK.last, open = seg(1 - (r.cy - innerHeight * .5) / (innerHeight * .75), .1, .8);
    const flat = { ...r, px: Math.min(r.px * .47, r.w * .80), focus: -42 * open, yaw: -16 * DEG, pitch: 13 * DEG, apart: open, warm: .5, film: .0001 };
    if (!n || k < .002) return flat;
    const [z, size] = PART[n], big = Math.min(r.px * .62, r.w * .72) / size * 180.5, turn = -16 * DEG + (calm ? 0 : t * .5) * k, off = SIDE[n] * 60;
    return { ...flat, px: mix(flat.px, big, k), focus: mix(flat.focus, z - 90 + SHIFT[n], k), cx: r.cx - off * Math.cos(turn) * mix(flat.px, big, k) / 180.5 * k, yaw: turn, pitch: (n === 'base' ? -34 : n === 'body' || n === 'wall' || n === 'tub' ? 24 : 16) * k * DEG + 13 * (1 - k) * DEG, pick: n, pickMix: k };
  },
  places(t, r) { const wide = root.clientWidth > 860; return { ...r, px: wide ? Math.min(innerHeight * 1.25, r.w * 2.3) : r.px * 1.15, cy: r.cy + (wide ? innerHeight * .34 : r.px * .22), cx: r.cx + (wide ? r.w * .06 : 0), yaw: (172 + Math.sin(t * .3) * 10) * DEG, pitch: 27 * DEG, plume: .95, glow: .55, warm: 1, film: 1 }; },
  questions(t, r) { return { ...r, px: Math.min(r.px * .98, r.w * 1.35), cx: root.clientWidth * .8, yaw: (8 + Math.sin(t * .4) * 8) * DEG, pitch: -58 * DEG, roll: 10 * DEG, warm: .5 }; },
  end(t, r) { return { ...r, px: r.px * .86, cy: r.cy - r.px * .02, yaw: (-14 + Math.sin(t * .5) * 10) * DEG, pitch: 10 * DEG, plume: .8, glow: .7, warm: 1 }; }
};
const cur = {}; let active = null, lastRect = null, shown = 1;
function follow(t, dt) {
  const mid = innerHeight * .5;
  let sec = sections.find(s => { const r = s.getBoundingClientRect(); return r.top <= mid && r.bottom > mid; }) || sections[0];
  const st = stageOf(sec), b = st && st.getBoundingClientRect(), name = sec.id;
  const has = name === 'hero' || (b && b.height > 0);
  shown += ((has ? 1 : 0) - shown) * (1 - Math.exp(-dt * 9)); canvas.style.opacity = shown > .99 ? '' : shown < .02 ? 0 : shown.toFixed(3);
  if (!has) return false;
  const r = b && { cx: b.left + b.width / 2, cy: b.top + b.height / 2, px: b.height, w: b.width, left: b.left };
  const box = sec.getBoundingClientRect(), goal = poses[name](t, r, clamp(-box.top / Math.max(1, box.height - innerHeight), 0, .9999));
  if (goal.slice === undefined) goal.slice = 0;
  const live = Object.assign({ yaw: 0, pitch: 0, roll: 0, focus: 0, slice: 0, tab: 0, film: 0, lid: 0, water: 1, rain: 0, gas: 0, front: 0, plume: 0, puff: 0, glow: 0, ember: 0, warm: 0, td: 20, th: 20, ts: 20, therm: 0, apart: 0, pickMix: 0 }, goal);
  // ride along with the page while scrolling inside a section, and glide over when the section changes
  if (active === name && lastRect !== null) cur.cy += goal.cy - lastRect; else if (active) glide = 1;
  lastRect = goal.cy; active = name;
  glide = Math.max(0, glide - dt / .9);
  const soft = cur.px === undefined ? 1 : 1 - Math.exp(-dt * mix(26, 5.5, glide ** .5));
  while (Math.abs(live.yaw - (cur.yaw ?? live.yaw)) > Math.PI) live.yaw += live.yaw < cur.yaw ? 2 * Math.PI : -2 * Math.PI;   // always turn the short way
  for (const k in live) if (typeof live[k] === 'number' && !['w', 'left', 'therm', 'scan'].includes(k)) cur[k] = cur[k] === undefined ? live[k] : cur[k] + (live[k] - cur[k]) * soft;
  cur.therm = live.therm && cur.slice > .3 ? 1 : 0; cur.scan = live.scan ?? 0; cur.pick = live.pick || null; cur.time = t;
  mm = cur.px / 180.5;
  return true;
}
let glide = 0;

/* how hot the page itself should be at this point of the scroll */
function pageHeat() {
  const how = $('#how').getBoundingClientRect();
  if (how.top > innerHeight * .5) return { heat: S.heat, tide: true };
  return { heat: Math.max(S.phase === 'hot' ? 1 : 0, seg(clamp(-how.top / (how.height - innerHeight)) * 4, 1.7, 2.25)), tide: false };
}

/* ---------- 6. controls ---------- */
const moves = $$('.moves li'), rail = $('#how');
moves.forEach((m, i) => $('button', m).onclick = () => scrollTo({ top: rail.offsetTop + (rail.offsetHeight - innerHeight) * (i + .62) / 4, behavior: calm ? 'auto' : 'smooth' }));

const time = $('#time'), scan = $('#scan'), stage = stageOf($('#inside'));
function showInside() {
  $('#t-drink').textContent = Math.round(at(IN.t, 0)) + '°C'; $('#t-heat').textContent = Math.round(at(IN.t, 1)) + '°C'; $('#t-out').textContent = Math.round(at(IN.t, 2)) + '°C';
  $('#time-out').textContent = clockText(IN.t); time.value = Math.round(IN.t); time.setAttribute('aria-valuetext', clockText(IN.t));
}
function setScan(k) { IN.scan = clamp(k); scan.style.left = IN.scan * 100 + '%'; scan.setAttribute('aria-valuenow', Math.round(IN.scan * 100)); }
time.oninput = () => { IN.t = +time.value; setRun(false); showInside(); };
const setRun = on => { IN.run = on; $('#run').textContent = on ? 'Pause' : IN.t >= 239 || IN.t === 150 ? 'Run it from cold' : 'Keep going'; };
$('#run').onclick = () => { if (!IN.run && (IN.t >= 239 || IN.t === 150)) IN.t = 0; setRun(!IN.run); };
stage.onpointerdown = e => { stage.held = true; stage.setPointerCapture(e.pointerId); stage.onpointermove(e); };
stage.onpointermove = e => { if (stage.held) { const b = stage.getBoundingClientRect(); setScan((e.clientX - b.left) / b.width); } };
stage.onpointerup = stage.onpointercancel = () => { stage.held = false; };
scan.onkeydown = e => { const d = { ArrowLeft: -.04, ArrowRight: .04, Home: -1, End: 1 }[e.key]; if (d) { e.preventDefault(); setScan(IN.scan + d); } };

const PARTS = [
  ['lid', 'Sip lid', 'Sip hole in front, steam slots at the back. Clicks on one way round.'],
  ['film', 'Peel film', 'Keeps the drink sealed until you open it. No aluminium in it.'],
  ['flap', 'Steam flap', 'Keeps the water in on the shelf, then lifts when the steam arrives.'],
  ['wall', 'Inner wall', 'Thin lined steel. Your drink sits right in it, and heat gets through fast.'],
  ['sleeve', 'Paper sleeve', 'Fluted board with an air gap behind it, to keep the heat off your hand.'],
  ['body', 'Jacket', 'Holds 55 mL of water around the drink, then fills with steam.'],
  ['strip', 'Pull strip', 'One film seals eight ports. Pull it and they all open.'],
  ['pouch', 'Quicklime pouch', '100 grams of quicklime in tea-bag paper. This is the heater.'],
  ['tub', 'Heater tub', 'Steel, so the hot lime stays off the plastic.'],
  ['base', 'Base cap', 'Closes the bottom and leaves a 5 mm air gap under the heater.']];
$$('.list').forEach((ul, i) => { ul.innerHTML = PARTS.slice(i * 5, i * 5 + 5).map(p => `<li><button type="button" data-part="${p[0]}" aria-pressed="false"><b>${p[1]}</b><span>${p[2]}</span></button></li>`).join(''); });
$('#parts').onclick = e => {
  const b = e.target.closest('[data-part]'); if (!b) return;
  PICK.name = PICK.name === b.dataset.part ? null : b.dataset.part;
  if (PICK.name && PICK.k < .02) PICK.last = PICK.name;
  $$('[data-part]').forEach(x => x.setAttribute('aria-pressed', x.dataset.part === PICK.name));
  $('#job').textContent = PICK.name ? PARTS.find(p => p[0] === PICK.name)[2] : 'Ten parts. Tap a name.';
};
if (SIGNUP) $$('.signup').forEach(a => { a.href = SIGNUP; a.hidden = false; });

/* fingers and cursors leave warm marks on the cold page */
let lastTouch = null;
addEventListener('pointermove', e => {
  if (calm) return;
  const d = lastTouch ? Math.hypot(e.clientX - lastTouch.x, e.clientY - lastTouch.y) : 0; lastTouch = { x: e.clientX, y: e.clientY };
  if (d > 1) field.warm(e.clientX / innerWidth, e.clientY / innerHeight, Math.min(.055, d * .0022), .055);
}, { passive: true });

/* ---------- 7. the frame loop ---------- */
const canvas = $('#cup'), hint = $('#hint'), hero = $('#hero'), fields = $$('.onfield');
function resize() {
  const w = root.clientWidth, h = innerHeight;
  canvas.style.height = h + 'px'; field.size(w, h); if (cup) cup.resize(w, h);
  if (w === word.vw && hero.offsetHeight === word.vh) return;    // only a phone's toolbar sliding away: leave the letters alone
  layWord(); cur.px = undefined;
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - now0) / 1000, .001, .05), t = now / 1000; now0 = now;
  runPull(now, dt);

  // which parts of the page are in view
  const heroIn = hero.getBoundingClientRect().bottom > 0, ph = pageHeat();
  const fieldIn = fields.some(s => { const r = s.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
  if (fieldIn) { field.step(dt, t, ph.heat, ph.tide ? { x: .5 } : null, ph.tide ? (S.phase === 'heating' ? 9 : S.phase === 'cooling' ? 6 : .9) : 2.2); field.paint(); }
  root.classList.toggle('is-hot', ph.heat > .56); root.classList.toggle('top-hot', ph.heat > .84);
  if (heroIn) {
    drawWord(S.heat, t);
    $('#temp').textContent = Math.round(S.phase === 'cooling' ? mix(20, at(READY, 0), S.heat) : at(S.clock, 0)) + '°C'; $('#temp').style.setProperty('--tw', mix(55, 92, S.heat) + '%');
    $('#timer').textContent = clockText(S.clock);
  }

  // controls that move by themselves
  if (IN.run) { IN.t = Math.min(240, IN.t + dt * 24); showInside(); if (IN.t >= 240) setRun(false); }
  if (PICK.name && PICK.last !== PICK.name) { PICK.k -= dt * 4.5; if (PICK.k <= 0) { PICK.k = 0; PICK.last = PICK.name; } } else PICK.k = clamp(PICK.k + (PICK.name ? dt * 2.4 : -dt * 3));
  const h = rail.getBoundingClientRect(), step = Math.min(3, Math.floor(clamp(-h.top / (h.height - innerHeight)) * 3.999 + .04));
  moves.forEach((m, i) => m.classList.toggle('on', i === step));

  if (!cup || !follow(t, dt)) return;
  cup.draw(cur);
  if (heroIn && S.phase === 'cold') {                            // keep the drag target and its hint on the 3D tab
    const [x, y] = cup.toScreen(0, -40, 14 - cur.tab), w = Math.max(56, 26 * mm), hh = Math.max(64, 38 * mm), top = -hero.getBoundingClientRect().top;
    grab.style.width = w + 'px'; grab.style.height = hh + 'px'; grab.style.transform = `translate(${x - w / 2}px, ${y - hh / 2 + top}px)`;
    hint.style.transform = word.wide ? `translate(${x}px, ${y + hh / 2 + top + 2}px) translateX(-50%)` : `translate(${cur.cx + 40 * mm + 6}px, ${y + top - 12}px)`;
  }
}
grab.addEventListener('pointerdown', () => { grab.used = true; });

setPhase('cold'); setScan(.5); showInside();
(document.fonts ? Promise.all([document.fonts.load('900 40px Anybody'), document.fonts.ready]) : Promise.resolve()).then(() => {
  resize(); addEventListener('resize', resize); requestAnimationFrame(t => { now0 = t; frame(t); });
  return window.THREE && window.makeCup ? makeCup(canvas) : Promise.reject(new Error('3D library missing'));
}).then(c => {
  cup = window.__cup = c; c.resize(root.clientWidth, innerHeight); requestAnimationFrame(() => root.classList.add('ready'));
}).catch(err => { console.warn('The 3D cup could not start, showing the page without it.', err); root.classList.add('flat'); });
})();
