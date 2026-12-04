# DS4 Lab 🎮

Test and customize a PS4 controller (DUALSHOCK 4) in the browser. Made for **iPhone**, also works on computers.

**Open it:** https://aliihjt.github.io/ds4-lab-/

## Features

| Tab | What it does | Works on |
|---|---|---|
| **Test** | Every button, trigger pressure (L2/R2 %), both sticks, stick **drift check**, **circle test**, dead zone | iPhone, iPad, Android, computer |
| **Profiles** | Make button layouts (e.g. swap ✕/○), test them live, share as a link or file, and get exact **iPhone Settings steps** so the layout works in your games | Everywhere |
| **Light** | Light bar colour, brightness, flash, rumble motors and patterns, battery, touchpad, motion | Chrome / Edge / Chromium **on a computer** only |
| **Design** | Colour every part of the controller, 8 themes, save designs, save as an image | Everywhere |

### Why profiles work in games through iPhone Settings
A website can't change buttons inside other apps. iPhone can: **Settings › General › Game Controller › DUALSHOCK 4 › Add App**.
DS4 Lab builds the layout, lets you test it, and writes the exact steps for that screen.

### What iPhone does not allow
Safari on iPhone can't send light bar or rumble commands to a controller, and it doesn't show the touchpad, motion or battery.
Those are on the **Light** tab and need a computer with Chrome, Edge or Chromium.

## Add to iPhone home screen
1. Open the site in **Safari**.
2. Tap **Share** › **Add to Home Screen** › **Add**.
3. ✅ Done when the DS4 Lab icon is on your home screen. It works offline too.

## Fedora: allow the browser to open the controller (Light tab)
Run once, then unplug and plug the controller back in:
```bash
echo 'KERNEL=="hidraw*", ATTRS{idVendor}=="054c", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-ds4-lab.rules
sudo udevadm control --reload && sudo udevadm trigger
```

## For developers
Plain HTML, CSS and JavaScript — no build step, no libraries.
- `js/ds4.js` — controller logic (HID reports, CRC32, profiles). No DOM.
- `js/hid.js` — WebHID connection (light bar, rumble, extras).
- `js/app.js` — tabs, tester, profiles, light UI. `js/designer.js` — designer. `js/pad-svg.js` — the controller drawing.
- Tests: `node --test tests/ds4.test.mjs`
- Run locally: `python3 -m http.server` and open http://localhost:8000
