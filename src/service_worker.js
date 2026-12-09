importScripts("store.js")

// Content scripts can't reach the native host, so they read and write through here.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "store") return
    const done = message.op === "set" ? store.set(message.obj) : store.get(message.keys)
    done.then(data => sendResponse({data}), err => sendResponse({error: String(err?.message || err)}))
    return true // the answer is sent asynchronously
})

// lifecycle detection
console.log("service launch")

chrome.runtime.onInstalled.addListener(() => {
    console.log("installed")
    // removeAll first: a reload runs onInstalled again and a duplicate id would throw.
    chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
        id: "open-records", title: "Manage all records", contexts: ["action"],
    }))
})
// Opens the records page in a tab, or focuses it when it is already open.
chrome.contextMenus.onClicked.addListener(info => {
    if (info.menuItemId === "open-records") chrome.runtime.openOptionsPage()
})
chrome.runtime.onStartup.addListener(() => console.log("startup"))
chrome.runtime.onConnect.addListener(() => console.log("connected"))
chrome.runtime.onConnectExternal.addListener(() => console.log("connected"))
chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== "reopen-popup") return
    chrome.action.openPopup({windowId: sender.tab.windowId})
        .catch(err => console.warn("Could not reopen the popup", err))
})
// A manual run (Play in the popup) in a tab: {which: "all" | "<url>\n<flowId>"} under
// "playing:<tabId>" in session storage, which the popup reads (and follows) to show that tab locked.
// The runner reports its start and end (content scripts can't touch session storage); a closed
// tab, a reload or a navigation ends the run without a word, so those clear it here.
const playingKey = tabId => `playing:${tabId}`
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
    chrome.storage.session.remove(playingKey(sender.tab.id))
        .then(() => chrome.storage.local.set({fixStep: {...message.fix, at: Date.now()}}))
        .then(() => chrome.action.openPopup({windowId: sender.tab.windowId}))
        .then(() => sendResponse({opened: true}), err => {
            console.warn("Could not open the popup", err)
            sendResponse({opened: false})
        })
    return true
})
chrome.runtime.onRestartRequired.addListener(() => console.log("restart req"))
chrome.runtime.onSuspend.addListener(() => console.log("suspend"))
chrome.runtime.onSuspendCanceled.addListener(() => console.log("suspend cancel"))
chrome.runtime.onUpdateAvailable.addListener(() => console.log("update available"))