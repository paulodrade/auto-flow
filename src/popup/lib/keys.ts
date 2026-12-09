// The storage keys the popup and the records page leave for each other and for the service worker.
// Runs in the extension pages (popup and records page).

/** Session: left before Target / Record close the popup, so it reopens with that flow's card open. */
export const OPEN_FLOW_KEY = "openFlow"
/** Local: written by the service worker on a failed step's "Open flow to fix" ({@link FixRequest}).
 * The popup reads and clears it when it opens. */
export const FIX_STEP_KEY = "fixStep"
/** Session: left by the popup's menu before it opens the records page, which then opens that dialog
 * ("export" | "import": a file picker would close the popup) or page ("records" | "settings" | "help" | "about"),
 * or All records filtered to one site ({site}). */
export const RECORDS_ACTION_KEY = "recordsAction"
/** Session: {url, id, pattern, at}, left when a flow's Auto-run switch asks for its site, in case the
 * popup closes while Chrome asks: the service worker then turns the flow's Auto-run on once the
 * access is granted. */
export const PENDING_AUTORUN_KEY = "pendingAutorun"
/** Session: kept by the service worker while a manual run plays in a tab: {which} (see playOnTab). */
export const playingKey = (tabId: number) => `playing:${tabId}`
