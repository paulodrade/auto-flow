// @ts-check
// Storage shared by every Chrome profile on this machine. The records live in a
// JSON file kept by a native messaging host (native/host.mjs); when the host is
// not installed, this uses chrome.storage.sync as before. Reads also fall back to it
// when the host fails; writes don't once this profile shares through the host (see write).
// Extension pages and the service worker talk to the host directly. Content
// scripts can't use native messaging, so they ask the service worker instead.
// A read that fails everywhere rejects: it never resolves to "no records", so
// callers can't save an empty list over the real data.
// Set on globalThis rather than declared: the picker injects this file again into
// pages that already have it as a content script (a second "const" would throw),
// and the bundled popup UI imports it as a module and reads it from there.
globalThis.store = globalThis.store || (() => {
    const HOST = "com.autoflow.rules"
    const extensionPage = location.protocol === "chrome-extension:"

    // Same shapes as chrome.storage.sync.get: nothing/null for everything, a key, or a list of keys.
    /** @param {Record<string, any>} data @param {string | string[] | null | undefined} keys @returns {Records} */
    function pick(data, keys) {
        if (keys == null) return data
        /** @type {Record<string, any>} */
        const out = {}
        for (const key of /** @type {string[]} */ ([]).concat(keys)) if (key in data) out[key] = data[key]
        return out
    }

    /** @param {HostRequest} msg @returns {Promise<{ok: true, data: any, exists?: boolean}>} */
    async function call(msg) {
        // Missing while the optional "nativeMessaging" permission isn't granted (Settings >
        // Share flows between profiles). Checked on every call, so granting or removing it
        // takes effect at once, in the service worker too.
        if (!chrome.runtime.sendNativeMessage) throw new Error("native messaging not available")
        const reply = await chrome.runtime.sendNativeMessage(HOST, msg)
        if (!reply?.ok || !reply.data || typeof reply.data !== "object") throw new Error(reply?.error || "bad reply from the native host")
        return reply
    }

    // Each profile folds its own chrome.storage.sync records into the shared file
    // once, the first time the host answers, then marks itself in storage.local.
    // The host's merge only adds (see mergeRecords in src/records-data.js), so profiles with
    // different records all end up in the file. storage.sync is never cleared: it
    // stays the fallback and an extra copy.
    async function readAll() {
        try {
            const {migratedToShared} = await chrome.storage.local.get("migratedToShared")
            if (migratedToShared) return (await call({op: "get"})).data
            const merged = (await call({op: "merge", data: await chrome.storage.sync.get()})).data
            await chrome.storage.local.set({migratedToShared: true})
            return merged
        } catch (err) {
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            return chrome.storage.sync.get()
        }
    }

    // sealForWrite (vault.js, loaded before any write in the worker and the extension pages)
    // encrypts plain values (creating the vault the first time), and refuses while locked a write
    // that would store a plain value or change a flow that fills values.
    /** @param {RecordsPatch} obj */
    async function write(obj) {
        await writeAsIs(await sealForWrite(obj, readAll, writeAsIs))
    }

    /** @param {RecordsPatch} obj */
    async function writeAsIs(obj) {
        try {
            await call({op: "set", data: obj})
        } catch (err) {
            // Sharing is on (the permission is granted and the host answered before): a write the
            // host missed must not land in this profile's storage instead, since the next read
            // comes from the host again and the edit would look saved, then vanish. The caller
            // reports the error. Without sharing, this profile's storage is the normal place.
            if (typeof chrome.runtime.sendNativeMessage === "function" && (await chrome.storage.local.get("migratedToShared")).migratedToShared)
                throw new Error("Shared storage unavailable: " + (/** @type {Error} */ (err)?.message || err))
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            await chrome.storage.sync.set(obj)
        }
    }

    // ping: the Settings and About pages' check that the host answers; touches no records.
    if (extensionPage) return {get: async keys => pick(await readAll(), keys), set: write, ping: () => call({op: "ping"})}

    // Content script: the service worker answers {data} or {error}. No answer at all
    // means a service worker without the handler, so read this profile's storage directly.
    // editSteps (the picker and the recorder): the worker applies edit (editSteps in
    // records-data.js) to the flow in target in one queued read-modify-write, so concurrent
    // saves can't drop each other's step; answers {count}, the flow's steps after it.
    /** @param {StoreRequest} msg @param {() => Promise<any>} local */
    async function ask(msg, local) {
        const reply = await chrome.runtime.sendMessage({type: "store", ...msg})
        if (reply === undefined) return local()
        if (reply.error) throw new Error(reply.error)
        return reply.data
    }
    return {
        get: keys => ask({op: "get", keys}, () => chrome.storage.sync.get(keys)),
        set: obj => ask({op: "set", obj}, () => chrome.storage.sync.set(obj)),
        editSteps: (target, edit) => ask({op: "edit-steps", target, edit}, () => { throw new Error("no answer from the service worker") }),
    }
})()
