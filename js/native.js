// Bridge to the DS4 Lab iPhone app (ios/). Inside the app, Swift reads the controller
// with Apple's GameController framework and sends the same state shape as js/ds4.js
// parseInputReport(). Light bar and rumble commands go back to Swift.
// It has the same interface as Ds4Hid, so the rest of the site doesn't care which one runs.

const handler = () => window.webkit?.messageHandlers?.ds4;
export const nativeAvailable = () => typeof window !== 'undefined' && !!handler();

export function nativePost(msg) {
  handler()?.postMessage(msg);
}

export class NativeDs4 {
  constructor() {
    this.native = true;
    this.connected = false;
    this.bluetooth = true;
    this.state = { r: 10, g: 132, b: 255, strong: 0, weak: 0, flashOn: 0, flashOff: 0 };
    this.onInput = () => {};
    this.onChange = () => {};
    this._pending = false;
    window.ds4Native = {
      input: (st) => this.onInput(st),
      status: (s) => {
        const was = this.connected;
        this.connected = !!s.connected;
        this.haptics = !!s.haptics;
        this.light = !!s.light;
        if (was !== this.connected) this.onChange();
      },
    };
    nativePost({ type: 'ready' });
  }

  get label() {
    return 'DUALSHOCK 4';
  }

  // The iPhone connects the controller itself (Settings › Bluetooth).
  async request() {}
  async reconnect() {}
  async disconnect() {}

  set(partial) {
    Object.assign(this.state, partial);
    if (this._pending) return;
    this._pending = true;
    queueMicrotask(() => {
      this._pending = false;
      nativePost({ type: 'set', state: this.state });
    });
  }
}

// Share a file through the iPhone share sheet (Save Image, Save to Files, AirDrop…).
export async function nativeShareFile(name, blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  nativePost({ type: 'share', name, mime: blob.type || 'application/octet-stream', data: btoa(bin) });
}

export function nativeShareText(text) {
  nativePost({ type: 'shareText', text });
}
