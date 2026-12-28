// Pull: launch page. Three small things happen here: the steam plays, the cup slides open, and the parts can be singled out.
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

/* 1. Steam: play it only while it is on screen, and never for people who ask for less motion */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const watch = new IntersectionObserver(seen => seen.forEach(({ target, isIntersecting }) => {
  if (isIntersecting && !calm.matches) target.play().catch(() => {}); else target.pause();
}));
$$('.steam').forEach(v => { if (calm.matches) { v.autoplay = false; v.pause(); v.currentTime = 4; } watch.observe(v); });

/* 2. Slide to look inside. TAGS: name, side, where it points on the picture (0 to 1 across and down), height of the label */
const TAGS = [['Paper sleeve', 'l', 0.3143, 0.3799, 0.3], ['Pull strip', 'l', 0.355, 0.6663, 0.62], ['Pull tab', 'l', 0.3322, 0.785, 0.8], ['Sip lid', 'r', 0.5847, 0.1415, 0.115], ['Coffee', 'r', 0.622, 0.34, 0.33], ['Steel wall', 'r', 0.6492, 0.2922, 0.26], ['Water', 'r', 0.6276, 0.476, 0.476], ['Eight ports', 'r', 0.5189, 0.5962, 0.6], ['Quicklime', 'r', 0.525, 0.7223, 0.73], ['Air gap', 'r', 0.583, 0.8039, 0.84]];
const look = $('.look');
$('.tags').innerHTML = TAGS.map(([name, side, , , y]) => `<span class="${side}" style="left:${side === 'l' ? 25 : 77}%;top:${y * 100}%">${name}</span>`).join('');
$('.cut svg').innerHTML = TAGS.map(([, side, x, y, ty]) => `<line x1="${(side === 'l' ? .26 : .76) * 1500}" y1="${ty * 1700}" x2="${x * 1500}" y2="${y * 1700}"/><circle cx="${x * 1500}" cy="${y * 1700}" r="8"/>`).join('');
$('.look input').oninput = e => look.style.setProperty('--x', e.target.value + '%');

/* 3. The breakdown. PLACE: left, top and width of each part's picture in percent, on wide screens and then on phones */
const PARTS = [
  ['lid', 'Sip lid', 'Sip hole at the front, steam slots at the back.'],
  ['film', 'Peel film', 'Keeps the coffee sealed until you open it.'],
  ['flap', 'Steam flap', 'Holds the water in, then lifts when the steam arrives.'],
  ['wall', 'Inner wall', 'Thin lined steel. The coffee sits right in it.'],
  ['sleeve', 'Paper sleeve', 'Ribbed board that keeps the heat off your hand.'],
  ['body', 'Jacket', 'Holds 55 mL of water around the coffee, then fills with steam.'],
  ['strip', 'Pull strip', 'One film seals eight ports. Pull it and they all open.'],
  ['pouch', 'Quicklime pouch', '100 g of quicklime in tea-bag paper. This is the heater.'],
  ['tub', 'Heater tub', 'Steel, so the hot lime stays off the plastic.'],
  ['base', 'Base cap', 'Closes the bottom and leaves a 5 mm air gap under the heater.']];
const PLACE = {lid: [570, 252, [6.5, 12.69, 19.0], [7.77, 3.31, 39.92]], film: [486, 168, [7.9, 29.25, 16.2], [10.71, 12.69, 34.03]], flap: [353, 62, [10.12, 41.26, 11.77], [15.37, 19.49, 24.72]], wall: [542, 735, [6.97, 47.54, 18.07], [8.75, 23.05, 37.96]], sleeve: [562, 1099, [29.43, 20.27, 18.73], [52.59, 7.6, 39.36]], body: [564, 1130, [52.2, 19.43, 18.8], [7.98, 55.84, 39.5]], strip: [275, 462, [79.42, 8.44, 9.17], [62.64, 49.62, 19.26]], pouch: [392, 290, [77.47, 36.36, 13.07], [58.54, 65.43, 27.45]], tub: [426, 443, [76.9, 54.98, 14.2], [57.35, 75.97, 29.83]], base: [433, 179, [76.78, 81.87, 14.43], [57.11, 91.2, 30.32]]};
const stage = $('.stage');
stage.innerHTML = PARTS.map(([id, name]) => { const [w, h, a, b] = PLACE[id], css = (p, k) => `--${k}l:${p[0]}%;--${k}t:${p[1]}%;--${k}w:${p[2]}%`; return `<img src="img/part-${id}.webp" width="${w}" height="${h}" loading="lazy" alt="" data-part="${id}" style="${css(a, '')};${css(b, 'm')}">`; }).join('') + '<p class="name" hidden><b></b> <span></span></p>';
$('.list').innerHTML = PARTS.map(([id, name, job]) => `<li><button type="button" data-part="${id}" aria-pressed="false"><b>${name}</b><span>${job}</span></button></li>`).join('');
let picked = null;
$('#parts').onclick = e => {
  const hit = e.target.closest('[data-part]');
  if (!hit && !stage.contains(e.target)) return;
  picked = hit && hit.dataset.part !== picked ? hit.dataset.part : null;
  stage.classList.toggle('one', !!picked);
  $$('.stage img').forEach(i => i.classList.toggle('on', i.dataset.part === picked));
  $$('.list button').forEach(b => b.setAttribute('aria-pressed', b.dataset.part === picked));
  // its name goes right beside the part: underneath, or above if there is no room
  const tag = $('.name'); tag.hidden = !picked;
  if (!picked) return;
  const img = $('.stage .on'), [, name, job] = PARTS.find(p => p[0] === picked);
  tag.firstChild.textContent = name; tag.lastChild.textContent = job;
  const below = img.offsetTop + img.offsetHeight + 10, half = tag.offsetWidth / 2 + 8;
  tag.style.left = Math.min(stage.clientWidth - half, Math.max(half, img.offsetLeft + img.offsetWidth / 2)) + 'px';
  tag.style.top = (below + tag.offsetHeight + 8 < stage.clientHeight ? below : Math.max(8, img.offsetTop - tag.offsetHeight - 10)) + 'px';
  const box = img.getBoundingClientRect();
  if (box.bottom < 40 || box.top > innerHeight - 40) img.scrollIntoView({ block: 'center' });
};
