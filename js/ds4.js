// Pure DualShock 4 logic: button names, HID report parsing/building, profiles.
// No DOM here, so it can be tested with Node (tests/ds4.test.mjs).

// Standard Gamepad API button order (what Safari, Chrome and Firefox report).
export const BUTTONS = [
  { id: 'cross', name: 'Cross', sym: '✕' },
  { id: 'circle', name: 'Circle', sym: '○' },
  { id: 'square', name: 'Square', sym: '□' },
  { id: 'triangle', name: 'Triangle', sym: '△' },
  { id: 'l1', name: 'L1', sym: 'L1' },
  { id: 'r1', name: 'R1', sym: 'R1' },
  { id: 'l2', name: 'L2', sym: 'L2' },
  { id: 'r2', name: 'R2', sym: 'R2' },
  { id: 'share', name: 'Share', sym: 'Share' },
  { id: 'options', name: 'Options', sym: 'Options' },
  { id: 'l3', name: 'L3 (press left stick)', sym: 'L3' },
  { id: 'r3', name: 'R3 (press right stick)', sym: 'R3' },
  { id: 'up', name: 'D-pad Up', sym: '↑' },
  { id: 'down', name: 'D-pad Down', sym: '↓' },
  { id: 'left', name: 'D-pad Left', sym: '←' },
  { id: 'right', name: 'D-pad Right', sym: '→' },
  { id: 'ps', name: 'PS button', sym: 'PS' },
  { id: 'touchpad', name: 'Touchpad click', sym: 'Pad' },
];

export const BUTTON_IDS = BUTTONS.map((b) => b.id);
export const byId = Object.fromEntries(BUTTONS.map((b, i) => [b.id, { ...b, index: i }]));

// Buttons a profile may remap (the PS button and touchpad stay as they are).
export const REMAPPABLE = BUTTON_IDS.slice(0, 16);

// Sony vendor id and DualShock 4 product ids (v1, v2, USB wireless adapter).
export const SONY_VENDOR = 0x054c;
export const DS4_PRODUCTS = [0x05c4, 0x09cc, 0x0ba0];

// ---------- CRC32 (needed for Bluetooth output reports) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- Output report: light bar + rumble ----------
// state: { r, g, b, strong, weak, flashOn, flashOff } (all 0-255)
// Returns { reportId, data } ready for HIDDevice.sendReport().
export function buildOutputReport(state, bluetooth) {
  const s = { r: 0, g: 0, b: 0, strong: 0, weak: 0, flashOn: 0, flashOff: 0, ...state };
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  if (bluetooth) {
    // Report 0x11, 78 bytes with id. Layout as in the Linux hid-sony driver.
    const data = new Uint8Array(77);
    data[0] = 0xc0; // HID + CRC
    data[2] = 0x07; // enable rumble + light bar + flash
    data[5] = clamp(s.weak);
    data[6] = clamp(s.strong);
    data[7] = clamp(s.r);
    data[8] = clamp(s.g);
    data[9] = clamp(s.b);
    data[10] = clamp(s.flashOn);
    data[11] = clamp(s.flashOff);
    const head = new Uint8Array(75);
    head[0] = 0xa2; // Bluetooth HID output header
    head[1] = 0x11;
    head.set(data.subarray(0, 73), 2);
    const crc = crc32(head);
    data[73] = crc & 0xff;
    data[74] = (crc >>> 8) & 0xff;
    data[75] = (crc >>> 16) & 0xff;
    data[76] = (crc >>> 24) & 0xff;
    return { reportId: 0x11, data };
  }
  // USB: report 0x05, 32 bytes with id.
  const data = new Uint8Array(31);
  data[0] = 0x07;
  data[3] = clamp(s.weak);
  data[4] = clamp(s.strong);
  data[5] = clamp(s.r);
  data[6] = clamp(s.g);
  data[7] = clamp(s.b);
  data[8] = clamp(s.flashOn);
  data[9] = clamp(s.flashOff);
  return { reportId: 0x05, data };
}

// ---------- Input report parsing ----------
const int16 = (d, i) => {
  const v = d[i] | (d[i + 1] << 8);
  return v & 0x8000 ? v - 0x10000 : v;
};

// reportId + bytes (without the id, as WebHID gives them).
// Returns null for reports we don't understand.
export function parseInputReport(reportId, bytes) {
  const d = bytes;
  let o;
  let full;
  if (reportId === 0x11 && d.length >= 75) {
    o = 2; // Bluetooth full report: 2 extra bytes in front
    full = true;
  } else if (reportId === 0x01 && d.length >= 63) {
    o = 0; // USB full report
    full = true;
  } else if (reportId === 0x01 && d.length >= 9) {
    o = 0; // Bluetooth basic report (before the full mode is switched on)
    full = false;
  } else {
    return null;
  }
  const b4 = d[o + 4];
  const b5 = d[o + 5];
  const b6 = d[o + 6];
  const hat = b4 & 0x0f; // 0=N,1=NE,...,7=NW,8=released
  const pressed = {
    square: !!(b4 & 0x10),
    cross: !!(b4 & 0x20),
    circle: !!(b4 & 0x40),
    triangle: !!(b4 & 0x80),
    l1: !!(b5 & 0x01),
    r1: !!(b5 & 0x02),
    l2: !!(b5 & 0x04),
    r2: !!(b5 & 0x08),
    share: !!(b5 & 0x10),
    options: !!(b5 & 0x20),
    l3: !!(b5 & 0x40),
    r3: !!(b5 & 0x80),
    ps: !!(b6 & 0x01),
    touchpad: !!(b6 & 0x02),
    up: hat === 7 || hat === 0 || hat === 1,
    right: hat >= 1 && hat <= 3,
    down: hat >= 3 && hat <= 5,
    left: hat >= 5 && hat <= 7,
  };
  const out = {
    full,
    sticks: {
      lx: d[o] / 127.5 - 1,
      ly: d[o + 1] / 127.5 - 1,
      rx: d[o + 2] / 127.5 - 1,
      ry: d[o + 3] / 127.5 - 1,
    },
    triggers: { l2: d[o + 7] / 255, r2: d[o + 8] / 255 },
    pressed,
  };
  if (!full) return out;
  out.gyro = { x: int16(d, o + 12), y: int16(d, o + 14), z: int16(d, o + 16) };
  out.accel = { x: int16(d, o + 18), y: int16(d, o + 20), z: int16(d, o + 22) };
  const bat = d[o + 29];
  const cable = !!(bat & 0x10);
  const level = bat & 0x0f;
  out.battery = {
    cable,
    percent: Math.min(100, level * 10),
    charging: cable && level < 11,
  };
  const touches = [];
  for (const base of [o + 34, o + 38]) {
    const st = d[base];
    if (st & 0x80) continue; // bit 7 set = finger not touching
    const x = d[base + 1] | ((d[base + 2] & 0x0f) << 8);
    const y = (d[base + 2] >> 4) | (d[base + 3] << 4);
    touches.push({ id: st & 0x7f, x, y });
  }
  out.touches = touches;
  return out;
}

// Touchpad size in its own units.
export const TOUCHPAD = { w: 1920, h: 942 };

// ---------- Sticks ----------
export function applyDeadzone(x, y, dz) {
  const m = Math.hypot(x, y);
  if (m <= dz) return [0, 0];
  const scale = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * scale, y * scale];
}

// Drift verdict from the largest offset seen while the stick was released.
export function driftVerdict(maxOffset) {
  const pct = Math.round(maxOffset * 100);
  if (maxOffset < 0.06) return { level: 'good', pct, text: 'No drift', deadzone: 5 };
  if (maxOffset < 0.15)
    return { level: 'minor', pct, text: 'Small drift — a dead zone fixes it', deadzone: Math.min(30, pct + 3) };
  return { level: 'bad', pct, text: 'Strong drift — the stick may need cleaning or a new module', deadzone: Math.min(40, pct + 3) };
}

// Circularity: buckets = array of max radius per angle sector (0 = not reached).
// Returns average error in percent, or null if the user didn't go round enough.
export function circularityError(buckets) {
  const filled = buckets.filter((r) => r > 0.2);
  if (filled.length < buckets.length * 0.75) return null;
  const err = filled.reduce((s, r) => s + Math.abs(r - 1), 0) / filled.length;
  return Math.round(err * 1000) / 10;
}

// ---------- Profiles ----------
export function newProfile(name = 'My profile') {
  return {
    v: 1,
    name,
    app: '', // empty = all games
    map: {}, // from button id -> to button id (only changed ones)
    swapSticks: false,
  };
}

export function cleanProfile(p) {
  const out = newProfile(String(p?.name || 'Imported profile').slice(0, 40));
  out.app = String(p?.app || '').slice(0, 40);
  out.swapSticks = !!p?.swapSticks;
  if (p && typeof p.map === 'object') {
    for (const [from, to] of Object.entries(p.map)) {
      if (REMAPPABLE.includes(from) && REMAPPABLE.includes(to) && from !== to) out.map[from] = to;
    }
  }
  return out;
}

// Which physical button produces the action "target" under this profile.
export function remapPressed(pressed, profile) {
  const out = { ...pressed };
  for (const id of REMAPPABLE) out[id] = false;
  for (const id of REMAPPABLE) {
    if (!pressed[id]) continue;
    const to = profile.map[id] || id;
    out[to] = true;
  }
  return out;
}

// URL-safe text for sharing a profile in a link.
export function encodeProfile(p) {
  const json = JSON.stringify(cleanProfile(p));
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeProfile(text) {
  try {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return cleanProfile(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

// Step-by-step guide for iPhone/iPad Settings that matches the profile.
export function iosSteps(p) {
  const name = (id) => `${byId[id].name}${byId[id].sym.length === 1 ? ' ' + byId[id].sym : ''}`;
  const changes = Object.entries(p.map);
  const steps = [];
  steps.push('Connect the controller: Settings › Bluetooth. Hold PS + Share until the light flashes, then tap “DUALSHOCK 4 Wireless Controller”.');
  steps.push('Open Settings › General › Game Controller › DUALSHOCK 4 Wireless Controller.');
  if (p.app) steps.push(`Tap “Add App” and choose “${p.app}”. (Changes there work only in that app.)`);
  else steps.push('Tap “Default Controls”. (Changes there work in all games.)');
  for (const [from, to] of changes) steps.push(`Tap “${name(from)}” and choose “${name(to)}”.`);
  if (p.swapSticks) steps.push('Tap “Left Stick” and choose “Right Stick” (the right stick swaps by itself).');
  if (!changes.length && !p.swapSticks) steps.push('This profile changes nothing yet — add a button change first.');
  steps.push('Open the game and test. If a button is missing from the iPhone list, iPhone does not allow changing it.');
  return steps;
}

export const PRESETS = [
  { name: 'Swap ✕ and ○', map: { cross: 'circle', circle: 'cross' }, swapSticks: false },
  { name: 'Southpaw (sticks swapped)', map: {}, swapSticks: true },
  { name: 'Shooter: fire on R1, aim on L1', map: { r2: 'r1', r1: 'r2', l2: 'l1', l1: 'l2' }, swapSticks: false },
];
