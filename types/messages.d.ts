// The messages between the extension's parts. Global declarations, like model.d.ts.

/** A content script's storage request (store.js), answered with StoreReply. */
type StoreRequest =
    | { op: "get"; keys?: string | string[] | null }        // data: Records
    | { op: "set"; obj: RecordsPatch }                      // data: undefined
    | { op: "edit-steps"; target: FlowTarget; edit: StepEdit } // data: {count}, the flow's steps after it

/** Content script -> service worker (chrome.runtime.sendMessage). */
type ToWorker =
    | ({ type: "store" } & StoreRequest)
    | { type: "reopen-popup" }                                             // picker.js
    | { type: "play-started"; which: PlayWhich }                           // script.js
    | { type: "play-ended" }                                               // script.js
    | { type: "fix-step"; fix: Omit<FixRequest, "at"> }                    // answers {opened: boolean}
    | { type: "autorun" }                                                  // autorun.js; answers AutorunReply
    | { type: "autorun-changed" }                                          // extension pages, after a write

/** The page's auto-run: decrypted steps of its enabled, unlocked flows (empty while paused). */
type AutorunReply = { steps: RunStep[]; maxAttempts?: number; settings?: Partial<Settings> }

type StoreReply<T> = { data: T } | { error: string }

/** Extension -> native host (com.autoflow.rules), see native/host.mjs. */
type HostRequest = { op: "ping" } | { op: "get" } | { op: "set"; data: RecordsPatch; replaceVault?: boolean } | { op: "merge"; data: Records }
type HostReply = { ok: true; data: Records | { version: 1 }; exists?: boolean } | { ok: false; error: string }
