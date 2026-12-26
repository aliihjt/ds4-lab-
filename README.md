# DS4 Lab 🎮

Test and customize a PS4 controller (DUALSHOCK 4) in the browser. Made for **iPhone**, also works on computers.

**Open it:** https://aliihjt.github.io/ds4-lab-/

<a href="https://nowpayments.io/donation/aliihjt"><img src="https://img.shields.io/badge/Donate_with-crypto-F7931A?style=for-the-badge&logo=bitcoin&logoColor=white" alt="Donate with crypto" height="35"></a>

![DS4 Lab: the controller test, button profiles and the colour designer](docs/ds4-lab-strip.png)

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

### iPhone: website or app
| | Website (Safari) | DS4 Lab iPhone app |
|---|---|---|
| Test, profiles, designer | ✅ | ✅ |
| Light bar, rumble, touchpad, motion, battery | ❌ Safari doesn't allow it | ✅ |
| Button changes inside other games | Through iPhone Settings (steps in Profiles) | Same — only iPhone Settings can do this |

Apple has no configuration profile (.mobileconfig) setting for controller buttons, so a downloaded profile can't change them.

## Install the iPhone app from Fedora (free Apple ID)
The app isn't on the App Store. GitHub builds it on every change: **[DS4Lab.ipa](https://github.com/aliihjt/ds4-lab-/releases/download/ios-latest/DS4Lab.ipa)**.
You install it with **Impactor**, which signs it with your own Apple ID. A free Apple ID's install lasts **7 days**; then install it again (your profiles and designs stay).

1. Install the tools (Terminal):
   ```bash
   sudo dnf install -y usbmuxd flatpak
   flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo
   flatpak install -y --user flathub dev.khcrysalis.PlumeImpactor
   ```
   ✅ Done when the last command ends with "Installation complete" (or "already installed").
2. On iPhone: **Settings › Privacy & Security › Developer Mode** → on → restart the iPhone and confirm **Turn On**.
   (If you don't see Developer Mode, do step 4 first, then come back.)
   ✅ Done when Developer Mode shows **On**.
3. Download **DS4Lab.ipa** from the link above.
4. Plug the iPhone into the laptop with a cable, tap **Trust** on the iPhone, open **Impactor**, sign in with your Apple ID, and install `DS4Lab.ipa` on the iPhone.
   ✅ Done when the DS4 Lab icon appears on the iPhone.
5. On iPhone: **Settings › General › VPN & Device Management** → tap your Apple ID → **Trust**.
   ✅ Done when DS4 Lab opens.
6. Pair the controller (hold **PS + Share**, then **Settings › Bluetooth**) and open the app.
   ✅ Done when the top right says "DUALSHOCK 4" and the **Light** tab changes the light bar.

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
- `ios/` — the iPhone app (SwiftUI + WKWebView + GameController). CI builds it with XcodeGen on a Mac runner (`.github/workflows/ios.yml`).
- Tests: `node --test tests/ds4.test.mjs`
- Run locally: `python3 -m http.server` and open http://localhost:8000
