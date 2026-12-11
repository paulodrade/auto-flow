# Chrome Web Store listing: Auto Flow

Material for the Chrome Web Store Developer Dashboard. It describes the extension as of Part 2 of
[the roadmap](../roadmap.md) (1.5.50 and later). The privacy policy it links to is
[docs/privacy.md](../privacy.md).

## Before publishing

Part 2 is merged, so these claims hold for the code on `main`. Check each one again against the build
you upload; if any is false there, either fix it or edit the text that relies on it.

- [x] **Encrypted fill values.** The first time a value is saved, an 8-character key is generated with no
      prompt; every fill value is encrypted (AES-GCM) before it is stored, with a key derived from it and
      kept only in `chrome.storage.local` (`src/vault.js`). Nothing plain is written once the key exists.
- [x] **Auto-run is off by default.** A new flow is created with `disabled: true` (`newDraft` in
      `src/popup/components/flows/UrlFlows.tsx`).
- [x] **No access to all sites.** `manifest.json` has no `host_permissions` and no `content_scripts`;
      `optional_host_permissions` is `*://*/*`, requested per site when Auto-run is turned on or from the site access notice, and
      the auto-run script is registered per granted site with `chrome.scripting.registerContentScripts`.
- [x] **`activeTab` is in `permissions`.**
- [x] **No password or login wording.** The value masking by selector, the README and the UI texts
      no longer mention passwords or logins; values are just values.
- [x] **Existing users migrated**: the update gives back the old all-sites access once; flows keep
      Auto-run on and a notice asks for their sites in one click; plain values are encrypted by the next
      save or on unlock.
- [ ] **Version bumped** in `manifest.json` and the zip built from that commit.
- [ ] **Checked by hand on a real Chrome** (the per-site prompt can't be automated headless): the
      manual checklist in the Part 2 report, in particular the Auto-run switch's prompt from the side panel and the popup.

Also confirm before writing anything about the optional local app in the listing: `native/install.sh`
allows only the extension IDs derived from an unpacked folder, so it does not cover the Web Store ID
yet. The listing below mentions the local app only as optional and points to the README.

## Store listing

**Name:** Auto Flow

**Short description** (summary, max 132 characters; 102 used):

> Records clicks and typed values on a page, then plays them back with one click or when the page loads.

**Category:** Workflow & Planning (alternative: Tools).

**Language:** English.

**Detailed description:**

> Auto Flow saves the repetitive steps you do on the pages you visit often and replays them for you:
> dismissing a cookie banner, opening the same menu, filling the same fields with the same values.
>
> FLOWS
> A flow is a list of steps saved for one page. Each step either clicks an element or fills a field
> with a value, and finds its element with a CSS selector. A page can have several flows, run top to
> bottom; drag to reorder them.
>
> RECORD, TARGET, EDIT
> • Record: do the steps yourself; each click becomes a click step and each edited field a fill step.
> • Target: pick a step's element by clicking it on the page.
> • Edit any step's selector, value and delay by hand.
>
> PLAY OR AUTO-RUN
> • Play runs a flow right away, with an on-page bar showing each step, Pause and Stop. If an element
>   never shows up, the run pauses on that step and offers to open the flow to fix it.
> • Auto-run is off by default. Turn it on for a flow and Chrome asks you to allow Auto Flow on that
>   one site; from then on the flow runs by itself when the page loads, a limited number of times in a
>   row so it never loops.
> • "Pause all auto-runs" stops every auto-run at once.
>
> YOUR DATA STAYS WITH YOU
> • Flows are stored in your Chrome profile (and synced by Chrome to your other devices if Chrome sync
>   is on). Nothing is sent to the developer or to anyone else; there are no analytics.
> • Fill values are encrypted with a key Auto Flow makes for you. The key stays in this Chrome
>   profile; another profile or device asks for it once.
> • Auto Flow has no access to any site until you turn on Auto-run there.
> • Export saves all your flows to one file encrypted with a passphrase; Import adds flows from such a
>   file without changing the ones you have.
>
> Optional: a local app (see the project README) lets several Chrome profiles on one computer share
> the same flows.
>
> Open source (MIT): https://github.com/paulodrade/auto-flow

**Single purpose** (Dashboard: Privacy practices → Single purpose description):

> Auto Flow records and replays sequences of clicks and field fills on web pages the user chooses,
> either on demand or automatically when that page loads.

## Permission justifications

One paragraph per permission, as the Privacy practices tab asks for them.

**storage**

> Stores the user's flows (page address, CSS selectors, step delays and the values to fill) in
> chrome.storage.sync so they follow the user's Chrome profile, and the settings, "Pause all
> auto-runs" state, the encryption key and small UI state in chrome.storage.local and
> chrome.storage.session. Nothing stored is sent anywhere by the extension.

**scripting**

> Injects the extension's own bundled scripts into the page the user is working on: the player that
> clicks and fills the flow's steps, the recorder that turns the user's clicks and edits into steps,
> and the element picker. It also registers the auto-run content script only for the sites where the
> user turned Auto-run on and granted access. No remote code is loaded or executed.

**activeTab**

> When the user opens Auto Flow (side panel or popup) on a page, the extension needs temporary access to that tab to play a
> flow, record steps or pick an element there. activeTab gives this access only after the user's
> click, only for that tab, instead of asking for access to all sites.

**sidePanel**

> Clicking the toolbar icon opens the user's flows for the current tab in Chrome's side panel, so they
> can edit and run them while seeing the page (Settings can switch it to a popup). No site access.

**contextMenus**

> Adds one item, "Manage all records", to the right-click menu of the toolbar icon. It opens the page
> where the user sees and edits all saved flows. No menu items are added to web pages.

**Host permissions (optional, per site)**

> No site access is granted at install. The extension requests access only to the sites of
> the user's saved flows: when the user turns on Auto-run for a flow, so it can run by itself when
> the page loads, or when the user clicks "Allow access" in a notice that names those sites, which
> lets flows run there without clicking the icon. If the user declines, Auto-run stays off and
> flows only run with Play. Access to a site is released when its last flow is deleted.

**nativeMessaging (optional)**

> Requested only when the user turns on "Share flows between profiles" in Settings. The extension then
> exchanges the user's flows with a small local app the user installed on their own computer, which
> keeps them in one file shared by the Chrome profiles on that computer. The local app makes no
> network connections. Turning the setting off removes the permission.

**Remote code:** No, I am not using remote code. All JavaScript is packaged in the extension.

## Privacy practices form

### Data usage: what to tick

The form asks which user data the extension *collects*. The Chrome Web Store user data policy treats
data as collected when it is transmitted off the user's device to the developer or a third party.
Auto Flow never transmits anything itself: it has no server, makes no network requests (a search of
`src/` for `fetch(`, `XMLHttpRequest`, `WebSocket` and `sendBeacon` finds nothing), and the only data
it keeps is what the user typed or picked:

| Data the extension handles | Where it lives | Leaves the device? |
| --- | --- | --- |
| Page addresses of saved flows (origin + path, no query or hash) | `chrome.storage.sync` | Only via Chrome sync to the user's own Google account, if the user has it on |
| CSS selectors and delays of steps | `chrome.storage.sync` | Same as above |
| Values for fill steps (encrypted) | `chrome.storage.sync` | Same as above, as ciphertext |
| Encryption key (the generated key and the key derived from it) | `chrome.storage.local` | Never |
| Settings, "Pause all", UI state | `chrome.storage.local` / `.session` | Never |
| Flows when the optional local app is on | a file on the user's computer | Never |

Recommended answers:

- **Categories:** none ticked. No data is collected by the developer: the extension stores what the
  user enters in the user's own browser profile, and Chrome sync is a browser feature under the user's
  control, not a transfer to the developer.
- If a reviewer questions this, the most defensible categories to tick are **Website content**
  (selectors and fill values relate to pages the user visits) and **Web history** (the addresses of
  pages with saved flows), each with the note "stored locally in the user's browser only, never sent
  to the developer". Do not tick Authentication information: the extension has no login feature and
  treats values as plain user input.

### Certifications (tick all three)

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/paulodrade/auto-flow/blob/main/docs/privacy.md

## Screenshots

Five screenshots at 1280×800 (PNG, no alpha needed), taken in a clean profile on a neutral demo page
(for example a local test page with a cookie banner and a simple form; no real accounts, no personal
data). Show the side panel next to the page at 1:1.

| # | What it shows | Caption |
| --- | --- | --- |
| 1 | The side panel open on a demo page, one flow expanded with three steps (click the cookie banner's Accept, fill a search field, click a button) | Save the clicks and typed values you repeat on a page |
| 2 | A Play run in progress: the on-page player bar at the top with the step list, current step highlighted, Pause and Stop | Play a flow and watch each step run |
| 3 | Record mode on the demo page: the recording bar visible while the user fills a field | Record steps by just doing them |
| 4 | Turning on Auto-run: Chrome's permission prompt for this one site next to the flow's Auto-run switch | Auto-run only where you allow it, one site at a time |
| 5 | The records page (Manage all records) listing flows for several demo pages, with the encrypted Export dialog | All your flows in one place, values encrypted |

**Small promo tile (440×280):** the extension icon on the left; on the right three stacked step chips
("Click #accept", "Fill #search", "Click Submit") joined by a thin line ending in a play triangle;
title "Auto Flow" and the tagline "Your repeated clicks, on replay". Plain background in the icon's
main color, no screenshot inside the tile (it is too small to read).

## Release checklist

1. [ ] Chrome Web Store developer account registered with a Google account that has 2-Step
       Verification on (required to publish).
2. [ ] One-time US$5 registration fee paid.
3. [ ] Trader / non-trader declaration made in the account settings (non-trader if this is a
       personal, non-commercial project; a trader must also give an address and contact details
       that are shown publicly).
4. [ ] Every item in [Before publishing](#before-publishing) is checked.
5. [ ] `docs/privacy.md` is on `main`, and the policy URL opens publicly.
6. [ ] `npm test` and `npm run typecheck` pass.
7. [ ] `npm run package` writes `auto-flow.zip` (stop `npm run watch` first); its content check passes.
8. [ ] The zip tested on a clean Chrome profile: unzip, Load unpacked, then check Record, Target,
       Play, Auto-run's site prompt, the encryption key on a second profile, Export/Import, and that no
       site access is listed in the extension's details before any is allowed.
9. [ ] Store listing, Privacy practices (single purpose, permission justifications, data usage,
       certifications, policy URL) and Distribution (visibility, regions) filled from this file.
10. [ ] Five screenshots and the small promo tile uploaded; icon 128×128 from `images/icon-128.png`.
11. [ ] Submitted for review. After it is published, replace "Coming soon" in the README with the
        store link.
