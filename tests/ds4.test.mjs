// Run: node --test tests/ds4.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crc32, buildOutputReport, parseInputReport, applyDeadzone, driftVerdict, circularityError,
  newProfile, cleanProfile, remapPressed, encodeProfile, decodeProfile, iosSteps, REMAPPABLE,
} from '../js/ds4.js';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('USB output report puts rumble and colour in the right bytes', () => {
  const { reportId, data } = buildOutputReport({ r: 1, g: 2, b: 3, strong: 200, weak: 100 }, false);
  assert.equal(reportId, 0x05);
  assert.equal(data.length, 31);
  assert.deepEqual([...data.slice(0, 10)], [0x07, 0, 0, 100, 200, 1, 2, 3, 0, 0]);
});

test('Bluetooth output report has a valid CRC', () => {
  const { reportId, data } = buildOutputReport({ r: 255, g: 0, b: 128, strong: 10, weak: 20 }, true);
  assert.equal(reportId, 0x11);
  assert.equal(data.length, 77);
  assert.equal(data[0], 0xc0);
  assert.equal(data[2], 0x07);
  assert.deepEqual([...data.slice(5, 10)], [20, 10, 255, 0, 128]);
  const head = new Uint8Array([0xa2, 0x11, ...data.slice(0, 73)]);
  const crc = crc32(head);
  const stored = data[73] | (data[74] << 8) | (data[75] << 16) | (data[76] << 24);
  assert.equal(stored >>> 0, crc);
});

test('output values are clamped', () => {
  const { data } = buildOutputReport({ r: 999, g: -5, strong: 300 }, false);
  assert.equal(data[5], 255);
  assert.equal(data[6], 0);
  assert.equal(data[4], 255);
});

function usbReport() {
  const d = new Uint8Array(63);
  d[0] = 128; d[1] = 128; d[2] = 255; d[3] = 0; // sticks
  d[4] = 0x20 | 0x02; // cross + d-pad east
  d[5] = 0x01 | 0x20; // L1 + options
  d[6] = 0x01; // PS
  d[7] = 255; d[8] = 0; // L2 full
  d[12] = 0x10; d[13] = 0x00; // gyro x = 16
  d[18] = 0x00; d[19] = 0x20; // accel x = 8192
  d[29] = 0x10 | 5; // cable, level 5
  d[34] = 0x01; // finger 0 touching, id 1
  d[35] = 0x80; d[36] = 0x07 | 0x30; d[37] = 0x10; // x = 0x780 (1920), y = 0x103
  d[38] = 0x80; // finger 1 not touching
  return d;
}

test('USB input report is read correctly', () => {
  const s = parseInputReport(0x01, usbReport());
  assert.equal(s.full, true);
  assert.equal(s.pressed.cross, true);
  assert.equal(s.pressed.circle, false);
  assert.equal(s.pressed.right, true);
  assert.equal(s.pressed.up, false);
  assert.equal(s.pressed.l1, true);
  assert.equal(s.pressed.options, true);
  assert.equal(s.pressed.ps, true);
  assert.equal(s.triggers.l2, 1);
  assert.ok(Math.abs(s.sticks.lx) < 0.01);
  assert.equal(s.sticks.rx, 1);
  assert.equal(s.sticks.ry, -1);
  assert.equal(s.gyro.x, 16);
  assert.equal(s.accel.x, 8192);
  assert.deepEqual(s.battery, { cable: true, percent: 50, charging: true });
  assert.deepEqual(s.touches, [{ id: 1, x: 0x780, y: 0x103 }]);
});

test('Bluetooth full report is the USB layout shifted by 2', () => {
  const bt = new Uint8Array(77);
  bt.set(usbReport(), 2);
  const s = parseInputReport(0x11, bt);
  assert.equal(s.pressed.cross, true);
  assert.equal(s.battery.percent, 50);
});

test('Bluetooth basic report gives buttons only', () => {
  const d = new Uint8Array(9);
  d[4] = 0x08; // released d-pad
  const s = parseInputReport(0x01, d);
  assert.equal(s.full, false);
  assert.equal(s.pressed.up || s.pressed.down || s.pressed.left || s.pressed.right, false);
  assert.equal(s.battery, undefined);
});

test('unknown reports are ignored', () => {
  assert.equal(parseInputReport(0x05, new Uint8Array(10)), null);
});

test('dead zone', () => {
  assert.deepEqual(applyDeadzone(0.04, 0, 0.05), [0, 0]);
  const [x] = applyDeadzone(1, 0, 0.1);
  assert.ok(Math.abs(x - 1) < 1e-9);
});

test('drift verdicts', () => {
  assert.equal(driftVerdict(0.02).level, 'good');
  assert.equal(driftVerdict(0.1).level, 'minor');
  assert.equal(driftVerdict(0.3).level, 'bad');
});

test('circularity needs enough coverage', () => {
  assert.equal(circularityError(new Array(72).fill(0)), null);
  assert.equal(circularityError(new Array(72).fill(1)), 0);
});

test('profiles: remap, clean, share link', () => {
  const p = { ...newProfile('Test'), map: { cross: 'circle', circle: 'cross', ps: 'cross', l1: 'nope' }, app: 'FIFA' };
  const c = cleanProfile(p);
  assert.deepEqual(c.map, { cross: 'circle', circle: 'cross' });
  const pressed = Object.fromEntries(REMAPPABLE.map((id) => [id, false]));
  pressed.cross = true;
  const out = remapPressed(pressed, c);
  assert.equal(out.circle, true);
  assert.equal(out.cross, false);
  const back = decodeProfile(encodeProfile({ ...c, name: 'Persian نام' }));
  assert.equal(back.name, 'Persian نام');
  assert.deepEqual(back.map, c.map);
  assert.equal(decodeProfile('!!!'), null);
});

test('iPhone steps mention the app and each change', () => {
  const steps = iosSteps({ ...newProfile(), app: 'Minecraft', map: { cross: 'circle' }, swapSticks: true });
  const text = steps.join('\n');
  assert.match(text, /Add App.*Minecraft/);
  assert.match(text, /Cross ✕.*Circle ○/);
  assert.match(text, /Left Stick/);
});
