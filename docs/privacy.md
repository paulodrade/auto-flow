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
- **Unlock key**: a key derived from the unlock phrase you choose, used to encrypt and decrypt fill
  values.

## Where it is stored

- **In this Chrome profile.** Flows are kept in Chrome's extension sync storage; settings and state
  in the profile's local storage. Once you set an unlock phrase (Auto Flow asks the first time you save a
  value), fill values are encrypted before they are stored, and the unlock key is kept only in this
  profile's local storage, never synced. Values saved before you set the phrase are encrypted when you set
  it.
- **In your Google account, if Chrome sync is on.** Chrome itself syncs the extension's sync storage
  to your other devices signed in to the same account. This is handled by Chrome under your sync
  settings; Auto Flow does not run or control it. Synced fill values stay encrypted and need the
  unlock phrase on each device.
- **In a file on your computer, only if you use the optional local app.** When "Share flows between
  profiles" is on, flows are kept in one file on your computer (`~/.config/auto-flow/rules.json` on
  Linux) so every Chrome profile there can use them. The local app makes no network connections.
- **In export files you create.** Export writes your flows to a file you choose, encrypted with a
  passphrase you set.

## What is not collected

- Auto Flow has no server. It sends nothing to the developer or to any third party.
- There are no analytics, no tracking, no ads, and no remote code.
- It does not read pages you have not set it to act on. It only has access to a site after you turn
  on Auto-run for a flow there and allow it, or for the open tab when you use the extension on
  it.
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
