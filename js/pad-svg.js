// Drawing of the controller, used by the tester and the designer.
// Colours come from CSS variables on the <svg> so the designer can recolour parts.

export const PAD_VIEWBOX = '0 0 600 390';

const symbol = (kind) => {
  switch (kind) {
    case 'cross':
      return '<path class="sym sym-cross" d="M-7-7L7 7M7-7L-7 7"/>';
    case 'circle':
      return '<circle class="sym sym-circle" r="7.5"/>';
    case 'square':
      return '<rect class="sym sym-square" x="-6.5" y="-6.5" width="13" height="13" rx="1"/>';
    case 'triangle':
      return '<path class="sym sym-triangle" d="M0-8L8 6H-8Z"/>';
    default:
      return '';
  }
};

const face = (kind, x, y) =>
  `<g class="btn face" data-btn="${kind}" transform="translate(${x} ${y})">` +
  `<circle class="face-cap" r="18"/>${symbol(kind)}</g>`;

export function padSvg({ id = '', interactive = false } = {}) {
  return `
<svg ${id ? `id="${id}"` : ''} class="pad${interactive ? ' interactive' : ''}" viewBox="${PAD_VIEWBOX}"
  role="img" aria-label="PS4 controller drawing" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="${id}-shine" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".16"/>
      <stop offset=".5" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".18"/>
    </linearGradient>
    <filter id="${id}-glow" x="-50%" y="-200%" width="200%" height="500%">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
  </defs>

  <!-- triggers (L2/R2) with level fill -->
  <g class="btn trigger" data-btn="l2" data-part="shoulder">
    <rect class="trig-bg" x="100" y="6" width="90" height="26" rx="10"/>
    <rect class="trig-fill" x="100" y="6" width="0" height="26" rx="10"/>
    <text x="145" y="24">L2</text>
  </g>
  <g class="btn trigger" data-btn="r2" data-part="shoulder">
    <rect class="trig-bg" x="410" y="6" width="90" height="26" rx="10"/>
    <rect class="trig-fill" x="410" y="6" width="0" height="26" rx="10"/>
    <text x="455" y="24">R2</text>
  </g>
  <!-- bumpers -->
  <g class="btn bumper" data-btn="l1" data-part="shoulder"><rect x="92" y="38" width="108" height="20" rx="10"/><text x="146" y="52">L1</text></g>
  <g class="btn bumper" data-btn="r1" data-part="shoulder"><rect x="400" y="38" width="108" height="20" rx="10"/><text x="454" y="52">R1</text></g>

  <!-- body -->
  <path class="body" data-part="shell" d="M150 62C210 50 390 50 450 62C522 76 560 112 576 172C596 252 602 332 562 360C526 382 490 356 470 320C452 292 430 286 400 286H200C170 286 148 292 130 320C110 356 74 382 38 360C-2 332 4 252 24 172C40 112 78 76 150 62Z"/>
  <path class="body-shine" d="M150 62C210 50 390 50 450 62C522 76 560 112 576 172C596 252 602 332 562 360C526 382 490 356 470 320C452 292 430 286 400 286H200C170 286 148 292 130 320C110 356 74 382 38 360C-2 332 4 252 24 172C40 112 78 76 150 62Z" fill="url(#${id}-shine)"/>

  <!-- light bar -->
  <rect class="lightbar-glow" x="232" y="48" width="136" height="8" rx="4" filter="url(#${id}-glow)"/>
  <rect class="lightbar" data-part="light" x="232" y="49" width="136" height="7" rx="3.5"/>

  <!-- touchpad -->
  <g class="btn" data-btn="touchpad">
    <rect class="touchpad" data-part="touchpad" x="218" y="62" width="164" height="94" rx="12"/>
    <g class="touch-dots"></g>
  </g>

  <!-- share / options -->
  <g class="btn small" data-btn="share"><rect x="196" y="92" width="12" height="26" rx="6"/></g>
  <g class="btn small" data-btn="options"><rect x="392" y="92" width="12" height="26" rx="6"/></g>

  <!-- d-pad -->
  <g class="dpad" data-part="dpad">
    <g class="btn arm" data-btn="up"><path d="M137 128h26v26l-13 10-13-10z"/></g>
    <g class="btn arm" data-btn="down"><path d="M137 212h26v-26l-13-10-13 10z"/></g>
    <g class="btn arm" data-btn="left"><path d="M108 157v26h26l10-13-10-13z"/></g>
    <g class="btn arm" data-btn="right"><path d="M192 157v26h-26l-10-13 10-13z"/></g>
  </g>

  <!-- face buttons -->
  <g data-part="face">
    ${face('triangle', 450, 132)}
    ${face('circle', 488, 170)}
    ${face('cross', 450, 208)}
    ${face('square', 412, 170)}
  </g>

  <!-- sticks -->
  <g class="stick" data-stick="left">
    <circle class="stick-well" cx="226" cy="236" r="36"/>
    <g class="btn stick-cap" data-btn="l3" data-part="stick"><circle cx="226" cy="236" r="25"/><circle class="stick-dimple" cx="226" cy="236" r="16"/></g>
  </g>
  <g class="stick" data-stick="right">
    <circle class="stick-well" cx="374" cy="236" r="36"/>
    <g class="btn stick-cap" data-btn="r3" data-part="stick"><circle cx="374" cy="236" r="25"/><circle class="stick-dimple" cx="374" cy="236" r="16"/></g>
  </g>

  <!-- PS button -->
  <g class="btn" data-btn="ps"><circle class="psbtn" data-part="ps" cx="300" cy="226" r="13"/></g>
</svg>`;
}

// Live update of an interactive drawing.
// state: { pressed: {id: bool}, triggers: {l2, r2}, sticks: {lx,ly,rx,ry}, touches?: [{x,y}] }
export function updatePad(svg, state) {
  for (const g of svg.querySelectorAll('[data-btn]')) {
    g.classList.toggle('on', !!state.pressed[g.dataset.btn]);
  }
  for (const [id, x] of [['l2', 100], ['r2', 410]]) {
    const v = state.triggers?.[id] ?? (state.pressed[id] ? 1 : 0);
    const fill = svg.querySelector(`[data-btn="${id}"] .trig-fill`);
    if (fill) {
      fill.setAttribute('width', String(Math.max(0, Math.min(1, v)) * 90));
      fill.setAttribute('x', String(x));
    }
  }
  const s = state.sticks || {};
  const move = (side, x, y) => {
    const cap = svg.querySelector(`[data-stick="${side}"] .stick-cap`);
    if (cap) cap.setAttribute('transform', `translate(${(x || 0) * 14} ${(y || 0) * 14})`);
  };
  move('left', s.lx, s.ly);
  move('right', s.rx, s.ry);
  const dots = svg.querySelector('.touch-dots');
  if (dots) {
    dots.innerHTML = (state.touches || [])
      .map((t) => `<circle class="touch-dot" cx="${218 + (t.x / 1920) * 164}" cy="${62 + (t.y / 942) * 94}" r="7"/>`)
      .join('');
  }
}
