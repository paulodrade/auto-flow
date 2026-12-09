import {useEffect, useState} from "react"
// The shared plain scripts (also used by content scripts and the service worker)
// put their helpers on globalThis; this hands them to the UI as imports.
import "../match.js"
import "../store.js"
import "../records-data.js"

export const {store, pageKey, urlMatches, normalize, listFlows, autorunSteps, deleteFlow, deleteUrl, reorderFlows, applyEditor, originOf, isSecret, importRecords, isRecords, defaultSettings} = globalThis

// Session key the popup leaves before Target / Record close it, so it reopens with that flow's card open.
export const OPEN_FLOW_KEY = "openFlow"
// chrome.storage.local key the service worker writes on a failed step's "Open flow to fix":
// {url, id, index, field, message, at}. The popup reads and clears it when it opens.
export const FIX_STEP_KEY = "fixStep"
// Session key the popup's menu leaves before opening the records page, which then opens that
// dialog ("export" | "import": a file picker would close the popup) or page ("records" |
// "settings" | "help" | "about").
export const RECORDS_ACTION_KEY = "recordsAction"

// Starts steps on the active tab and returns "started", or "busy" when it is already
// recording or playing. The run outlives the popup: the page's bar shows it and has Stop.
// which: the Play button that started it, "all" or "<url>\n<flowId>" (see usePlaying).
export async function playOnTab(rules, which) {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true})
    // A tab opened before the extension (re)loaded has no content script; script.js
    // only defines the runner (it skips itself when already there), so injecting it is safe.
    // records-data.js first: the runner reads its defaultSettings (and it is safe to inject again).
    await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["src/records-data.js", "src/script.js"]})
    const [{result}] = await chrome.scripting.executeScript({
        target: {tabId: tab.id},
        func: (rules, which) => {
            if (window.__autoFlowRecording || window.__autoFlowPlaying) return "busy"
            globalThis.autoFlowRun(rules, {manual: true, which}) // not awaited
            return "started"
        },
        args: [rules, which],
    })
    return result
}

// Session key the service worker keeps while a manual run plays in a tab: {which} (see playOnTab).
const playingKey = tabId => `playing:${tabId}`
const isPlaying = tabId => chrome.scripting.executeScript({target: {tabId}, func: () => !!window.__autoFlowPlaying})
    .then(([r]) => r?.result === true, () => false)

// The Play running in that tab ("all" or "<url>\n<flowId>"), or null. Follows the run live, so
// the popup unlocks by itself when it ends. An entry the page doesn't confirm (left by a crash)
// is dropped, so it can't lock the popup for good.
export function usePlaying(tabId) {
    const [which, setWhich] = useState(null)
    useEffect(() => {
        if (tabId == null) return
        const key = playingKey(tabId)
        let live = true
        const listen = (changes, area) => {
            if (area === "session" && key in changes) setWhich(changes[key].newValue?.which ?? null)
        }
        chrome.storage.onChanged.addListener(listen)
        chrome.storage.session.get(key).then(async ({[key]: entry}) => {
            if (!entry) return
            if (!await isPlaying(tabId)) return chrome.storage.session.remove(key)
            // Read again: the run may have ended (and its change gone by) while the page was asked.
            const {[key]: now} = await chrome.storage.session.get(key)
            if (live) setWhich(now?.which ?? null)
        })
        return () => {
            live = false
            chrome.storage.onChanged.removeListener(listen)
        }
    }, [tabId])
    return which
}

// The popup's Stop: stops the run like the bar's Stop; its end then clears the entry.
export async function stopPlaying(tabId) {
    const [{result} = {}] = await chrome.scripting.executeScript({target: {tabId}, func: () => {
        if (!globalThis.autoFlowStop) return false
        globalThis.autoFlowStop()
        return true
    }}).catch(() => [])
    if (!result) await chrome.storage.session.remove(playingKey(tabId)) // nothing left to stop
}

// Every read-change-write of the records goes through here, one at a time, so two saves
// started together (auto save, Save all, a reorder) can't read the same records and drop
// each other's change. change gets the fresh records and returns the keys to write; the
// result is the records as written.
let queue = Promise.resolve()
export function updateRecords(change) {
    const run = queue.then(async () => {
        const fresh = await store.get()
        const patch = change(fresh)
        await store.set(patch)
        return {...fresh, ...patch}
    })
    queue = run.catch(() => {})
    return run
}

// A value kept in this profile's chrome.storage.local, read through read(). null until read.
// Every page that uses it follows changes made anywhere.
function useLocal(key, read) {
    const [value, setValue] = useState(null)
    useEffect(() => {
        chrome.storage.local.get(key).then(r => setValue(read(r[key])))
        const listen = (changes, area) => {
            if (area === "local" && key in changes) setValue(read(changes[key].newValue))
        }
        chrome.storage.onChanged.addListener(listen)
        return () => chrome.storage.onChanged.removeListener(listen)
    }, [key])
    const set = next => {
        setValue(next)
        chrome.storage.local.set({[key]: next})
    }
    return [value, set]
}
// The header's Auto save switch (on unless turned off).
export const useAutoSave = () => useLocal("autoSave", v => v !== false)
// Pause all: while on, autorun.js runs nothing on page load (Play still works). Per profile.
export const usePausedAll = () => useLocal("pausedAll", v => v === true)

// The Settings page's values, in chrome.storage.local "settings", over the defaults shared with the
// content scripts (defaultSettings in records-data.js; script.js reads the same key).
export const DEFAULT_SETTINGS = defaultSettings()
// Read once before the UI renders (main.jsx), so the editors can use it synchronously.
export const settings = {...DEFAULT_SETTINGS}
export const loadSettings = () => chrome.storage.local.get("settings")
    .then(r => Object.assign(settings, r.settings), () => {})
export async function saveSettings(values) {
    Object.assign(settings, values)
    await chrome.storage.local.set({settings: {...settings}})
}

// Where the install steps of the local app (native/) live: the README of the public repository.
export const HOST_REPO_URL = "https://github.com/paulodrade/auto-flow#share-flows-between-chrome-profiles-optional-local-app"

// The local app (native host) behind "Share flows between profiles":
// "denied" (the optional nativeMessaging permission is off), "ok" or "missing".
export async function hostStatus() {
    if (!await chrome.permissions.contains({permissions: ["nativeMessaging"]})) return "denied"
    try {
        await store.ping()
        return "ok"
    } catch (err) {
        // A host from before "ping" existed still answers, so it is installed.
        return /^unknown op/.test(err.message) ? "ok" : "missing"
    }
}
