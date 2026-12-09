// The storage keys the popup and the records page leave for each other and for the service worker.
// Runs in the extension pages (popup and records page).

/** Session: left before Target / Record close the popup, so it reopens with that flow's card open. */
export const OPEN_FLOW_KEY = "openFlow"
/** Local: written by the service worker on a failed step's "Open flow to fix" ({@link FixRequest}).
 * The popup reads and clears it when it opens. */
export const FIX_STEP_KEY = "fixStep"
/** Session: left by the popup's menu before it opens the records page, which then opens that dialog
 * ("export" | "import": a file picker would close the popup) or page ("records" | "settings" | "help" | "about"). */
export const RECORDS_ACTION_KEY = "recordsAction"
/** Session: kept by the service worker while a manual run plays in a tab: {which} (see playOnTab). */
export const playingKey = (tabId: number) => `playing:${tabId}`
