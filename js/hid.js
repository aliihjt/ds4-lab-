// Direct connection to a DualShock 4 with WebHID (Chrome / Edge / Chromium on a computer).
import { SONY_VENDOR, DS4_PRODUCTS, buildOutputReport, parseInputReport } from './ds4.js';

export const hidSupported = () => typeof navigator !== 'undefined' && 'hid' in navigator;

export class Ds4Hid {
  constructor() {
    this.device = null;
    this.bluetooth = false;
    this.state = { r: 10, g: 132, b: 255, strong: 0, weak: 0, flashOn: 0, flashOff: 0 };
    this.onInput = () => {};
    this.onChange = () => {};
    this._pending = false;
    this._onReport = (e) => this._report(e);
    if (hidSupported()) {
      navigator.hid.addEventListener('disconnect', (e) => {
        if (e.device === this.device) this._closed();
      });
      navigator.hid.addEventListener('connect', () => this.reconnect());
    }
  }

  get connected() {
    return !!this.device?.opened;
  }

  get label() {
    return 'DUALSHOCK 4';
  }

  async request() {
    const [dev] = await navigator.hid.requestDevice({
      filters: DS4_PRODUCTS.map((productId) => ({ vendorId: SONY_VENDOR, productId })),
    });
    if (!dev) throw new Error('No device selected');
    await this._open(dev);
  }

  // Open a controller the user already allowed before (no prompt).
  async reconnect() {
    if (!hidSupported() || this.connected) return;
    try {
      const devs = await navigator.hid.getDevices();
      const dev = devs.find((d) => d.vendorId === SONY_VENDOR && DS4_PRODUCTS.includes(d.productId));
      if (dev) await this._open(dev);
    } catch {
      /* ignore: user can press Connect */
    }
  }

  async _open(dev) {
    if (!dev.opened) await dev.open();
    this.device = dev;
    // Bluetooth controllers announce output report 0x11; USB ones use 0x05.
    this.bluetooth = dev.collections.some((c) => (c.outputReports || []).some((r) => r.reportId === 0x11))
      && !dev.collections.some((c) => (c.outputReports || []).some((r) => r.reportId === 0x05));
    dev.addEventListener('inputreport', this._onReport);
    // Reading feature report 0x02 switches a Bluetooth DS4 to full reports
    // (touchpad, motion, battery). On USB it is harmless.
    try {
      await dev.receiveFeatureReport(0x02);
    } catch {
      /* some clones don't have it */
    }
    this.onChange();
    this._send();
  }

  async disconnect() {
    const dev = this.device;
    if (!dev) return;
    this.state.strong = this.state.weak = 0;
    await this._send();
    dev.removeEventListener('inputreport', this._onReport);
    try {
      await dev.close();
    } catch {
      /* already closed */
    }
    this._closed();
  }

  _closed() {
    this.device = null;
    this.onChange();
  }

  _report(e) {
    if (e.reportId === 0x11) this.bluetooth = true;
    const bytes = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const st = parseInputReport(e.reportId, bytes);
    if (st) this.onInput(st);
  }

  // Change light/rumble. Safe to call when not connected.
  set(partial) {
    Object.assign(this.state, partial);
    if (this._pending) return;
    this._pending = true;
    queueMicrotask(() => {
      this._pending = false;
      this._send();
    });
  }

  async _send() {
    if (!this.connected) return;
    const { reportId, data } = buildOutputReport(this.state, this.bluetooth);
    try {
      await this.device.sendReport(reportId, data);
    } catch {
      /* controller busy or gone; next change retries */
    }
  }
}
