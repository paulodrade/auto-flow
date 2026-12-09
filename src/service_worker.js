// @ts-check
// The extension's service worker: storage for the content scripts, the Play state per tab,
// "Open flow to fix", the context menu and the decrypted steps a page's auto-run gets.
// Loads store.js, records-data.js and vault.js as classic scripts.
importScripts("store.js", "records-data.js", "match.js", "vault.js")

// chrome.storage.local holds the vault key (vault.js): only the extension's pages and this worker
// may read it, not content scripts. Set on every start; content scripts get what they need from
// here (the "autorun" message) or from the popup's Play.
chrome.storage.local.setAccessLevel?.({accessLevel: "TRUSTED_CONTEXTS"})
    .catch((/** @type {Error} */ err) => console.warn("Could not restrict local storage", err))

// Content scripts can't reach the native host, so they read and write through here.
// Writes run one at a time, each reading what the previous one wrote, so the picker, the
// recorder and other tabs can't drop each other's change.
/** @type {Promise<unknown>} */
let queue = Promise.resolve()
/** @param {() => Promise<unknown>} job */
function serial(job) {
    const run = queue.then(job)
    queue = run.catch(() => {})
    return run
}

// Only this extension's own pages and content scripts, with the payload each op needs.
// Returns what is wrong, or null. isObject and isStep come from records-data.js.
/** @param {any} message @param {chrome.runtime.MessageSender} sender @returns {string | null} */
function storeProblem(message, sender) {
    if (sender.id !== chrome.runtime.id) return "unknown sender"
    const {op, keys, obj, target, edit} = message
    if (op === "get") return keys == null || typeof keys === "string" || Array.isArray(keys) && keys.every(k => typeof k === "string") ? null : "bad keys"
    if (op === "set") return isObject(obj) ? null : "set needs an object"
    if (op === "edit-steps") return isObject(target) && typeof target.url === "string" && typeof target.id === "string"
        && isObject(edit) && (edit.clear === true || isStep(edit.step)) ? null : "bad step edit"
    return "unknown op"
}

// The picker's and the recorder's change to one flow (editSteps in records-data.js), read
// and written as one queued job. Answers the flow's step count after it.
/** @param {FlowTarget} target @param {StepEdit} edit */
async function editStoredSteps(target, edit) {
    let count = 0
    await store.set(changeSteps(await store.get(), target, steps => {
        const next = editSteps(steps, edit)
        count = next.length
        return next
    }))
    return {count}
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "store") return
    const problem = storeProblem(message, sender)
    if (problem) return sendResponse({error: "Storage request refused: " + problem})
    const done = message.op === "get" ? store.get(message.keys)
        : serial(message.op === "set" ? () => store.set(message.obj) : () => editStoredSteps(message.target, message.edit))
    done.then(data => sendResponse({data}), err => sendResponse({error: String(err?.message || err)}))
    return true // the answer is sent asynchronously
})

// autorun.js on page load: the steps of the enabled flows saved for the page the message came
// from (the browser's sender.url, not a URL the page could choose), decrypted, with the site's max
// attempts and the Settings page's values. Nothing while "Pause all auto-runs" is on.
/** @param {string} url */
async function autorunFor(url) {
    const {pausedAll, settings} = await chrome.storage.local.get(["pausedAll", "settings"])
    if (pausedAll) return {steps: []}
    const data = await store.get()
    return {steps: await openRunSteps(data, url), maxAttempts: (data.maxAttempts || {})[new URL(url).origin], settings}
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "autorun") return
    if (sender.id !== chrome.runtime.id || !sender.url || !/^https?:/.test(sender.url)) return sendResponse({steps: []})
    autorunFor(sender.url).then(sendResponse, err => {
        console.warn("Auto Flow: auto-run failed", err)
        sendResponse({steps: []})
    })
    return true
})

chrome.runtime.onInstalled.addListener(() => {
    // removeAll first: a reload runs onInstalled again and a duplicate id would throw.
    chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
        id: "open-records", title: "Manage all records", contexts: ["action"],
    }))
})
// Opens the records page in a tab, or focuses it when it is already open.
chrome.contextMenus.onClicked.addListener(info => {
    if (info.menuItemId === "open-records") chrome.runtime.openOptionsPage()
})
chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== "reopen-popup") return
    chrome.action.openPopup({windowId: /** @type {chrome.tabs.Tab} */ (sender.tab).windowId})
        .catch(err => console.warn("Could not reopen the popup", err))
})
// A manual run (Play in the popup) in a tab: {which: "all" | "<url>\n<flowId>"} under
// "playing:<tabId>" in session storage, which the popup reads (and follows) to show that tab locked.
// The runner reports its start and end (content scripts can't touch session storage); a closed
// tab, a reload or a navigation ends the run without a word, so those clear it here.
const playingKey = (/** @type {number} */ tabId) => `playing:${tabId}`
chrome.runtime.onMessage.addListener((message, sender) => {
    const tabId = sender.tab?.id
    if (tabId == null) return
    if (message?.type === "play-started") chrome.storage.session.set({[playingKey(tabId)]: {which: message.which}})
    if (message?.type === "play-ended") chrome.storage.session.remove(playingKey(tabId))
})
chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(playingKey(tabId)))
// A load status also comes with same-page (SPA) navigations, where the run goes on: only clear
// the entry when the page no longer says it is playing (or can't be asked).
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
    if (!info.status) return
    const key = playingKey(tabId)
    if (!(await chrome.storage.session.get(key))[key]) return
    const playing = await chrome.scripting.executeScript({target: {tabId}, func: () => !!window.__autoFlowPlaying})
        .then(([r]) => r?.result, () => false)
    if (!playing) chrome.storage.session.remove(key)
})
// "Open flow to fix" on a failed step: keep the fix request for the popup (it reads and clears it
// when it opens) and open the popup. Answers {opened}; when it can't open, the page's bar asks the
// user to click the icon and the request waits for that.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "fix-step") return
    // The run is over once the fix opens (the runner's own "play-ended" comes after the popup
    // has opened), so the popup must not find it locked.
    const tab = /** @type {chrome.tabs.Tab} */ (sender.tab) // fix-step comes from a page's runner
    chrome.storage.session.remove(playingKey(/** @type {number} */ (tab.id)))
        .then(() => chrome.storage.local.set({fixStep: {...message.fix, at: Date.now()}}))
        .then(() => chrome.action.openPopup({windowId: tab.windowId}))
        .then(() => sendResponse({opened: true}), err => {
            console.warn("Could not open the popup", err)
            sendResponse({opened: false})
        })
    return true
})
