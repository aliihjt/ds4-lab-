// Colour designer for the controller drawing.
import { padSvg } from './pad-svg.js';

const PARTS = [
  { id: 'shell', name: 'Shell', v: '--shell' },
  { id: 'touchpad', name: 'Touchpad', v: '--pad' },
  { id: 'light', name: 'Light bar', v: '--light' },
  { id: 'stick', name: 'Sticks', v: '--stick' },
  { id: 'face', name: 'Buttons', v: '--face' },
  { id: 'dpad', name: 'D-pad', v: '--dpad' },
  { id: 'shoulder', name: 'L/R', v: '--shoulder' },
  { id: 'ps', name: 'PS & small', v: '--psbtn' },
];

const SWATCHES = [
  '#111318', '#1d2230', '#3a3f4b', '#8e8e93', '#d9dce3', '#f5f5f7',
  '#c8102e', '#ff6b35', '#e8b04b', '#2f7d4f', '#2aa7a1', '#1f4fbf',
  '#1a2a4f', '#6b4bd8', '#f2a7c3', '#7a4a2b',
];
const LIGHT_SWATCHES = ['#0a84ff', '#ff3b30', '#34c759', '#ff9f0a', '#bf5af2', '#ff2d55', '#64d2ff', '#ffd60a', '#ffffff'];

const base = (shell, parts, light, sym = 'classic') => ({
  shell, touchpad: parts, light, stick: parts, face: parts, dpad: parts, shoulder: parts, ps: parts, sym,
});
const THEMES = [
  { name: 'Jet Black', d: base('#1d2230', '#2b3142', '#0a84ff') },
  { name: 'Glacier White', d: { ...base('#eef0f4', '#e1e4ea', '#64d2ff'), stick: '#2b3142', face: '#2b3142', dpad: '#2b3142' } },
  { name: 'Midnight Blue', d: base('#1a2a4f', '#22355f', '#64d2ff') },
  { name: 'Magma Red', d: { ...base('#9e1426', '#2b1418', '#ff3b30'), touchpad: '#b81a2f' } },
  { name: 'Gold', d: { ...base('#c9a24b', '#1d2230', '#ffd60a'), touchpad: '#d8b25d' } },
  { name: 'Electric', d: { ...base('#5b3fd0', '#1d1640', '#bf5af2'), touchpad: '#6b4bd8' } },
  { name: 'Camo', d: { ...base('#4b5a3a', '#2f3a25', '#34c759'), touchpad: '#5e6e48' } },
  { name: 'Steel', d: { ...base('#6e7380', '#3a3f4b', '#ffffff'), touchpad: '#808593' } },
];

const SYMBOLS = {
  classic: { cross: '#7ea6ff', circle: '#ff6b6b', square: '#f28fd3', triangle: '#43d9a3' },
  white: { cross: '#ffffff', circle: '#ffffff', square: '#ffffff', triangle: '#ffffff' },
};

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

// Write design colours as CSS variables, so both the designer and the tester use them.
function applyVars(el, d) {
  for (const p of PARTS) el.style.setProperty(p.v, d[p.id]);
  const text = luminance(d.shoulder) > 0.45 ? '#1c1c1e' : '#e6e9f0';
  el.style.setProperty('--pad-text', text);
  const faceText = luminance(d.face) > 0.45 ? '#1c1c1e' : '#e6e9f0';
  const sym = d.sym === 'mono'
    ? { cross: faceText, circle: faceText, square: faceText, triangle: faceText }
    : SYMBOLS[d.sym] || SYMBOLS.classic;
  for (const [k, v] of Object.entries(sym)) el.style.setProperty(`--sym-${k}`, v);
}

export function initDesigner({ store, toast, download, sendLight }) {
  const $ = (id) => document.getElementById(id);
  let design = { ...THEMES[0].d, ...(store.get('design', null) || {}) };
  let part = 'shell';
  let designs = store.get('designs', []) || [];

  $('design-pad').innerHTML = padSvg({ id: 'dp' });
  const svg = $('design-pad').firstElementChild;

  $('part-tabs').innerHTML = PARTS.map(
    (p) => `<button role="tab" data-part-tab="${p.id}" aria-selected="false">${p.name}</button>`,
  ).join('');

  const render = () => {
    applyVars(document.documentElement, design);
    for (const b of $('part-tabs').children) b.setAttribute('aria-selected', String(b.dataset.partTab === part));
    for (const el of svg.querySelectorAll('[data-part]')) el.classList.toggle('sel', el.dataset.part === part);
    const list = part === 'light' ? LIGHT_SWATCHES : SWATCHES;
    $('design-swatches').innerHTML = list
      .map((c) => `<button class="swatch" data-c="${c}" style="background:${c}" aria-label="${c}" aria-pressed="${c === design[part]}"></button>`)
      .join('');
    $('design-color').value = design[part];
    $('sym-style').value = design.sym;
    $('sym-row').hidden = part !== 'face';
    store.set('design', design);
  };

  const setColor = (c) => {
    design[part] = c;
    render();
  };

  $('part-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-part-tab]');
    if (b) {
      part = b.dataset.partTab;
      render();
    }
  });
  svg.addEventListener('click', (e) => {
    const el = e.target.closest('[data-part]');
    if (!el) return;
    part = el.dataset.part;
    render();
    $('part-tabs').querySelector(`[data-part-tab="${part}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  $('design-swatches').addEventListener('click', (e) => {
    const s = e.target.closest('[data-c]');
    if (s) setColor(s.dataset.c);
  });
  $('design-color').addEventListener('input', (e) => setColor(e.target.value));
  $('sym-style').addEventListener('change', (e) => {
    design.sym = e.target.value;
    render();
  });

  $('themes').innerHTML = THEMES.map(
    (t, i) => `<button class="theme" data-theme-i="${i}">
      <span class="mini" style="background:${t.d.shell};--l:${t.d.light}"></span>${t.name}</button>`,
  ).join('');
  $('themes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-i]');
    if (!b) return;
    const t = THEMES[Number(b.dataset.themeI)];
    design = { ...t.d };
    if (!$('design-name').value) $('design-name').placeholder = t.name;
    render();
  });

  // saved designs
  const renderList = () => {
    $('design-list').innerHTML = designs
      .map(
        (d, i) => `<div class="item" data-design="${i}" role="button" tabindex="0">
          <span class="ic" style="background:${d.d.shell};box-shadow:inset 0 -6px 0 ${d.d.light}"></span>
          <span class="tx"><b></b><small>Tap to load</small></span>
          <button class="link" data-del="${i}" aria-label="Delete design">Delete</button></div>`,
      )
      .join('');
    // names as text (never HTML)
    [...$('design-list').children].forEach((el, i) => {
      el.querySelector('b').textContent = designs[i].name;
    });
  };
  $('design-list').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      designs.splice(Number(del.dataset.del), 1);
      store.set('designs', designs);
      renderList();
      return;
    }
    const it = e.target.closest('[data-design]');
    if (!it) return;
    const d = designs[Number(it.dataset.design)];
    design = { ...THEMES[0].d, ...d.d };
    $('design-name').value = d.name;
    render();
    toast(`Loaded “${d.name}”`);
  });
  $('design-list').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-design]')) e.target.click();
  });
  $('design-save').addEventListener('click', () => {
    const name = $('design-name').value.trim() || $('design-name').placeholder || 'My controller';
    const i = designs.findIndex((d) => d.name === name);
    const entry = { name, d: { ...design } };
    if (i >= 0) designs[i] = entry;
    else designs.unshift(entry);
    store.set('designs', designs);
    renderList();
    toast('Design saved');
  });

  $('design-image').addEventListener('click', async () => {
    try {
      const name = $('design-name').value.trim() || 'DS4 design';
      const blob = await renderImage(svg, name);
      const file = new File([blob], `${name.replace(/[^\w-]+/g, '-')}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name });
          return;
        } catch (e) {
          if (e?.name === 'AbortError') return;
        }
      }
      download(file.name, blob);
    } catch {
      toast('Could not make the image');
    }
  });

  $('design-to-light').addEventListener('click', () => sendLight(design.light));

  render();
  renderList();
}

// Copy computed colours inline, then draw the SVG onto a canvas.
const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor'];
async function renderImage(svg, title) {
  const clone = svg.cloneNode(true);
  const src = svg.querySelectorAll('*');
  const dst = clone.querySelectorAll('*');
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    for (const p of STYLE_PROPS) dst[i].style.setProperty(p, cs.getPropertyValue(p));
    dst[i].classList.remove('sel');
  });
  clone.setAttribute('width', '1200');
  clone.setAttribute('height', '780');
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.decoding = 'async';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  await img.decode();
  const W = 1400;
  const H = 1000;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#f5f5f7');
  g.addColorStop(1, '#e3e5ea');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 100, 150, 1200, 780);
  ctx.fillStyle = '#1c1c1e';
  ctx.font = '600 56px -apple-system, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, W / 2, 110);
  ctx.fillStyle = '#6e6e73';
  ctx.font = '28px -apple-system, system-ui, sans-serif';
  ctx.fillText('Made with DS4 Lab', W / 2, H - 36);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'));
}
