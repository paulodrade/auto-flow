// @ts-check
// Storage shared by every Chrome profile on this machine. The records live in a
// JSON file kept by a native messaging host (native/host.mjs); when the host is
// not installed, this uses chrome.storage.sync as before. Reads for display also fall back to it
// when the host fails; writes and vault decisions don't (see readFrom and write).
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

    // Sharing is on: the permission is granted and this profile already folded its records into the
    // shared file. From then on the host is the only place records are written.
    const sharingOn = async () => typeof chrome.runtime.sendNativeMessage === "function"
        && !!(await chrome.storage.local.get("migratedToShared")).migratedToShared

    // Each profile folds its own chrome.storage.sync records into the shared file
    // once, the first time the host answers, then marks itself in storage.local.
    // The host's merge only adds (see mergeRecords in src/records-data.js), so profiles with
    // different records all end up in the file. storage.sync is never cleared: it
    // stays the fallback and an extra copy.
    // The file keeps one encryption key: when this profile's values are sealed with another key than
    // the file's, they are sent decrypted and without this profile's vault (recordsToShare in
    // vault.js); a profile holding the file's key encrypts them the next time it opens (lib/vault.ts).
    // A profile that can't decrypt its own values doesn't merge: the error is kept in "sharingError"
    // for Settings, and the merge is tried again on the next read.
    // strict: "write" throws instead of falling back once sharing is on (the write would be refused
    // anyway); "vault" also throws while the permission is granted but the host didn't answer, so a
    // vault is never created or chosen from this profile's storage when the shared file may hold one.
    // Reads for display (no strict) still fall back.
    /** @param {"write" | "vault"} [strict] @returns {Promise<{data: Records, shared: boolean}>} */
    async function readFrom(strict) {
        try {
            const {migratedToShared} = await chrome.storage.local.get("migratedToShared")
            if (migratedToShared) return {data: (await call({op: "get"})).data, shared: true}
            const file = (await call({op: "get"})).data
            let own
            try {
                own = await globalThis.recordsToShare(await chrome.storage.sync.get(), file.vault)
            } catch (err) {
                await chrome.storage.local.set({sharingError: String(/** @type {Error} */ (err)?.message || err)})
                throw err
            }
            const merged = (await call({op: "merge", data: own})).data
            await chrome.storage.local.set({migratedToShared: true})
            await chrome.storage.local.remove("sharingError")
            return {data: merged, shared: true}
        } catch (err) {
            const granted = typeof chrome.runtime.sendNativeMessage === "function"
            if (strict === "vault" && granted || strict && await sharingOn())
                throw new Error("Shared storage unavailable: " + (/** @type {Error} */ (err)?.message || err))
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            return {data: await chrome.storage.sync.get(), shared: false}
        }
    }
    const readAll = async () => (await readFrom()).data

    // sealForWrite (vault.js, loaded before any write in the worker and the extension pages)
    // encrypts plain values (creating the vault the first time), and refuses while locked a write
    // that would store a plain value or change a flow that fills values, or one that would put
    // another vault in place of the saved one (unless replaceVault: "Generate a new key").
    // Every read it makes and the write itself use one store: a vault read from this profile's
    // storage is never written to the shared file, or the other way around.
    /** @param {RecordsPatch} obj @param {boolean} [replaceVault] */
    async function write(obj, replaceVault = false) {
        /** @type {boolean | undefined} */
        let shared
        /** @param {boolean} [forVault] */
        const read = async forVault => {
            const r = await readFrom(forVault ? "vault" : "write")
            if (shared !== undefined && shared !== r.shared) throw new Error("Shared storage changed during the save; try again")
            shared = r.shared
            return r.data
        }
        /** @param {RecordsPatch} patch */
        const save = patch => writeTo(patch, shared, replaceVault)
        await save(await sealForWrite(obj, read, save, replaceVault))
    }

    // shared: where the write's reads came from (undefined: it read nothing), so it lands there too.
    /** @param {RecordsPatch} obj @param {boolean | undefined} shared @param {boolean} replaceVault */
    async function writeTo(obj, shared, replaceVault) {
        if (shared === false) {
            if (await sharingOn()) throw new Error("Shared storage unavailable")
            return chrome.storage.sync.set(obj)
        }
        try {
            await call(replaceVault ? {op: "set", data: obj, replaceVault} : {op: "set", data: obj})
        } catch (err) {
            // Sharing is on (the permission is granted and the host answered before): a write the
            // host missed must not land in this profile's storage instead, since the next read
            // comes from the host again and the edit would look saved, then vanish. The caller
            // reports the error. The host refusing the write (another vault) is never retried here.
            // Without sharing, this profile's storage is the normal place.
            if (shared || await sharingOn()) throw new Error("Shared storage unavailable: " + (/** @type {Error} */ (err)?.message || err))
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            await chrome.storage.sync.set(obj)
        }
    }

    // ping: the Settings and About pages' check that the host answers; touches no records.
    // readForVault: the records from the store writes go to, or throws (see readFrom), for the pages'
    // own vault decisions (creating the key, encrypting plain values).
    if (extensionPage) return {
        get: async keys => pick(await readAll(), keys),
        set: (obj, options) => write(obj, !!options?.replaceVault),
        readForVault: async () => (await readFrom("vault")).data,
        ping: () => call({op: "ping"}),
    }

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
