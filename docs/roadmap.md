# Auto Flow: roadmap

The order the work is done in. Part 1 applies the refactor from
[refactor-plan.md](refactor-plan.md) as amended by [refactor-review-codex.md](refactor-review-codex.md)
and the decisions below. Part 2 adds the features decided after it.
Each step ends with tests green, a version bump in `manifest.json` and a commit.

## Decisions (2026-12-08)

- **Types:** the React UI (`src/popup/`) moves to TypeScript (TSX) as each component is touched.
  The shared classic scripts (`records-data.js`, `match.js`, `store.js`, content scripts, service
  worker) stay JavaScript, type-checked with JSDoc. One set of model types serves both.
- **Content scripts stay raw** (no bundling). Lazy auto-run through the service worker is
  deferred until measured. No records cache in the service worker.
- **Design system:** keep Mantine's default spacing scale and add app tokens next to it. Keep
  `Paper` for the flow cards (`Card` sets `overflow: hidden` and breaks the sticky header).
  Spacing between siblings is always `gap` on the parent. Record uses its own darker red; `danger`
  is only for destructive actions.
- **Renames:** `FlowPanel` becomes `FlowCard` after the split. `service_worker.js` and the
  existing globals keep their names for this release.
- **Tests:** no DOM library. The on-page overlay is checked in real Chrome. Host checks use a
  temp `HOME` with synthetic records.
- **Never** read or write the real data in `~/.config/auto-flow/` during development.

## Part 1: refactor and fixes

**Status: done (2026-12-09).** One commit per step, listed under each one.

1. **Safety net:** `npm test` runs every test; `native/test-host.mjs` spawns `process.execPath`;
   add storage-compatibility, manifest-paths and service-worker routing tests.
   *Done: `5135f70`.*
2. **Package:** `npm run package` builds the Web Store zip; test the unzipped artifact.
   *Done: `fc4297b`.*
3. **Dead code:** delete `styles/bootstrap.min.css`, unused classes and service-worker log noise;
   fix stale comments. *Done: `9f980f6`.*
4. **Correctness fixes found in review:**
   - Import merges by whole flow (an existing flow is kept untouched), validates the decrypted
     shape, bounds the file size and KDF iterations, and counts what was actually added.
   - Picker and recorder save through the same serialized write path as the UI.
   - Record clears the existing steps only after the recorder was injected successfully.
   - A failed native-host write no longer falls back to sync silently: the error is reported.
   - The service worker validates the sender and payload of storage messages.

   *Done: `ba0b569`.*
5. **Type infrastructure:** `tsconfig.json`, `types/` (model, messages, globals), `typescript`,
   `@types/chrome`, `@types/node`; `npm run typecheck`. *Done: `d682778`.*
6. **Shared pure helpers** (`lib/steps`, `lib/reorder`, `lib/text`, shared default settings) with tests.
   *Done: `89b13c1`.*
7. **Theme:** `theme.ts` with colors (incl. the Record red), app spacing tokens, default props for
   Button/ActionIcon/Tooltip, icon sizes; replace inline styles; `StatusLine`, `EmptyState`, `Notice`.
   *Done: `a55c13e`.*
8. **UI primitives and hooks:** `useConfirm`, `useRecords`, `useChromeStorage`, `useTimedMessage`,
   `useHostStatus`, `usePlaying`, `lib/tab`; DOM lookups by `data-*` instead of class names.
   *Done: `4e26cf9`.*
9. **Drag and drop:** one `useDragReorder` hook for flows and steps (persistence stays with callers).
   *Done: `daf5dbb`.*
10. **Split the big components** into `pages/` and `components/flows/` in TSX, with `useFlowEditor`
    keeping the autosave semantics (revision, urgent, pending flush). `FlowPanel` → `FlowCard`.
    *Done: `b2527e8`.*
11. **Shared on-page overlay:** `src/overlay.js` for the toast, icon buttons, clock and step rows used
    by the player, recorder and picker. *Done: `2c2d886` (1.5.40). `count()` moved into `selector.js`;
    Record no longer injects `script.js`; an old `script.js` left in a tab keeps its own bar.*
12. **Accessibility:** expand button with `aria-expanded`, keyboard reorder, visible focus in the
    overlay, live feedback, `prefers-reduced-motion`. *Done: `33ac41d` (1.5.41). Keyboard reorder is
    Alt+ArrowUp / Alt+ArrowDown on a focused grip, announced in a live region.*
13. **Performance (measured):** per-component Mantine CSS, parallel popup start-up reads, memoized
    cards, one records read per URL modal. *Done: `2db35b2` (1.5.45). CSS 201 KB → 105 KB
    (gzip 29.8 → 14.0 KB); JS unchanged (~415 KB). Lazy auto-run and a worker cache stay deferred.*
14. **Naming and comments:** glossary renames in code ("rule" → "step"), JSDoc props, file headers.
    *Done: `66258d5` (1.5.46). Visible: "Add auto flow" → "Add flow", "Remove rule" → "Remove step".*

**Commit:** the milestone is "refactor: complete Part 1 of the roadmap" (plus one commit per step).

## Part 2: features

1. **Encrypted fill values with per-profile unlock.**
   - Every fill value is encrypted (AES-GCM) before it is stored. The key is derived from an
     unlock phrase and kept only in `chrome.storage.local` (never synced). A small encrypted
     check value is synced so a phrase can be verified.
   - First use: the user sets the phrase. On another synced profile or computer the flows arrive
     locked until the phrase is entered once there.
   - While locked: a bar with a lock icon, the phrase field and Unlock in the popup and the records
     page; flows with fill steps show a lock and their fields and Play are disabled; auto-run skips
     them entirely (flows with only clicks run normally).
   - No wording about passwords or logins anywhere: values are just values.
   - Existing plain values are migrated on the first unlock. Export/Import v1 files still import.
2. **Auto-run off by default; per-site permission when turned on.**
   - Remove `*://*/*` from `host_permissions` and `content_scripts`; declare optional host
     permissions. Turning on a flow's auto-run (a click) calls `chrome.permissions.request` for
     that site; denied → the switch goes back off. Auto-run scripts are registered per granted
     site with `chrome.scripting.registerContentScripts`.
   - Play, Record, Target and editing work without it (clicking the icon grants `activeTab`).
   - Import asks once for the sites of imported flows with auto-run on. Deleting a URL releases
     its permission when no other flow needs it. Existing users keep working (migration).
3. **Record button in a darker red** (theme color, distinct from `danger`).

## Ideas (not scheduled)

- **Flows across several pages and sites:** one flow whose steps continue after a navigation,
  with the service worker keeping the run state and a single toast that carries over from page
  to page. Today each page runs its own flows, and chaining works through auto-run on each site.
