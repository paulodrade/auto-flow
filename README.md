<p align="center">
  <img src="docs/assets/banner.svg" width="100%" alt="Auto Flow — Chrome extension">
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Chrome%20extension-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome extension, Manifest V3">
  <img src="https://img.shields.io/badge/Chrome%20Web%20Store-coming%20soon-lightgrey" alt="Chrome Web Store: coming soon">
</p>

A Chrome extension that records and plays back click and fill steps on the pages you visit often:
buttons you always press, banners you always close, fields you always fill, any repetitive sequence
of clicks and typed values.

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/popup.png" width="100%" alt="The popup on a cart page with three flows, one open with its fill and click steps">
      <p align="center"><sub><b>Popup</b>: the flows of the page you're on, with their steps</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/player.png" width="100%" alt="The on-page player bar playing a flow step by step on a demo shop page">
      <p align="center"><sub><b>Player bar</b>: each step with its delay, Pause and Stop</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/recorder.png" width="100%" alt="The recorder bar listing the clicks and fills recorded so far">
      <p align="center"><sub><b>Record</b>: clicks and typed values become steps as you go</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/records.png" width="100%" alt="The All records page listing every page that has flows">
      <p align="center"><sub><b>All records</b>: every page with flows, in one list</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/assets/screenshots/settings.png" width="70%" alt="The Settings page with the default delay, max attempts, step timeout and profile sharing">
      <p align="center"><sub><b>Settings</b>: defaults for new steps and sharing between Chrome profiles</sub></p>
    </td>
  </tr>
</table>

## Features

- **Flows**: a flow is a list of steps saved for a page. Each step either clicks an element or fills a
  field with a value, and finds its element with a CSS selector. A step waits its delay after the previous
  one (the first counts from page load), then waits for its element and acts. A page can have several
  flows, which run top to bottom (the order can be changed by dragging, or with Alt+Arrow Up/Down on a focused grip).
- **Auto-run vs Play**: a flow with Auto-run on runs by itself when its page loads, at most "max attempts"
  times in a row in one tab, so a login that keeps failing doesn't loop. Play runs the page's Auto-run flows,
  or a single flow, right away.
- **Record**: replaces a flow's steps with what you do on the page. Each click becomes a click step and
  each edited field a fill step with its final value. Stop with the bar's button or Esc.
- **Target**: the target icon next to a step's selector lets you pick the element by clicking it on the
  page. A selector must match exactly one element.
- **On-page player bar**: a run started with Play shows a bar at the top of the page with the step list,
  Pause/Resume and Stop (Esc also stops). While it plays, clicks on the page are blocked. If a step's
  element never shows up, the run pauses on that step and offers "Open flow to fix". On page load
  (Auto-run) there is no bar: a missing element is skipped after the step timeout.
- **Pause all**: "Pause all auto-runs" in the ⋮ menu stops every flow from running on page load, on every
  site, in this Chrome profile. Play still works. Resume from the same menu or the yellow notice.
- **Settings**: defaults for new steps' delay (100 ms), max attempts per site (3) and step timeout
  (10 s). A site can override max attempts.
- **Encrypted Export / Import**: Export saves every flow to one `.json` file encrypted with AES-GCM
  (256-bit) under a key derived from your passphrase (PBKDF2-SHA-256, 600,000 iterations). Without the
  passphrase the file can't be opened or recovered. Import only adds: flows in the file that aren't saved yet
  are added whole, and a flow already saved (same page and flow) is kept exactly as it is. Files over 5 MB,
  or that don't hold Auto Flow records, are refused.
- Values of fill steps whose selector looks like a password field (`pass`, `senha`, `pwd`) are masked in the editor.

### URL matching

From `src/match.js`:

- A flow belongs to one page: its origin + path, without the query (`?…`) or hash (`#…`). Trailing slashes
  are ignored.
- A flow made in the popup is saved for the open page and runs only on that exact page, so it can't click
  buttons on unrelated pages of the same site.
- A saved address containing `*` (e.g. in imported records) is a wildcard: each `*` matches any text,
  slashes included. `https://example.com/app/*` covers every page under `/app/`. Those flows also show in
  the popup of every page they match.

## Installation

### Chrome Web Store

Coming soon. <!-- TODO: add the Chrome Web Store link once published -->

### Unpacked (development)

Requires Node.js and npm.

```sh
npm install
npm run build        # builds the popup/options UI into ui/
# or: npm run watch  # rebuilds on every change
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select this folder
(the repository root, the one with `manifest.json`).

## Share flows between Chrome profiles (optional local app)

By default, flows live in each profile's `chrome.storage.sync`. The optional local app is a
[native messaging host](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
(`native/host.mjs`) that keeps the flows in one JSON file shared by every Chrome profile on the computer:

- Data file: `~/.config/auto-flow/rules.json` (under your home folder on every OS), written atomically (temp file + rename).
- **Values are stored unencrypted** in that file (and in the profile's storage), including any value a
  fill step types, such as a password.
- The first time a profile reaches the host, it merges its own `chrome.storage.sync` flows into the file
  (add-only, nothing in the file is changed or removed). `chrome.storage.sync` is never cleared and stays
  the fallback: if the host is missing, the extension reads and writes the profile's storage. Once a profile
  has reached the host, a failed read still falls back, but a failed save shows an error instead of going
  to the profile's storage, where the shared file would hide it.
- The host only answers `ping`, `get`, `set` and `merge` over stdin/stdout; it opens no network connection.

### Requirements

- Node.js, on Linux, macOS or Windows (it runs both the installer and the host). No other tools are needed.
- On Windows, [Git for Windows](https://gitforwindows.org) only if you want to run `native/install.sh`
  from Git Bash; `node native\install.mjs` works from PowerShell or cmd without it.
- Google Chrome or Chromium.

### Install

1. Get the code (the extension is loaded unpacked from this folder, or installed from the Web Store):

   ```sh
   git clone https://github.com/paulodrade/auto-flow.git
   # or
   gh repo clone paulodrade/auto-flow
   cd auto-flow
   ```

2. Register the host. Every option works the same on every OS:

   - **Linux / macOS:** `native/install.sh`
   - **Windows, Git Bash:** `./native/install.sh`
   - **Windows, PowerShell or cmd:** `node native\install.mjs`

   The installer allows the extension ID derived from this folder's path, the IDs of the unpacked
   copies it finds in your Chrome profiles, and any ID given with `--id`. For the Chrome Web Store build,
   pass its ID (shown on the extension's card in `chrome://extensions`, with Developer mode on):

   ```sh
   native/install.sh --id <extension id>
   ```

   Where it registers the host:

   | OS | Where |
   | --- | --- |
   | Linux | `~/.config/google-chrome/NativeMessagingHosts/com.autoflow.rules.json` and `~/.config/chromium/…` |
   | macOS | `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.autoflow.rules.json` and `…/Chromium/…` |
   | Windows | `native\com.autoflow.rules.json`, pointed to by `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.autoflow.rules` and `HKCU\Software\Chromium\NativeMessagingHosts\com.autoflow.rules` |

   On Linux and macOS a browser whose folder doesn't exist is skipped. A Chrome started with
   `--user-data-dir` needs that folder passed as an argument, e.g. `native/install.sh ~/chrome-test`
   (on Windows the registry covers every user-data-dir, so extra folders are only searched for IDs).
   It also writes `native/node-path` (and on Windows `native/host.bat`), so Chrome can start the host
   with its bare environment. `--dry-run` prints all of this without writing anything. Safe to run again;
   run it again after moving the folder or updating Node.

3. Restart Chrome.
4. In the extension, open **Settings → Share flows between profiles** and turn on the switch. This asks
   for the optional `nativeMessaging` permission.
5. Click **Test again**: it should read "Local app installed". The About page shows the storage in use.

Turning the switch off removes the permission; that profile goes back to its own storage. The next time
it is turned on, the profile's flows are merged into the file again.

The shared data file is `.config/auto-flow/rules.json` in your home folder on every OS
(`C:\Users\<you>\.config\auto-flow\rules.json` on Windows).

### Uninstall

1. Turn off **Share flows between profiles** in Settings (in every profile that uses it).
2. Remove the host registration (manifests, and on Windows the registry keys), passing the same extra
   user-data-dirs you installed into:

   - **Linux / macOS:** `native/install.sh --uninstall`
   - **Windows, Git Bash:** `./native/install.sh --uninstall`
   - **Windows, PowerShell or cmd:** `node native\install.mjs --uninstall`

3. The shared data file is left in place and the uninstaller prints where it is. Delete it yourself if you
   don't need it (export your flows first if you want to keep them).

### Status

- Tested on Linux; macOS and Windows not yet tested on real machines.
- On Windows the ID derived from the folder's path follows Chromium's rule (UTF-16 path, upper-case drive
  letter) but is untested; if Test again fails there, pass the ID shown in `chrome://extensions` with `--id`.
- The Chrome Web Store ID is not built in yet: until it is, the store build needs `--id`.

## Development

### Project structure

```
manifest.json          MV3 manifest (content scripts, service worker, popup/options page)
src/
  match.js             URL → page key and wildcard matching
  records-data.js      Pure record transforms (flows, migration, add-only merge); shared with the host
  store.js             Storage wrapper: native host when available, chrome.storage.sync otherwise
  overlay.js           On-page toast, bar, buttons and step rows shared by the player, recorder and picker
  selector.js          Counts a selector's matches and builds a unique CSS selector for an element
  script.js            The runner: plays steps (manual runs show the step list under the bar)
  autorun.js           Content script: runs the page's Auto-run flows on load
  recorder.js          Record mode
  picker.js            Target (element picker)
  service_worker.js    Relays storage for content scripts, Play state, "Open flow to fix", context menu
  popup/               React + Mantine UI in TSX (popup and the full records page), built by Vite into ui/
    pages/             Popup, All records, Settings, Help, About
    components/        Shared UI; flows/ holds the flows screen (UrlFlows, FlowCard, StepRow…)
    hooks/             useFlowEditor (editing and autosave), useDragReorder, storage and records hooks
    lib/               Records, settings, tab actions, storage keys, pure helpers, crypto (export format)
native/
  host.mjs             Native messaging host (shared rules file)
  host.sh              Launcher Chrome runs on Linux/macOS (Windows gets a generated host.bat)
  install.mjs          Registers the host with Chrome/Chromium on Linux, macOS and Windows
  install.sh           Checks for node and runs install.mjs
  test-host.mjs        Host self-test
test/                  Node tests: records/store, storage compatibility, worker routing, manifest paths, export crypto, installer
images/                Icons
ui/                    Build output (git-ignored)
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the popup/options UI into `ui/` |
| `npm run watch` | Same, rebuilding on change |
| `npm test` | Every test in `test/` plus the native host self-test |
| `npm run package` | Builds and writes `auto-flow.zip` for the Chrome Web Store, then checks its contents (stop `npm run watch` first: Vite allows one build at a time) |

### Tests

```sh
node --test "test/*.test.mjs"   # records, storage compatibility, worker, manifest paths, export encryption
node native/test-host.mjs       # runs the host against a throwaway HOME (never touches ~/.config/auto-flow)
```

### Reloading

- UI changes (`src/popup/`): rebuild (or keep `npm run watch` running), then reopen the popup.
- Content scripts, service worker or `manifest.json`: click the reload icon on the extension's card in
  `chrome://extensions`, then reload the pages you test on.
- Keep the unpacked folder at the same path: the extension ID is derived from it, and the native host's
  manifest allows only the IDs it was installed with.

## Privacy

Everything stays on your computer and in your browser profile. Flows are kept in `chrome.storage.sync`
(or in the local app's file when sharing is on); Pause all, settings and UI state in `chrome.storage.local`
/ `chrome.storage.session`. Auto Flow sends nothing to any server of its own.

Note that `chrome.storage.sync` is synced by Chrome itself to your Google account when Chrome sync is on.
Values, including typed passwords, are stored unencrypted; only Export files are encrypted.

A search of `src/` for `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` and `http(s)://` URLs finds
no network calls. The only URLs are the SVG namespace, a placeholder GitHub link on the Settings/About
pages, and an example in the records page's help text.

## License

MIT — see [LICENSE](LICENSE).
