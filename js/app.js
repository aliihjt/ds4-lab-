import {
  BUTTONS, BUTTON_IDS, REMAPPABLE, byId, applyDeadzone, driftVerdict, circularityError,
  newProfile, cleanProfile, remapPressed, encodeProfile, decodeProfile, iosSteps, PRESETS,
} from './ds4.js';
import { padSvg, updatePad } from './pad-svg.js';
import { Ds4Hid, hidSupported } from './hid.js';
import { initDesigner } from './designer.js';
import { NativeDs4, nativeAvailable, nativeShareFile, nativeShareText } from './native.js';

// Public address, used for share links (also from inside the iPhone app).
const SITE_URL = 'https://aliihjt.github.io/ds4-lab-/';

const $ = (id) => document.getElementById(id);

// ---------- small helpers ----------
export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('ds4lab.' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('ds4lab.' + key, JSON.stringify(value));
    } catch {
      /* private mode: keep working without saving */
    }
  },
};

let toastTimer;
export function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Give a file to the user: iPhone app share sheet, Web Share, or a normal download.
async function shareFile(name, blob) {
  if (nativeAvailable()) return nativeShareFile(name, blob);
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  download(name, blob);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ---------- tabs ----------
const views = ['test', 'profiles', 'light', 'design'];
function showView(name) {
  if (!views.includes(name)) name = 'test';
  for (const v of views) $('view-' + v).hidden = v !== name;
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  $('page-title').textContent = $('view-' + name).dataset.title;
  store.set('tab', name);
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => showView(b.dataset.view));

// ---------- input: Gamepad API + WebHID ----------
const EMPTY = {
  pressed: Object.fromEntries(BUTTON_IDS.map((id) => [id, false])),
  values: Object.fromEntries(BUTTON_IDS.map((id) => [id, 0])),
  triggers: { l2: 0, r2: 0 },
  sticks: { lx: 0, ly: 0, rx: 0, ry: 0 },
  touches: [],
};
let input = EMPTY;
let source = null; // 'gamepad' | 'hid' | null
let gamepadName = '';
let gamepadIndex = null;

const hid = nativeAvailable() ? new NativeDs4() : new Ds4Hid();
let hidState = null;
let hidStamp = 0;

function nameOf(gp) {
  const id = gp.id || '';
  if (/054c|dualshock|wireless controller/i.test(id)) return 'DUALSHOCK 4';
  return id.split('(')[0].trim().slice(0, 32) || 'Controller';
}

function readGamepad() {
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  const gp = pads.find((p) => p && p.connected);
  if (!gp) {
    gamepadIndex = null;
    return null;
  }
  gamepadIndex = gp.index;
  gamepadName = nameOf(gp);
  const pressed = {};
  const values = {};
  BUTTON_IDS.forEach((id, i) => {
    const b = gp.buttons[i];
    pressed[id] = !!b && (b.pressed || b.value > 0.5);
    values[id] = b ? b.value : 0;
  });
  const a = gp.axes;
  return {
    gp,
    pressed,
    values,
    triggers: { l2: values.l2, r2: values.r2 },
    sticks: { lx: a[0] || 0, ly: a[1] || 0, rx: a[2] || 0, ry: a[3] || 0 },
    touches: [],
    standard: gp.mapping === 'standard',
  };
}

hid.onInput = (st) => {
  const values = {};
  for (const id of BUTTON_IDS) values[id] = st.pressed[id] ? 1 : 0;
  values.l2 = st.triggers.l2;
  values.r2 = st.triggers.r2;
  hidState = { ...st, values, touches: st.touches || [] };
  hidStamp = performance.now();
  updateExtras(st);
};

function setConn() {
  const el = $('conn');
  const on = !!source;
  el.classList.toggle('on', on);
  $('conn-text').textContent = on ? (source === 'hid' ? hid.label : gamepadName) : 'No controller';
  $('conn').title = on ? 'Connected' : '';
  $('test-hint').hidden = on;
}

let lastGp = null;
function poll() {
  const g = readGamepad();
  lastGp = g?.gp || null;
  const hidFresh = hidState && performance.now() - hidStamp < 300;
  const prev = source;
  if (hidFresh) {
    input = hidState;
    source = 'hid';
  } else if (g) {
    input = g;
    source = 'gamepad';
  } else {
    input = EMPTY;
    source = null;
  }
  if (prev !== source) {
    setConn();
    updateRumbleCard();
  }
  renderTester();
  if ($('profile-dialog').open) renderLive();
  requestAnimationFrame(poll);
}

window.addEventListener('gamepadconnected', () => toast('Controller connected'));
window.addEventListener('gamepaddisconnected', () => toast('Controller disconnected'));

// ---------- tester ----------
$('test-pad').innerHTML = padSvg({ id: 'tp', interactive: true });
const testSvg = $('test-pad').firstElementChild;

const chipsEl = $('button-chips');
chipsEl.innerHTML = BUTTONS.map((b) => `<span class="chip" data-chip="${b.id}">${esc(b.sym)}</span>`).join('');
const chipEls = Object.fromEntries([...chipsEl.children].map((c) => [c.dataset.chip, c]));

let deadzone = store.get('deadzone', 5);
$('deadzone').value = deadzone;
$('deadzone-val').textContent = deadzone + '%';
$('deadzone').addEventListener('input', (e) => {
  deadzone = Number(e.target.value);
  $('deadzone-val').textContent = deadzone + '%';
  store.set('deadzone', deadzone);
});

const stickCanvases = { left: $('stick-left'), right: $('stick-right') };
const trails = { left: [], right: [] };

// Stick tests
let test = null; // { kind: 'drift'|'circle', until, data }
const BUCKETS = 72;

function drawStick(side, x, y) {
  const c = stickCanvases[side];
  const ctx = c.getContext('2d');
  const W = c.width;
  const R = W / 2 - 14;
  const cx = W / 2;
  const css = getComputedStyle(document.documentElement);
  const sep = css.getPropertyValue('--sep').trim() || '#ccc';
  const accent = css.getPropertyValue('--accent').trim() || '#007aff';
  const muted = css.getPropertyValue('--muted').trim() || '#888';
  ctx.clearRect(0, 0, W, W);
  ctx.lineWidth = 2;
  ctx.strokeStyle = sep;
  ctx.beginPath();
  ctx.arc(cx, cx, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - R, cx);
  ctx.lineTo(cx + R, cx);
  ctx.moveTo(cx, cx - R);
  ctx.lineTo(cx, cx + R);
  ctx.lineWidth = 1;
  ctx.stroke();
  // dead zone
  ctx.fillStyle = 'rgba(255,149,0,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cx, (R * deadzone) / 100, 0, Math.PI * 2);
  ctx.fill();
  // circle test outline
  if (test?.kind === 'circle' || test?.circleDone) {
    const b = (test.data || test.circleDone)[side];
    ctx.strokeStyle = muted;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let first = true;
    b.forEach((r, i) => {
      if (!r) return;
      const a = (i / BUCKETS) * Math.PI * 2;
      const px = cx + Math.cos(a) * r * R;
      const py = cx + Math.sin(a) * r * R;
      if (first) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      first = false;
    });
    ctx.stroke();
  }
  // trail
  const t = trails[side];
  t.push([x, y]);
  if (t.length > 40) t.shift();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.beginPath();
  t.forEach(([tx, ty], i) => (i ? ctx.lineTo(cx + tx * R, cx + ty * R) : ctx.moveTo(cx + tx * R, cx + ty * R)));
  ctx.stroke();
  ctx.globalAlpha = 1;
  // raw position (hollow) and after dead zone (filled)
  const [dx, dy] = applyDeadzone(x, y, deadzone / 100);
  ctx.strokeStyle = muted;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx + x * R, cx + y * R, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(cx + dx * R, cx + dy * R, 7, 0, Math.PI * 2);
  ctx.fill();
}

function renderTester() {
  const s = input.sticks;
  updatePad(testSvg, input);
  for (const id of BUTTON_IDS) {
    const on = input.pressed[id];
    const chip = chipEls[id];
    if (chip.classList.contains('on') !== on) chip.classList.toggle('on', on);
    if (id === 'l2' || id === 'r2') chip.textContent = `${byId[id].sym} ${Math.round((input.values[id] || 0) * 100)}%`;
  }
  $('l2-val').textContent = Math.round(input.triggers.l2 * 100) + '%';
  $('r2-val').textContent = Math.round(input.triggers.r2 * 100) + '%';
  $('left-val').textContent = `${s.lx.toFixed(2)}, ${s.ly.toFixed(2)}`;
  $('right-val').textContent = `${s.rx.toFixed(2)}, ${s.ry.toFixed(2)}`;
  if (!$('view-test').hidden) {
    drawStick('left', s.lx, s.ly);
    drawStick('right', s.rx, s.ry);
  }
  runTest(s);
}

function runTest(s) {
  if (!test || !test.until) return;
  const now = performance.now();
  const sides = { left: [s.lx, s.ly], right: [s.rx, s.ry] };
  if (test.kind === 'drift') {
    for (const side of ['left', 'right']) {
      const m = Math.hypot(...sides[side]);
      test.data[side] = Math.max(test.data[side], m);
    }
    $('stick-result').textContent = `Hands off both sticks… ${Math.ceil((test.until - now) / 1000)}`;
  } else {
    for (const side of ['left', 'right']) {
      const [x, y] = sides[side];
      const m = Math.hypot(x, y);
      if (m < 0.3) continue;
      let a = Math.atan2(y, x);
      if (a < 0) a += Math.PI * 2;
      const i = Math.floor((a / (Math.PI * 2)) * BUCKETS) % BUCKETS;
      test.data[side][i] = Math.max(test.data[side][i], m);
    }
    $('stick-result').textContent = `Turn both sticks slowly round the edge… ${Math.ceil((test.until - now) / 1000)}`;
  }
  if (now < test.until) return;
  const el = $('stick-result');
  if (test.kind === 'drift') {
    const L = driftVerdict(test.data.left);
    const R = driftVerdict(test.data.right);
    const worst = [L, R].sort((a, b) => ['good', 'minor', 'bad'].indexOf(b.level) - ['good', 'minor', 'bad'].indexOf(a.level))[0];
    el.className = 'result ' + worst.level;
    el.textContent = `Left: ${L.text} (${L.pct}%). Right: ${R.text} (${R.pct}%).`;
    const dz = Math.max(L.deadzone, R.deadzone);
    if (worst.level !== 'good' && dz > deadzone) {
      deadzone = dz;
      $('deadzone').value = dz;
      $('deadzone-val').textContent = dz + '%';
      store.set('deadzone', dz);
      el.textContent += ` Dead zone set to ${dz}%.`;
    }
    test = null;
  } else {
    const eL = circularityError(test.data.left);
    const eR = circularityError(test.data.right);
    const fmt = (e) => (e == null ? 'not enough circles' : `${e}% error`);
    const bad = [eL, eR].some((e) => e != null && e > 12);
    el.className = 'result ' + (eL == null || eR == null ? 'minor' : bad ? 'minor' : 'good');
    el.textContent = `Left: ${fmt(eL)}. Right: ${fmt(eR)}. Under 10% is normal.`;
    test = { circleDone: test.data };
  }
}

$('drift-btn').addEventListener('click', () => {
  if (!source) return toast('Press a controller button first');
  $('stick-result').className = 'result';
  test = { kind: 'drift', until: performance.now() + 3000, data: { left: 0, right: 0 } };
});
$('circle-btn').addEventListener('click', () => {
  if (!source) return toast('Press a controller button first');
  $('stick-result').className = 'result';
  test = { kind: 'circle', until: performance.now() + 6000, data: { left: new Array(BUCKETS).fill(0), right: new Array(BUCKETS).fill(0) } };
});

// Vibration through the Gamepad API (Chrome/Edge, Android Chrome; not iPhone Safari).
function updateRumbleCard() {
  const note = $('rumble-note');
  const btns = $('rumble-buttons');
  if (source === 'hid') {
    note.textContent = hid.native ? 'Tap to test both motors. More on the Light tab.' : 'Connected through the Light tab — use Rumble there for full control.';
    btns.hidden = false;
  } else if (source === 'gamepad') {
    const ok = !!lastGp?.vibrationActuator;
    note.textContent = ok
      ? 'Tap to test both motors.'
      : 'This browser can’t vibrate the controller (iPhone Safari doesn’t allow it). Use the Light tab on a computer with Chrome or Edge.';
    btns.hidden = !ok;
  } else {
    note.textContent = 'Connect the controller to see if this browser can vibrate it.';
    btns.hidden = true;
  }
}
const RUMBLES = {
  soft: [[0, 0.5, 300]],
  strong: [[1, 1, 400]],
  pulse: [[1, 0.4, 120], [0, 0, 100], [1, 0.4, 120], [0, 0, 100], [1, 0.4, 120]],
};
async function playRumble(seq) {
  for (const [strong, weak, ms] of seq) {
    if (source === 'hid') {
      hid.set({ strong: strong * 255, weak: weak * 255 });
    } else {
      const gp = navigator.getGamepads()[gamepadIndex];
      if (strong || weak) gp?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, ms));
  }
  if (source === 'hid') hid.set({ strong: 0, weak: 0 });
}
for (const b of document.querySelectorAll('[data-rumble]')) b.addEventListener('click', () => playRumble(RUMBLES[b.dataset.rumble]));

// ---------- profiles ----------
let profiles = (store.get('profiles', []) || []).map((p) => ({ ...cleanProfile(p), id: p.id || crypto.randomUUID?.() || String(Math.random()) }));
let editing = null; // { profile, isNew }

function saveProfiles() {
  store.set('profiles', profiles);
}

function profileSummary(p) {
  const n = Object.keys(p.map).length;
  const parts = [];
  if (n) parts.push(`${n} button${n > 1 ? 's' : ''} changed`);
  if (p.swapSticks) parts.push('sticks swapped');
  return `${p.app || 'All games'} · ${parts.join(', ') || 'no changes'}`;
}

function renderProfiles() {
  $('profile-list').innerHTML = profiles
    .map(
      (p) => `<button class="item" data-profile="${esc(p.id)}">
        <span class="ic">${esc((p.name.trim()[0] || 'P').toUpperCase())}</span>
        <span class="tx"><b>${esc(p.name)}</b><small>${esc(profileSummary(p))}</small></span>
        <span class="chev">›</span></button>`,
    )
    .join('');
}
$('profile-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-profile]');
  if (!b) return;
  const p = profiles.find((x) => x.id === b.dataset.profile);
  if (p) openEditor(structuredClone(p), false);
});

$('preset-list').innerHTML = PRESETS.map(
  (p, i) => `<button class="item" data-preset="${i}">
    <span class="ic" style="background:var(--green)">+</span>
    <span class="tx"><b>${esc(p.name)}</b><small>${esc(profileSummary({ ...newProfile(), ...p }))}</small></span>
    <span class="chev">›</span></button>`,
).join('');
$('preset-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-preset]');
  if (!b) return;
  const pr = PRESETS[Number(b.dataset.preset)];
  openEditor({ ...newProfile(pr.name), map: { ...pr.map }, swapSticks: pr.swapSticks }, true);
});
$('new-profile').addEventListener('click', () => openEditor(newProfile(`Profile ${profiles.length + 1}`), true));

const optionLabel = (id) => `${byId[id].name}${byId[id].sym.length === 1 ? ' ' + byId[id].sym : ''}`;

function openEditor(p, isNew) {
  if (!p.id) p.id = crypto.randomUUID?.() || String(Math.random());
  editing = { profile: p, isNew };
  $('pd-title').textContent = isNew ? 'New profile' : 'Edit profile';
  $('pd-name').value = p.name;
  $('pd-app').value = p.app;
  $('pd-swap').checked = p.swapSticks;
  $('pd-delete').hidden = isNew;
  $('pd-map').innerHTML = REMAPPABLE.map(
    (id) => `<label class="row" data-row="${id}"><span>${esc(optionLabel(id))}</span>
      <select data-from="${id}" aria-label="${esc(byId[id].name)} acts as">
        ${REMAPPABLE.map((to) => `<option value="${to}">${esc(optionLabel(to))}</option>`).join('')}
      </select></label>`,
  ).join('');
  for (const sel of $('pd-map').querySelectorAll('select')) sel.value = p.map[sel.dataset.from] || sel.dataset.from;
  syncEditor();
  $('profile-dialog').showModal();
}

function syncEditor() {
  const p = editing.profile;
  p.name = $('pd-name').value.trim() || 'My profile';
  p.app = $('pd-app').value.trim();
  p.swapSticks = $('pd-swap').checked;
  p.map = {};
  for (const sel of $('pd-map').querySelectorAll('select')) {
    const changed = sel.value !== sel.dataset.from;
    if (changed) p.map[sel.dataset.from] = sel.value;
    sel.closest('.row').classList.toggle('changed', changed);
  }
  $('pd-steps').innerHTML = iosSteps(p).map((s) => `<li>${esc(s)}</li>`).join('');
}
$('pd-map').addEventListener('change', syncEditor);
for (const id of ['pd-name', 'pd-app', 'pd-swap']) $(id).addEventListener('input', syncEditor);

let liveText = '';
function renderLive() {
  if (!editing) return;
  const p = editing.profile;
  const out = remapPressed(input.pressed, p);
  const pressedIds = REMAPPABLE.filter((id) => input.pressed[id]);
  let text;
  if (!source) text = 'Connect the controller and press buttons.';
  else if (!pressedIds.length) text = p.swapSticks ? 'Press buttons. (Sticks: left ↔ right swapped.)' : 'Press buttons on the controller.';
  else {
    text = pressedIds.map((id) => `${byId[id].sym} → ${byId[p.map[id] || id].sym}`).join('   ');
    const got = REMAPPABLE.filter((id) => out[id]).map((id) => byId[id].sym);
    text = `You press ${text}   ·   game gets ${got.join(' + ')}`;
  }
  if (text !== liveText) $('pd-live').textContent = liveText = text;
}

$('profile-dialog').addEventListener('close', () => {
  if ($('profile-dialog').returnValue === 'save' && editing) {
    syncEditor();
    const p = editing.profile;
    const i = profiles.findIndex((x) => x.id === p.id);
    if (i >= 0) profiles[i] = p;
    else profiles.push(p);
    saveProfiles();
    renderProfiles();
    toast('Profile saved');
  }
  editing = null;
  liveText = '';
});
$('pd-delete').addEventListener('click', () => {
  if (!editing || !confirm(`Delete “${editing.profile.name}”?`)) return;
  profiles = profiles.filter((x) => x.id !== editing.profile.id);
  saveProfiles();
  renderProfiles();
  $('profile-dialog').close('cancel');
  toast('Profile deleted');
});
$('pd-share').addEventListener('click', async () => {
  syncEditor();
  const base = location.protocol === 'https:' ? location.origin + location.pathname : SITE_URL;
  const url = `${base}#p=${encodeProfile(editing.profile)}`;
  if (nativeAvailable()) return nativeShareText(url);
  if (navigator.share) {
    try {
      await navigator.share({ title: `DS4 Lab profile: ${editing.profile.name}`, url });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  toast((await copyText(url)) ? 'Link copied' : 'Could not copy the link');
});
$('pd-export').addEventListener('click', () => {
  syncEditor();
  const { id, ...data } = editing.profile;
  const name = (data.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'profile') + '.ds4profile.json';
  shareFile(name, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
});
$('import-profile').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const p = cleanProfile(JSON.parse(await f.text()));
    p.id = crypto.randomUUID?.() || String(Math.random());
    profiles.push(p);
    saveProfiles();
    renderProfiles();
    toast(`Imported “${p.name}”`);
  } catch {
    toast('That file is not a profile');
  }
});

function importFromLink() {
  const m = location.hash.match(/^#p=([\w-]+)/);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  const p = decodeProfile(m[1]);
  if (!p) return toast('The profile link is broken');
  showView('profiles');
  openEditor(p, true);
  toast('Shared profile — tap Save to keep it');
}

// ---------- Light & rumble (WebHID) ----------
const LIGHTS = ['#0a84ff', '#ff3b30', '#34c759', '#ff9f0a', '#bf5af2', '#ff2d55', '#64d2ff', '#ffd60a', '#ffffff', '#000000'];
let light = store.get('light', { color: '#0a84ff', bright: 100, flash: false });

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function applyLight() {
  const [r, g, b] = hexToRgb(light.color).map((v) => (v * light.bright) / 100);
  hid.set({ r, g, b, flashOn: light.flash ? 50 : 0, flashOff: light.flash ? 50 : 0 });
  $('light-color').value = light.color;
  $('light-bright').value = light.bright;
  $('light-bright-val').textContent = light.bright + '%';
  $('light-flash').checked = light.flash;
  for (const s of $('light-swatches').children) s.setAttribute('aria-pressed', String(s.dataset.c === light.color));
  store.set('light', light);
  if (hid.connected) testSvg.style.setProperty('--light', light.color);
}
export function setLightColor(hex) {
  light.color = hex;
  applyLight();
}
$('light-swatches').innerHTML = LIGHTS.map((c) => `<button class="swatch" data-c="${c}" style="background:${c}" aria-label="Light colour ${c}" aria-pressed="false"></button>`).join('');
$('light-swatches').addEventListener('click', (e) => {
  const s = e.target.closest('[data-c]');
  if (s) setLightColor(s.dataset.c);
});
$('light-color').addEventListener('input', (e) => setLightColor(e.target.value));
$('light-bright').addEventListener('input', (e) => {
  light.bright = Number(e.target.value);
  applyLight();
});
$('light-flash').addEventListener('change', (e) => {
  light.flash = e.target.checked;
  applyLight();
});

for (const id of ['strong', 'weak']) {
  $('rumble-' + id).addEventListener('input', (e) => {
    $(`rumble-${id}-val`).textContent = e.target.value;
    hid.set({ [id]: Number(e.target.value) });
  });
}
const PATTERNS = {
  tap: [[1, 0.6, 90]],
  heartbeat: [[0.9, 0.2, 110], [0, 0, 120], [0.6, 0.1, 110], [0, 0, 600], [0.9, 0.2, 110], [0, 0, 120], [0.6, 0.1, 110]],
  engine: Array.from({ length: 16 }, (_, i) => [0.25 + 0.04 * i, 0.5, 120]),
};
for (const b of document.querySelectorAll('[data-pattern]')) b.addEventListener('click', () => playRumble(PATTERNS[b.dataset.pattern]));
$('rumble-stop').addEventListener('click', () => {
  hid.set({ strong: 0, weak: 0 });
  $('rumble-strong').value = $('rumble-weak').value = 0;
  $('rumble-strong-val').textContent = $('rumble-weak-val').textContent = '0';
});

function setHidUi() {
  const on = hid.connected;
  $('hid-status').textContent = on ? hid.label : 'Not connected';
  if (hid.native) {
    $('hid-sub').textContent = on ? 'Connected to iPhone' : 'Connect it in iPhone Settings › Bluetooth';
    $('hid-connect').hidden = true;
  } else {
    $('hid-sub').textContent = on ? (hid.bluetooth ? 'Bluetooth' : 'USB cable') : 'USB cable or Bluetooth';
    $('hid-connect').textContent = on ? 'Disconnect' : 'Connect';
  }
  $('design-to-light').hidden = !on;
  for (const el of $('hid-ui').querySelectorAll('.card:not(:first-child) input, .card:not(:first-child) button')) el.disabled = !on;
  if (!on) {
    testSvg.style.removeProperty('--light');
    $('bat-val').textContent = '—';
    hidState = null;
  }
}
hid.onChange = () => {
  setHidUi();
  if (hid.connected) applyLight();
  setConn();
  updateRumbleCard();
};

if (!hidSupported() && !hid.native) {
  $('hid-missing').hidden = false;
  $('hid-ui').hidden = true;
} else {
  $('hid-connect').addEventListener('click', async () => {
    try {
      if (hid.connected) await hid.disconnect();
      else await hid.request();
    } catch (e) {
      toast(e?.message?.includes('No device') ? 'No controller chosen' : 'Could not connect — see the Fedora step below');
      $('hid-missing').hidden = false;
      $('hid-missing').querySelector('strong').textContent = 'Can’t open the controller?';
    }
  });
  hid.reconnect();
}
setHidUi();

let lastExtras = 0;
function updateExtras(st) {
  const now = performance.now();
  if (now - lastExtras < 33 || $('view-light').hidden) return;
  lastExtras = now;
  if (st.battery) {
    const b = st.battery;
    $('bat-val').textContent = b.cable ? (b.charging ? `Charging · ${b.percent}%` : 'Full · on cable') : `${b.percent}%`;
  } else {
    $('bat-val').textContent = 'Waiting for full data…';
  }
  const area = $('touch-area');
  area.querySelector('.muted').hidden = !!st.touches?.length;
  for (const d of area.querySelectorAll('.tp')) d.remove();
  for (const t of st.touches || []) {
    const d = document.createElement('i');
    d.className = 'tp';
    d.style.left = (t.x / 1920) * 100 + '%';
    d.style.top = (t.y / 942) * 100 + '%';
    area.appendChild(d);
  }
  if (st.accel) {
    const { x, y, z } = st.accel;
    const roll = Math.atan2(x, Math.hypot(y, z));
    const pitch = Math.atan2(z, Math.hypot(x, y));
    const k = 50 / (Math.PI / 2);
    $('bubble').style.transform = `translate(${-roll * k}px, ${pitch * k}px)`;
  }
  if (st.gyro) {
    $('gyro-x').value = Math.max(-1, Math.min(1, st.gyro.x / 8000));
    $('gyro-y').value = Math.max(-1, Math.min(1, st.gyro.y / 8000));
    $('gyro-z').value = Math.max(-1, Math.min(1, st.gyro.z / 8000));
  }
}

for (const b of document.querySelectorAll('[data-copy]')) {
  b.addEventListener('click', async () => toast((await copyText($(b.dataset.copy).textContent)) ? 'Copied' : 'Select the text and copy it'));
}

// ---------- designer ----------
initDesigner({ store, toast, shareFile, sendLight: (hex) => { setLightColor(hex); toast('Light colour sent'); } });

// ---------- start ----------
renderProfiles();
showView(store.get('tab', 'test'));
setConn();
updateRumbleCard();
importFromLink();
window.addEventListener('hashchange', importFromLink);
requestAnimationFrame(poll);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
