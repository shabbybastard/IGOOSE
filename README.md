# IGOOSE

IGOOSE is a static browser control panel for IQOS ILUMA devices, over USB
(WebHID) or Bluetooth (Web Bluetooth). It is a visual fork of
[Sphere](https://github.com/SIDECHANNEL1/Sphere), with a pixel-art look,
[OpenMono](https://github.com/anomalyco/openmono) type, nine languages and
USB support.

There is no server, no account and no telemetry: the page's own security
policy forbids network requests, and every setting is applied by sending
frames straight from the browser to the device. The protocol layer is ported
from the [`iqos`](https://github.com/V-VX/iqos) crate and follows the command
set of [`iqos_cli`](https://github.com/V-VX/iqos_cli).

Start with [`docs/INDEX.md`](docs/INDEX.md) for the map of documents and
contracts. Open outcomes live in [`Backlog.md`](Backlog.md).

## Run it

Requirements: Node.js 22.12+, 24, or 26+ (24 is pinned in `.node-version`) and pnpm 10,
and a Chromium-based browser. A data USB-C cable is needed for USB; Bluetooth
needs a wake device that is not already connected to the IQOS app.

```bash
pnpm install --frozen-lockfile
pnpm dev        # http://localhost:5173
```

Open the page in Chrome, Edge or Opera. On the start screen:

1. **Connect (USB)** opens the browser's HID chooser, filtered to IQOS
   devices. USB requires a desktop Chromium browser (Chrome, Edge or Opera).
2. **Connect (BT)** opens the browser's Bluetooth chooser, filtered to IQOS
   devices and the IQOS service. A connection button stays visible but is
   disabled when its transport is unavailable in this browser. On an iPhone or
   iPad use [Bluefy](https://apps.apple.com/app/id1492822055); other iOS
   browsers have no Web Bluetooth.
3. **Simulator** is part of every build, including the production build and
   the deployed site; it opens a simulated ILUMA i and the model tiles become
   buttons for each simulated model.

Wake the device first: open the charger lid or press its button. Close the
IQOS app, because the device accepts one connection at a time. The first
Bluetooth connection asks the operating system to pair. When neither the
device's name nor its DUSN identifies its model, the page offers the six
supported models to choose from instead of guessing.

To try a production build locally:

```bash
pnpm build
pnpm preview     # http://localhost:4173
```

Both USB and Bluetooth need a secure context: `https://` or `localhost`.
The GitHub Actions workflow in [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
builds and publishes `dist/` to GitHub Pages; see [Deploying](#deploying).

## The page

The page has a compact header with the IGOOSE wordmark, the version from
`package.json`, the current device and connection state, and a language
select. The version shown is the one from `package.json`, read by
`vite.config.ts` at build time.

### Start screen

- The IGOOSE goose is a 24 × 20 pixel-art sprite on a 36 × 20 stage drawn by
  code in [`src/ui/scenes.ts`](src/ui/scenes.ts); the extra room lets its
  smoke drift right. No image is downloaded. Clicking it three times starts a
  small animation: it stops, pulls out an IQOS, takes a drag and exhales
  smoke.
- **Connect (USB)** is the primary button, followed by **Connect (BT)** and
  **Simulator**.
- Saved Bluetooth devices appear under the buttons, with Connect and Forget
  controls, plus a Reconnect link for the last connected Bluetooth device.
- Four folded cards are closed by default: **Before you connect (BT)**,
  **Supported models**, **What stays on this page**, and **What works on
  which model**. The last contains the model capability table, checked
  against [`src/protocol/model.ts`](src/protocol/model.ts) by
  [`tests/landing.test.ts`](tests/landing.test.ts).
- The model tiles show a 26 × 34 pixel-art drawing for each of the six
  supported models, based on the official IQOS product renders. They are
  buttons that open that simulated model.

### Connected view

- **The device card** shows the model's pixel-art sprite, its battery
  percentage as a number, the advertised name, chips for model, transport
  (Bluetooth, USB or Simulated) and saved label, and buttons for **Refresh**,
  **Read diagnosis** and **Disconnect**. The sprite's screens and small LEDs
  animate; the earlier models' chargers and one-piece bodies do not draw an
  animated battery gauge, because the real hardware has none. The drawings are
  in [`src/ui/deviceSprites.ts`](src/ui/deviceSprites.ts) and their animated
  scenes in [`src/ui/scenes.ts`](src/ui/scenes.ts).
- If neither the advertised name nor the DUSN identifies a model, a picker
  offers the six models. Choosing one re-runs the reads for that model; for a
  Bluetooth device it is remembered for reconnects.
- **Details** expands to show product number, stick firmware, holder product
  and firmware (on holder models), battery voltage, model number (the
  internal `P1Vxxx` id from the DUSN when known), software revision,
  manufacturer and serial number. Battery voltage and diagnosis
  readings are marked `*` as unverified, with a footnote explaining the
  decoding. **Copy session log** copies the commands and raw frames exchanged
  with the device for a bug report.
- The **Save this device as** form is shown for Bluetooth devices only. USB
  devices are not saved: connect them from the chooser with **Connect (USB)**
  each time.
- The **settings pane** has one section per capability the model supports:
  Light, Vibration, Auto start, FlexPuff, Smart gesture, FlexBattery, Lock and
  Find my IQOS. Each has an animated pixel guide, a short explanation and its
  controls. Unsupported settings are listed in a footnote. Smart gesture and
  Lock cannot be read back by the device; they show **Last set here** after a
  change and **The device does not report this setting.** before any change
  in this session. Find my IQOS starts vibration and stays active until
  stopped or disconnected.
- The outcome of a click appears as a short toast at the bottom of the page.
  There is no visible command prompt; every device control still runs one of
  the command lines below through `app.run(line)`, so each action is
  implemented once and recorded in the session log. **Copy session log** is a
  page-local clipboard action and does not talk to the device.

### Languages

The page speaks nine languages: English (`en`), German (`de`), Serbian
(`sr`), Japanese (`ja`), Simplified Chinese (`zh-Hans`), Traditional Chinese
(`zh-Hant`), Korean (`ko`), Russian (`ru`) and Italian (`it`). The language
is chosen in this order:

1. the `?lang=` address parameter, e.g. `?lang=ja` (codes are the list above);
2. the saved choice in this browser;
3. the first language in the browser's preferences that the page has;
4. English.

Changing the language keeps the device connected, remembers the choice in
`localStorage` (`sphere.locale.v1`) and removes `?lang=` from the address.
The dictionaries live in [`src/i18n/messages/`](src/i18n/messages/); the
dictionaries and their font coverage are checked by
[`tests/i18n.test.ts`](tests/i18n.test.ts) and
[`tests/fonts.test.ts`](tests/fonts.test.ts). Link previews and search results
stay English because every language uses the same address. Translations have
not been reviewed by native speakers yet (see [`Backlog.md`](Backlog.md)).

## Supported models

IGOOSE supports the six ILUMA-family models in the page's matrix:

| Feature | ILUMA i | ILUMA i ONE | ILUMA i PRIME | ILUMA | ILUMA ONE | ILUMA PRIME |
| --- | --- | --- | --- | --- | --- | --- |
| Battery, info, diagnosis | yes | yes | yes | yes | yes | yes |
| Find my IQOS, lock | yes | yes | yes | yes | yes | yes |
| Brightness, vibration | yes | yes | yes | yes | yes | yes |
| Vibrate when charging starts | yes | no | yes | yes | no | yes |
| Smart gesture | yes | yes | yes | yes | no | yes |
| Auto start | yes | yes | yes | no | no | no |
| FlexPuff, FlexBattery | yes | no | yes | no | no | no |

The same matrix is in [`index.html`](index.html) and is generated from
`supports()` in [`src/protocol/model.ts`](src/protocol/model.ts) by the tests.
An unrecognised model is shown with a localized unknown-model placeholder
(`unknown model` in English) until the user picks one; its model-specific
settings are hidden until then, while **Find my IQOS** stays available.

### Holder and case

The two-piece models are a holder and a pocket charger (case). IGOOSE reads
the DUSN from both components when it connects (`C0:0x01` and `C9:0x01`) and
maps the first two DUSN words to the case and holder models using the same
types as the official web app. This happens automatically, even when the
advertised name only names the case or is missing; a one-piece device is
recognised from its control DUSN too.

The detected case and holder are shown separately in the device card. A kit
can mix them: an ILUMA i holder in an ILUMA case keeps FlexPuff, FlexBattery
and Auto start, while an original ILUMA holder in an ILUMA i case hides them,
because those settings live on the ILUMA i holder. Brightness, vibration,
charge-start vibration, Smart Gesture, lock and Find my IQOS remain available
in either direction. The settings pane marks a mixed kit and names the holder
when a setting is unavailable; a mixed kit is saved with its device label.

## USB and Bluetooth

Both transports carry the same SCP frames and use the same session layer in
[`src/transport/session.ts`](src/transport/session.ts) and
[`src/protocol/scp.ts`](src/protocol/scp.ts). One request is in flight at a
time; replies are matched to their request, checked for length and CRC, and
fragmented/reassembled as each transport requires. Every write waits for the
device's acknowledgement. A timeout leaves the session usable rather than
forcing a reconnect.

### USB (WebHID)

The USB adapter is [`src/transport/web-hid.ts`](src/transport/web-hid.ts);
report framing and register helpers are in [`src/protocol/hid.ts`](src/protocol/hid.ts)
and [`src/protocol/registers.ts`](src/protocol/registers.ts).

- The chooser filters on the IQOS vendor ID `0x2759`. The device is opened
  as a vendor HID interface; no driver or native helper is needed.
- Short frames travel in report `0x3F`: `[len, addr, header, ...crc]`,
  zero-padded to the report size read from the HID descriptor (31 or 63 data
  bytes; 31 is the fallback). Long frames use segmented report `0x40` in
  61-byte chunks on devices whose descriptor offers that channel.
- At connect the adapter reads the charger DUSN (`C0:0x01`), holder model
  code (`C9:0x88`), stick firmware and product-string model number, each
  best-effort. The manufacturer is the IQOS USB vendor, Philip Morris
  Products S.A.; the model number shown is the internal `P1Vxxx` id from the
  DUSN when one is known. Battery level tries the charger register `C0:0x81`, then the
  holder cell `C9:0x91`, then the `C0:0x90` percentage fallback. Battery
  voltage uses the documented registers: charger `C0:0x81` against factor
  `C0:0x80`, holder `C9:0x84` in millivolts, or one-piece `C0:0x181`; values
  outside a plausible cell range are rejected instead of shown. Register
  `C0:0x84` is not used for voltage because its meaning differs by model.
- The `register <address> <register>` command reads any documented 10-bit
  register and shows the raw payload as hex, e.g. `register C0 81`.
- USB devices are selected in the browser chooser each time; they are not
  stored as saved labels.

The framing and register layouts were checked against the official IQOS web
app's HID client, public captures and the register maps in
[`iqos-lab`](https://github.com/mihneaz/iqos-lab),
[`iqos_cli_yxod`](https://github.com/yxod/iqos_cli),
[`iqos-bar`](https://github.com/tiritfurkan/iqos-bar) and
[`iqos-iluma-usb-protocol`](https://github.com/emin-alkan/iqos-iluma-usb-protocol).
On a 63-byte device the header can report a long telemetry reply; the adapter
handles that through `0x40` segments.

### Bluetooth (Web Bluetooth)

The Bluetooth adapter is
[`src/transport/web-bluetooth.ts`](src/transport/web-bluetooth.ts); GATT
identifiers are in [`src/protocol/gatt.ts`](src/protocol/gatt.ts).

- The chooser filters on names beginning with `IQOS` and the IQOS core
  service. **List every nearby device** (`connect --all`) removes the filter
  for devices whose names are unexpected.
- The core service exposes the SCP control characteristic and the vendor
  battery characteristic. Device Information strings are read best-effort;
  browsers block the serial-number characteristic, so over Bluetooth the
  serial number shows `hidden by the browser`.
- Saved labels store the browser-scoped device id, advertised name and model
  in `localStorage` (`sphere.devices.v1`). Reconnecting to a saved device
  tries the remembered device first and falls back to the chooser if it is
  asleep or out of range.
- Bluetooth works on Chrome, Edge and Opera on desktop and Android, and in
  Bluefy on iOS/iPadOS. Firefox, Safari and other iOS browsers have no Web
  Bluetooth.

### Scope and limitations

- There is no firmware update. The official app receives a signed firmware
  package from PMI's cloud; IGOOSE only reads and changes device settings and
  does not write arbitrary registers.
- Cloud features (usage history, rename, registration, profiles), automatic
  cleaning on older models, and arbitrary settings writes beyond the
  documented commands are not implemented.
- The protocol and transport tests use captures, a fake GATT stack, a fake
  WebHID device and a simulator. Read-only DUSN, identity and voltage reads
  have been observed on physical ILUMA i and mixed kits; settings writes and
  the remaining protocol differences still need physical confirmation (see
  [`Backlog.md`](Backlog.md)). USB battery percentage is a best-effort
  register read and can be unavailable on some models; USB model detection
  depends on the product name and may need the manual picker; diagnosis
  values are decoded the way the CLI does and are marked unverified in the
  UI.

## Commands

The page has no visible prompt, but every device control runs one of these
command lines through `app.run(line)`, and the session log records them. The grammar
is in [`src/console/parse.ts`](src/console/parse.ts), the implementations in
[`src/app/commands.ts`](src/app/commands.ts), and the printed help in
[`src/app/format.ts`](src/app/format.ts).

| Command | What it does | Models |
| --- | --- | --- |
| `battery` | Battery level | all |
| `info` | Model, firmware, product numbers, serial, battery voltage | all |
| `diagnosis` | Puff count, days used, battery voltage | all |
| `lock` / `unlock` | Lock or unlock the device | all known |
| `findmyiqos` | Vibrate until stopped or disconnected | all |
| `brightness [high\|low]` | Show or set LED brightness | all known |
| `vibration [<flag> on\|off ...]` | Set vibration flags: `heating`, `starting`, `puffend`, `terminated`, `charge` | all; `charge` on holder models |
| `smartgesture enable\|disable` | Set Smart Gesture | all but ILUMA ONE |
| `autostart [on\|off\|status]` | Show or set Auto Start | ILUMA i series |
| `flexpuff [enable\|disable\|status]` | Show or set FlexPuff | ILUMA i, i PRIME |
| `flexbattery [performance\|eco\|pause on\|off]` | Show or set FlexBattery | ILUMA i, i PRIME |
| `register <address> <register>` | Read a 10-bit register as raw hex, e.g. `register C0 81` | USB and Bluetooth |
| `device list\|save <label>\|remove <label>` | Manage saved Bluetooth labels | Bluetooth |
| `help`, `version` | Help and version | |

Commands the page needs that a process does not have:

| Command | What it does |
| --- | --- |
| `connect` | Open the Bluetooth device chooser |
| `connect usb` | Open the WebHID device chooser |
| `connect <label>` | Reconnect to a saved Bluetooth device |
| `connect --last` | Reconnect to the most recent Bluetooth device |
| `connect --all` | List every nearby Bluetooth device |
| `demo [model]` | Open a simulated device |
| `model <model>` | Set the model when neither the name nor the DUSN identifies it |
| `refresh` | Read every supported setting again |
| `disconnect`, `exit`, `quit` | Close the connection |
| `lang [code]` | Show the page language, or choose one |
| `clear` | Clear the recorded output |

### Differences from the CLI

- **Both USB and Bluetooth.** IGOOSE has `connect usb` in addition to the
  Bluetooth chooser. The browser picks devices, so there is no address,
  `--model` or `--timeout` option; an unknown model is chosen in the page.
- **Saved labels hold a browser id.** Browsers do not reveal Bluetooth
  addresses, and the id is scoped to this origin. USB devices are not saved
  as labels.
- **No serial number over Bluetooth.** Browsers block that characteristic, so
  `info` shows `hidden by the browser`. Over USB the charger serial register
  is read and shown in Details when the device answers; it is not kept in
  browser storage.
- **Wire handling.** Frames are checked for length and CRC in both directions,
  Bluetooth fragments are 20-byte writes, USB uses HID reports `0x3F`/`0x40`,
  and every write waits for the device. A failed read-back is reported as a
  note rather than hiding a successful write.
- **Diagnosis numbers carry a warning.** `diagnosis` telemetry is decoded the
  way `iqos_cli` 1.0.1 decodes it. Upstream has since stopped attributing
  units to those bytes, so those readings stay marked as unverified. Battery
  voltage uses the documented charger, holder and one-piece registers with a
  plausible-range check, instead of the model-dependent `C0:0x84` life-data
  frame.
- **Simulator in every build.** `demo` opens a simulated device in `pnpm dev`,
  the production build and the deployed site. Some simulator responses are
  invented where no capture exists; those places are documented in
  [`src/transport/simulator.ts`](src/transport/simulator.ts) and tracked in
  [`Backlog.md`](Backlog.md).

## Privacy and security

- **No network.** The built page carries a Content-Security-Policy in a
  `<meta>` tag, written in [`vite.config.ts`](vite.config.ts), with
  `default-src 'none'` and `connect-src 'none'`. Scripts, styles and fonts
  come from the page's own origin; nothing else loads, and `fetch` is blocked
  by the browser. [`tests/deploy.test.ts`](tests/deploy.test.ts) checks the
  policy's directives, and [`e2e/release.spec.ts`](e2e/release.spec.ts)
  checks in a real browser that no request leaves the origin.
- **One third-party library at runtime.**
  [i18next](https://www.i18next.com/) looks up the page's words. It has no
  dependencies of its own and touches neither the network nor the page; a
  test in [`tests/boundaries.test.ts`](tests/boundaries.test.ts) holds
  `package.json` to that one runtime dependency. Everything else in the
  bundle is this repository's code.
- **Little is stored.** `localStorage` holds saved Bluetooth labels and the
  last Bluetooth device (browser-scoped id, advertised name, model) under
  `sphere.devices.v1`, and the language choice under `sphere.locale.v1`.
  Serial numbers, product numbers, usage counters and the session log are
  never written to storage. **Copy session log** copies commands and raw
  frames to the clipboard only when pressed; the frames can contain device
  identifiers, so review a log before sharing it.
- **Nothing a device says becomes markup.** All text reaches the page as text
  nodes; the policy also sets `require-trusted-types-for 'script'`, and the
  source avoids `innerHTML`, `outerHTML` and inline styles. Bluetooth Device
  Information strings and names are stripped of control and format characters
  and capped at 64 characters in [`src/protocol/gatt.ts`](src/protocol/gatt.ts);
  USB register strings keep printable ASCII only and are bounded by the frame
  length in [`src/protocol/registers.ts`](src/protocol/registers.ts).
- **Frames are checked before they are believed.** Length, CRC, response and
  device-error flags are validated on every reply, replies are matched to the
  request that asked for them, and reassembly is bounded. A page can only
  talk to a device the user chose in the browser's own dialog, started by a
  click.

GitHub Pages does not let a site set custom response headers, so the meta
policy is the one the page itself carries. `frame-ancestors` needs a response
header and is not set; the page also sets no inline styles or scripts and
renders device text as text nodes.

## Deploying

Pushing to `main` runs the checks in
[`.github/workflows/ci.yml`](.github/workflows/ci.yml), builds the production
site with [`vite.config.ts`](vite.config.ts), and publishes `dist/` to
GitHub Pages from [`.github/workflows/pages.yml`](.github/workflows/pages.yml).
The workflow asks `configure-pages` to enable the Pages site with the GitHub
Actions source when it is not configured yet. `.node-version` and the
`packageManager` field pin Node.js and pnpm.

The build uses a relative Vite base (`./`), so the same `dist/` works at a
user site root or under a project path such as
`https://<owner>.github.io/<repo>/`. The absolute link-preview addresses in
[`index.html`](index.html) (`og:url` and `og:image`) and
[`tests/deploy.test.ts`](tests/deploy.test.ts) name the repository's Pages
address; change them if you serve a fork at another address. Keep
[`public/social-preview.png`](public/social-preview.png) and
`public/.nojekyll` with the site.

To build the deployable site locally:

```bash
pnpm build
```

`dist/` is the complete static site, simulator included. After a deployment,
check the real site (the environment variable keeps its upstream name,
`SPHERE_URL`):

```bash
SPHERE_URL=https://your.site/ pnpm e2e
```

This runs the production-build tests against the deployed site and adds
[`e2e/live.spec.ts`](e2e/live.spec.ts), which checks that the host adds no
script of its own, serves the scripts under the site's address, and serves a
secure context; plain HTTP redirects to HTTPS. The build needs a secure
origin for USB and Bluetooth.

## Releasing

The version the page shows is the `version` field of
[`package.json`](package.json), read when the site is built. Change it only
through a release:

```bash
npm version patch -m "chore: release v%s"   # or minor, or major
git push --follow-tags
```

`npm version` edits `package.json`, commits it and tags the commit (for
example `v0.1.2`). The tag starts
[`.github/workflows/release.yml`](.github/workflows/release.yml), which
checks that the tag names the version in `package.json`, runs
[`.github/workflows/ci.yml`](.github/workflows/ci.yml), and publishes a GitHub
Release with notes generated from the commits since the last one. Deployment
to the site is separate from the tag: GitHub Pages deploys from `main`.

## How it is built

```text
src/
  protocol/    bytes.ts, dusn.ts, errors.ts, gatt.ts, hid.ts, identity.ts,
               model.ts, registers.ts, scp.ts, settings.ts, vibration.ts
               pure framing, checksums, DUSN, commands, parsers and capability matrix
  transport/   link.ts, session.ts, web-bluetooth.ts, web-hid.ts, simulator.ts
               request/reply matching; the two browser adapters; the built-in simulator
  device/      hardware.ts — reads DUSN registers; iqos.ts — typed operations, same sequences as the crate
  console/     parse.ts — the command grammar the controls speak
  storage/     devices.ts — saved Bluetooth labels and the last device
  app/         app.ts, commands.ts, format.ts, messages.ts, state.ts
               connection lifecycle, command queue, immutable state store
  i18n/        i18n.ts, locales.ts, message.ts, messages/*.ts
               language choice and one dictionary per language; no DOM
  ui/          DOM rendering; reads state, calls app.run(line)
               view.ts, panes.ts, settings-pane.ts, pane-parts.ts, log.ts,
               static.ts, language.ts, dom.ts
               dots.ts — pixel-matrix canvas renderer and stage timer
               deviceSprites.ts — 26 × 34 pixel-art device sprites
               scenes.ts — goose, device, setting and guide scenes
  assets/fonts/  committed OpenMono, Instrument Sans and per-language text faces
tools/fonts/   makes the per-language font files from pinned sources
tests/         Vitest: unit, DOM, protocol, font and repository checks
e2e/           Playwright: production build, live checks, screenshots
docs/          INDEX.md, fonts.md, agent-harness.md
public/        .nojekyll, favicon.svg, font-license.txt, social-preview.png
```

Every device control goes through one path, `app.run(line)`, so each action
has a single implementation. The page-local **Copy session log** action is
handled in `ui/` because it only writes to the clipboard. Nothing above `ui/`
touches the DOM; [`src/main.ts`](src/main.ts) wires the simulator and both
browser transports into the app.

TypeScript and Vite, no framework, with one runtime dependency,
[i18next](https://www.i18next.com/). The production build is plain static
files plus committed fonts served from the page's own origin, and a language's
dictionary and fonts are fetched only when that language is used. See
[`docs/fonts.md`](docs/fonts.md) for how the fonts are cut down and rebuilt;
`pnpm fonts:chars` and `pnpm fonts:build` regenerate them.

The stylesheet's opening comment describes the visual system: black, white
and one red; square edges throughout; OpenMono for names, figures, labels and
sentences. The page sets no inline styles, so `style-src 'self'` holds.

## Verification

```bash
pnpm typecheck   # strict TypeScript
pnpm test        # unit and DOM tests (Vitest)
pnpm coverage    # the same, with coverage thresholds
pnpm e2e         # Playwright, in a real browser
pnpm check       # all of the above, in that order
pnpm fonts:test  # Python tests for the font build tool
```

`pnpm e2e` builds `dist/`, serves it with `pnpm preview` on port 4173, and
runs Playwright's Chromium against it. Install Chromium once with
`pnpm exec playwright install chromium`, or use an installed Chrome with
`PW_CHANNEL=chrome pnpm e2e`. With `SPHERE_URL` set, the tests run against an
already deployed site instead; see [Deploying](#deploying).

GitHub Actions runs `pnpm check` on every push to `main` and on every pull
request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)); the Pages
and release workflows wait for it. What the tests establish:

- Every command frame passes its own CRC and length check; constants match
  the `iqos` crate or the official app's captures. Where they disagree
  (FlexPuff, Smart Gesture, lock confirmation and firmware), the tests pin
  the CRC-valid frames IGOOSE uses and the disagreement is tracked in
  `Backlog.md`; response parsers accept captured frames and reject malformed
  ones.
- SCP sessions match replies to requests, survive fragmented, corrupt,
  unsolicited and missing replies, and never interleave requests.
- HID framing matches the official app's report vectors: atomic 31/63-byte
  reports, segmented `0x40` round-trips, malformed report rejection, register
  reads, USB battery fallbacks and a fake WebHID device flow.
- The Web Bluetooth adapter is driven through a fake GATT stack: chooser
  filters, reconnection, the blocked serial number and dropped links.
- Every picture is a pure function of position and time; each model draws
  differently and each guide follows its setting.
- In a real browser, on desktop and phone viewports: the security policy
  holds, no request leaves the origin, stored or typed text is never rendered
  as markup, and the device flows run by mouse and keyboard.
- Every language has every message with the same parameters, and its fonts
  hold every character it uses; in a real browser each language fits a 320px
  screen and changing language keeps the device connected.
- Repository checks hold the landing matrix to
  [`src/protocol/model.ts`](src/protocol/model.ts), the fork credit and font
  licence list in place, the GitHub Pages workflow and link previews in
  step, and all documentation links and named paths valid.

The guides describe the settings as IQOS's published help describes them
(session counts, the eight-minute pause, up to four extra puffs). Those
details can differ by model and market.

## Browser support

| Browser | USB (WebHID) | Bluetooth (Web Bluetooth) |
| --- | --- | --- |
| Chrome, Edge, Opera on Windows, macOS, Linux, ChromeOS | yes | yes |
| Chrome, Edge, Opera on Android | no | yes |
| [Bluefy](https://apps.apple.com/app/id1492822055) on iOS/iPadOS | no | yes |
| Firefox, Safari and other browsers on iOS/iPadOS | no | no |

Safari has no Web Bluetooth, and nearly every browser on iOS/iPadOS runs on
Safari's engine; Bluefy adds Web Bluetooth itself, and IQOS's own support
sends iPhone users to it for the IQOS web app. WebHID is a desktop Chromium
feature. On Linux, Chrome needs BlueZ 5.41+ for Bluetooth, and the HID
interface must be readable by the browser process (a udev rule for vendor
`2759` may be needed if the device is not openable).

## License and credits

IGOOSE is free software under the [GNU General Public License v3.0](LICENSE).
It is a visual fork of [Sphere](https://github.com/SIDECHANNEL1/Sphere), which
is also GPL-3.0. Its protocol layer is a port of the GPL-3.0
[`iqos`](https://github.com/V-VX/iqos) crate, and its command set follows
[`iqos_cli`](https://github.com/V-VX/iqos_cli).

OpenMono is the main typeface, by [Anomaly](https://github.com/anomalyco/openmono)
and built on Iosevka. Instrument Sans and the per-language Sphere Text faces
are used as described in [`docs/fonts.md`](docs/fonts.md); all fonts are under
the SIL Open Font License 1.1. Their files and source
links are listed in [`public/font-license.txt`](public/font-license.txt),
which ships with the site and is linked from the page footer.

The pixel-art goose and device drawings are IGOOSE's own, based on official
IQOS product images. IGOOSE is not affiliated with or endorsed by Philip
Morris International. IQOS and ILUMA are their trademarks.
