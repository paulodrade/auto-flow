// @ts-check
// Fill values encrypted at rest, with a per-profile key. Loaded by the service worker
// (importScripts) and the extension pages (lib/vault.ts); never by content scripts, which only
// get the decrypted steps of the flows they run (the worker's "autorun-steps", the popup's Play).
//
// The encryption key is generated, never chosen: 8 characters from a 32-symbol alphabet with no
// look-alikes (no 0 O 1 I), shown as XXXX-XXXX. It is made silently the first time a fill value is
// saved and no vault exists yet (sealForWrite below), from a page or the worker (the recorder), so a
// value is never stored plain once it can be encrypted.
//
// The records hold vault = {v: 1, salt, iterations, check}: a PBKDF2-SHA-256 salt and round count,
// and check, a known text encrypted with the key, so any profile can tell whether a key is right.
// It is synced with the flows. Each fill step's value is stored as "enc:v1:<iv>:<data>" (AES-GCM,
// 256-bit key, random 12-byte IV per value, base64); a plain string is a value saved before the
// vault existed (or imported) and is encrypted by the next write.
//
// Why the slow KDF stays even though the key is random: 8 symbols of 32 is only 40 bits. Anyone
// holding the synced records (sync, the local app's file) can try keys offline against check.
// With a fast hash the whole space falls in minutes on one GPU; 600000 PBKDF2 rounds make every
// guess that much slower (roughly a GPU-year for the whole space, days on a rented cluster). Raise
// the rounds or the key length if that margin stops being enough.
//
// This profile's chrome.storage.local holds "vaultKey" = {salt, key, code}: the derived key bytes,
// tagged with the vault's salt so a key left from an older vault (a new key generated elsewhere)
// reads as locked instead of encrypting with the wrong key, and code, the 8-character key itself,
// so Settings can show it for another profile. Neither is ever synced.
// Trade-off: chrome.storage can only hold JSON, not a non-extractable CryptoKey, so both sit on disk
// in the profile (like a remembered password would); anyone who can read this profile's files can
// read the values. What it protects is the synced copy, the shared file of the local app and export
// files, and other profiles that don't have the key. The worker makes chrome.storage.local readable
// by extension pages and the worker only (setAccessLevel), so it is out of reach of content scripts.
// Types: types/model.d.ts (Vault, VaultKeyEntry).

const SEALED = "enc:v1:"
const CHECK_TEXT = "auto-flow-vault"
const VAULT_KEY = "vaultKey"
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const KEY_LENGTH = 8
// The same text as the local app's refusal (native/host.mjs).
const VAULT_MISMATCH = "This profile's key doesn't match the shared flows' key"

// A new random key: KEY_LENGTH symbols of KEY_ALPHABET. Rejection sampling keeps every symbol equally
// likely for any alphabet size (with 32 symbols no byte is ever rejected).
function generateKey() {
    const limit = 256 - 256 % KEY_ALPHABET.length
    let code = ""
    while (code.length < KEY_LENGTH) {
        for (const b of crypto.getRandomValues(new Uint8Array(16)))
            if (b < limit && code.length < KEY_LENGTH) code += KEY_ALPHABET[b % KEY_ALPHABET.length]
    }
    return code
}

// The key as typed (any case, with or without the dash, spaces around): its 8 symbols, or null.
/** @param {string} input */
function parseKey(input) {
    const code = String(input).trim().replace(/-/g, "").toUpperCase()
    return code.length === KEY_LENGTH && [...code].every(c => KEY_ALPHABET.includes(c)) ? code : null
}

/** @param {string} code */
function formatKey(code) {
    return code.slice(0, 4) + "-" + code.slice(4)
}

/** @param {Uint8Array} bytes */
function toB64(bytes) {
    let s = ""
    for (const b of bytes) s += String.fromCharCode(b)
    return btoa(s)
}
/** @param {string} text */
const fromB64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

/** @param {unknown} value @returns {value is string} */
function isSealed(value) {
    return typeof value === "string" && value.startsWith(SEALED)
}

// The raw 256-bit AES key for a key code (see the slow-KDF note at the top).
/** @param {string} code @param {Uint8Array<ArrayBuffer>} salt @param {number} iterations */
async function deriveVaultBytes(code, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"])
    return new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt, iterations}, base, 256))
}

/** @param {Uint8Array<ArrayBuffer>} raw @returns {Promise<CryptoKey>} */
function aesKey(raw) {
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}

/** @param {CryptoKey} key @param {string} text @returns {Promise<string>} */
async function sealValue(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(text))
    return SEALED + toB64(iv) + ":" + toB64(new Uint8Array(data))
}

// Throws when the key is wrong or the value was changed.
/** @param {CryptoKey} key @param {string} sealed @returns {Promise<string>} */
async function openValue(key, sealed) {
    const [iv, data] = sealed.slice(SEALED.length).split(":")
    return new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64(iv)}, key, fromB64(data || "")))
}

// A new vault for code, and its raw key (to keep in chrome.storage.local).
/** @param {string} code @param {number} [iterations] @returns {Promise<{vault: Vault, raw: Uint8Array<ArrayBuffer>}>} */
async function createVault(code, iterations = 600000) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const raw = await deriveVaultBytes(code, salt, iterations)
    const check = await sealValue(await aesKey(raw), CHECK_TEXT)
    return {vault: {v: 1, salt: toB64(salt), iterations, check}, raw}
}

// {code, raw} when input is the vault's key (as typed), else throws "That key doesn't match".
/** @param {Vault} vault @param {string} input */
async function unlockVault(vault, input) {
    const code = parseKey(input)
    if (code) {
        const raw = await deriveVaultBytes(code, fromB64(vault.salt), vault.iterations)
        try {
            if (await openValue(await aesKey(raw), vault.check) === CHECK_TEXT) return {code, raw}
        } catch {}
    }
    throw new Error("That key doesn't match")
}

/** @param {Vault} vault @param {Uint8Array} raw @param {string} code @returns {VaultKeyEntry} */
function keyEntry(vault, raw, code) {
    return {salt: vault.salt, key: toB64(raw), code}
}

// A vault with a freshly generated key, its entry saved in this profile first, then the vault
// written with save. Key first: the pages never see a vault this profile has no key for (which
// would read as locked). When the write fails (e.g. the local app refuses another vault), the key
// this profile had before is put back, so a failed attempt never costs it the key it holds.
/** @param {(patch: RecordsPatch) => Promise<void>} save @param {number} [iterations] */
async function newVault(save, iterations) {
    const code = generateKey()
    const {vault, raw} = await createVault(code, iterations)
    const before = (await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY]
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(vault, raw, code)})
    try {
        await save({vault})
    } catch (err) {
        await (before ? chrome.storage.local.set({[VAULT_KEY]: before}) : chrome.storage.local.remove(VAULT_KEY))
        throw err
    }
    return vault
}

// Runs job with the vault lock held: one vault creation at a time across this profile's pages and
// its worker (Web Locks are shared by every context of the extension). Without navigator.locks
// (tests) it just runs.
/** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
function withVaultLock(job) {
    const locks = globalThis.navigator?.locks
    return locks ? locks.request("auto-flow-vault", job) : job()
}

// This profile's key for vault, or null (locked): none saved, or saved for another vault.
/** @param {Vault | null | undefined} vault @returns {Promise<CryptoKey | null>} */
async function vaultKeyFor(vault) {
    if (!vault) return null
    const entry = /** @type {VaultKeyEntry | undefined} */ ((await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY])
    return entry?.salt === vault.salt ? aesKey(fromB64(entry.key)) : null
}

// Each fill value in the flows and autos (pre-1.3) of data, through change; the other keys of
// data are left out, so the result can be written as it is. Steps that aren't fills keep their
// value. change may return the same value.
/** @param {RecordsPatch} data @param {(value: string) => Promise<string>} change @returns {Promise<RecordsPatch>} */
async function mapFillValues(data, change) {
    /** @param {StoredStep[] | undefined} steps */
    const mapSteps = steps => steps && Promise.all(steps.map(async step =>
        typeof step === "object" && step.action === "fill" && typeof step.value === "string" && step.value
            ? {...step, value: await change(step.value)} : step))
    /** @type {RecordsPatch} */
    const out = {}
    if (data.flows) {
        out.flows = {}
        for (const [url, page] of Object.entries(data.flows)) {
            /** @type {StoredPage} */
            const flows = {}
            for (const [id, flow] of Object.entries(page)) flows[id] = flow?.steps ? {...flow, steps: await mapSteps(flow.steps)} : flow
            out.flows[url] = flows
        }
    }
    if (data.autos) {
        out.autos = {}
        for (const [url, steps] of Object.entries(data.autos)) out.autos[url] = /** @type {StoredStep[]} */ (await mapSteps(steps))
    }
    return out
}

/** @param {RecordsPatch} data */
function hasPlainValues(data) {
    /** @param {StoredStep[] | undefined} steps */
    const plain = steps => (steps || []).some(s => typeof s === "object" && s.action === "fill" && typeof s.value === "string" && s.value && !isSealed(s.value))
    return Object.values(data.flows || {}).some(page => Object.values(page || {}).some(flow => plain(flow?.steps)))
        || Object.values(data.autos || {}).some(plain)
}

// The flows and autos of data with every plain value encrypted.
/** @param {RecordsPatch} data @param {CryptoKey} key */
function sealRecords(data, key) {
    return mapFillValues(data, value => isSealed(value) ? Promise.resolve(value) : sealValue(key, value))
}

// data with every value decrypted that key opens. strict: throws if one can't be (a value from
// another vault, or damaged), for a new key or exporting; otherwise it stays sealed and
// its flow shows locked.
/** @template {RecordsPatch} T @param {T} data @param {CryptoKey | null} key @param {boolean} [strict] @returns {Promise<T>} */
async function openRecords(data, key, strict = false) {
    const opened = await mapFillValues(data, async value => {
        if (!isSealed(value)) return value
        try {
            if (key) return await openValue(key, value)
        } catch {}
        if (strict) throw new Error("Some values can't be decrypted with this profile's key")
        return value
    })
    return {...data, ...opened}
}

// The guard on every write of the records from an extension page or the worker (store.js):
// - Locked (a vault exists, this profile has no key for it): a write that would change or remove a
//   flow with a fill step, or replace the vault, is refused, so a profile without the key can never
//   alter or delete those flows (delete, Clear all, reorder, edits, an import over them).
// - No plain value is ever written: plain values in patch are encrypted with this profile's key
//   (refused while locked). With no vault yet, one is created first with a generated key
//   (newVault), under the vault lock and only after reading the records again, so a vault another
//   profile just synced in is used instead of making a second one.
// - A saved vault is never replaced by another one, unless replaceVault ("Generate a new key").
// readRecords: the saved records, read fresh; forVault asks for a read that may decide the vault, which
// throws rather than read a store the write won't go to (store.js readFrom). save: writes a patch as
// it is (no guard), for the new vault.
/** @param {RecordsPatch} patch @param {(forVault?: boolean) => Promise<Records>} readRecords @param {(patch: RecordsPatch) => Promise<void>} save @param {boolean} [replaceVault] @returns {Promise<RecordsPatch>} */
async function sealForWrite(patch, readRecords, save, replaceVault = false) {
    if (!("flows" in patch || "autos" in patch || "vault" in patch)) return patch
    const current = await readRecords("vault" in patch || hasPlainValues(patch))
    const otherVault = "vault" in patch && !!current.vault && patch.vault?.salt !== current.vault.salt
    if (current.vault && !await vaultKeyFor(current.vault)) {
        if (otherVault || !keepsLockedFlows(current, patch))
            throw new Error("This profile is locked: flows that fill values can't be changed or removed here")
    }
    if (otherVault && !replaceVault) throw new Error(VAULT_MISMATCH)
    if (!hasPlainValues(patch)) return patch
    const vault = patch.vault || current.vault
        || await withVaultLock(async () => (await readRecords(true)).vault || newVault(save))
    const key = await vaultKeyFor(vault)
    if (!key) throw new Error("This profile is locked: enter the encryption key to save values")
    return {...patch, ...await sealRecords(patch, key)}
}

// What this profile sends the shared file the first time it shares (store.js readFrom): its own
// records, made fit for the file's key (fileVault). Same vault, or none in the file yet: as they are.
// Otherwise its values sealed with its own key are decrypted and its vault left out, so the file
// keeps one key; the plain values are encrypted by the next profile holding the file's key that
// opens (lib/vault.ts). This one-time merge may add plain values even while this profile is locked
// for the file's key: they are its own data, and only the merge's add-only union writes them.
// Throws when a value can't be decrypted with this profile's key (it is locked for its own vault).
/** @param {Records} own @param {Vault | undefined} fileVault @returns {Promise<Records>} */
async function recordsToShare(own, fileVault) {
    if (!fileVault || own.vault?.salt === fileVault.salt) return own
    const {vault, ...rest} = own
    try {
        return await openRecords(rest, await vaultKeyFor(vault), true)
    } catch {
        throw new Error("Can't share this profile's flows: enter this profile's encryption key first, so its values can join the shared ones")
    }
}

// Whether every flow of current with a fill step is still there, unchanged, once patch is written.
/** @param {Records} current @param {RecordsPatch} patch */
function keepsLockedFlows(current, patch) {
    const id = (/** @type {Flow} */ f) => f.url + "\n" + f.id
    const after = new Map(listFlows({...current, ...patch}).map(f => [id(f), JSON.stringify(f)]))
    return listFlows(current).every(f => !isLockedFlow(f, true) || after.get(id(f)) === JSON.stringify(f))
}

// A flow that can't be edited or run here: it fills a value this profile can't read (locked: the
// vault exists and this profile has no key for it).
/** @param {Flow} flow @param {boolean} locked */
function isLockedFlow(flow, locked) {
    return flow.steps.some(step => step.action === "fill" && (locked || isSealed(step.value)))
}

// What a page load or Play All runs (autorunSteps in records-data.js) with its values decrypted,
// right before they are handed to the page. Flows with a fill value this profile can't read are
// left out whole (locked; or a value that doesn't decrypt), so a flow never runs half its steps.
/** @param {Records} data @param {string} pageUrl @returns {Promise<RunStep[]>} */
async function openRunSteps(data, pageUrl) {
    const key = await vaultKeyFor(data.vault)
    const locked = !!data.vault && !key
    const skipped = new Set()
    const flowOf = (/** @type {RunStep} */ step) => step.source ? step.source.url + "\n" + step.source.id : ""
    const steps = await Promise.all(autorunSteps(data, pageUrl, flow => locked && isLockedFlow(flow, true)).map(async step => {
        if (step.action !== "fill" || !isSealed(step.value)) return step
        try {
            if (key) return {...step, value: await openValue(key, step.value)}
        } catch {}
        skipped.add(flowOf(step))
        return step
    }))
    return steps.filter(step => !skipped.has(flowOf(step)))
}

Object.assign(globalThis, {
    generateKey, parseKey, formatKey, newVault, isSealed, createVault, unlockVault, keyEntry, aesKey, vaultKeyFor, hasPlainValues,
    sealRecords, openRecords, sealForWrite, isLockedFlow, openRunSteps, recordsToShare,
})
