# Auto Flow privacy policy

Last updated: 2026-12-09

Auto Flow is a Chrome extension that saves click and fill steps for web pages and plays them back.
This policy explains what it stores and where. In short: everything stays in your browser and on
your computer, and nothing is sent to the developer or to anyone else.

## What is stored

Auto Flow stores only what you create in it:

- **Flows**: the address of each page you save a flow for (without the part after `?` or `#`), the
  steps' CSS selectors and delays, and the values for fill steps.
- **Settings and state**: your settings (default delay, max attempts, step timeout), whether
  auto-runs are paused, and small interface state.
- **Encryption key**: a random 8-character key Auto Flow makes for each Chrome profile when it is
  installed, and the key derived from it, used to encrypt and decrypt fill values. A key entered from
  another profile replaces it; the previous one is kept, only to read values still encrypted with it.

## Where it is stored

- **In this Chrome profile.** Flows are kept in Chrome's extension sync storage; settings and state
  in the profile's local storage. Fill values are encrypted before they are stored. The encryption key
  is made when Auto Flow is installed and kept only in this profile's local storage, never synced. The
  stored flows hold, for each key in use, a verifier (a random salt and a check value) that lets a
  profile tell whether a key typed into it is the right one; it does not reveal the key.
- **In your Google account, if Chrome sync is on.** Chrome itself syncs the extension's sync storage
  to your other devices signed in to the same account. This is handled by Chrome under your sync
  settings; Auto Flow does not run or control it. Synced fill values stay encrypted: on another device
  they stay locked until the key they were encrypted with (shown in Settings) is entered there.
- **In a file on your computer, only if you use the optional local app.** When "Share flows between
  profiles" is on, flows are kept in one file on your computer (`~/.config/auto-flow/rules.json` on
  Linux) so every Chrome profile there can use them. The local app makes no network connections.
- **In export files you create.** Export writes your flows to a file you choose, encrypted with a
  passphrase you set.

## What is not collected

- Auto Flow has no server. It sends nothing to the developer or to any third party.
- There are no analytics, no tracking, no ads, and no remote code.
- It does not read pages you have not set it to act on. It only has access to a site with
  saved flows after you allow it (when turning on Auto-run, or from the notice that offers it), or
  to the open tab when you use the extension on it. A site's access is given back when you delete
  its last flow.
- Your data is not sold, shared or used for anything other than running your flows.

## Deleting your data

- Delete a flow or a page's flows in the extension, or remove the extension from Chrome
  (`chrome://extensions` → Remove), which deletes everything it stored in this profile.
- Data already synced to your Google account is removed when the extension's storage is cleared on a
  synced device, or when you reset Chrome sync.
- If you used the optional local app, delete `~/.config/auto-flow/rules.json` and the host manifest
  as described in the project README.
- Export files are ordinary files you can delete.

## Changes

Changes to this policy are made in this file; its history is public in the repository.

## Contact

Questions or requests: open an issue at https://github.com/paulodrade/auto-flow/issues
