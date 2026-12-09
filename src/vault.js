// @ts-check
// Fill values encrypted at rest, with a per-profile unlock. Loaded by the service worker
// (importScripts) and the extension pages (lib/vault.ts); never by content scripts, which only
// get the decrypted steps of the flows they run (the worker's "autorun-steps", the popup's Play).
//
// The records hold vault = {v: 1, salt, iterations, check}: a PBKDF2-SHA-256 salt and round count,
// and check, a known text encrypted with the key, so any profile can tell whether a phrase is
// right. It is synced with the flows. Each fill step's value is stored as "enc:v1:<iv>:<data>"
// (AES-GCM, 256-bit key, random 12-byte IV per value, base64); a plain string is a value saved
// before the vault existed and is encrypted by the next write (sealForWrite below).
//
// The key itself lives only in this profile's chrome.storage.local under "vaultKey" =
// {salt, key}: the raw key bytes, tagged with the vault's salt so a key left from an older vault
// (the phrase was changed elsewhere) reads as locked instead of encrypting with the wrong key.
// Trade-off: chrome.storage can only hold JSON, not a non-extractable CryptoKey, so the raw bytes
// sit on disk in the profile (like a remembered password would); anyone who can read this
// profile's files can read the values. What it protects is the synced copy, the shared file of the
// local app and export files, and other profiles that don't know the phrase. The worker makes
// chrome.storage.local readable by extension pages and the worker only (setAccessLevel), so the
// key is out of reach of content scripts too.
// Types: types/model.d.ts (Vault, VaultKeyEntry).

const SEALED = "enc:v1:"
const CHECK_TEXT = "auto-flow-vault"
const VAULT_KEY = "vaultKey"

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

// The raw 256-bit key for a phrase.
/** @param {string} phrase @param {Uint8Array<ArrayBuffer>} salt @param {number} iterations */
async function deriveVaultBytes(phrase, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(phrase), "PBKDF2", false, ["deriveBits"])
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

// A new vault for phrase, and its raw key (to keep in chrome.storage.local).
/** @param {string} phrase @param {number} [iterations] @returns {Promise<{vault: Vault, raw: Uint8Array<ArrayBuffer>}>} */
async function createVault(phrase, iterations = 600000) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const raw = await deriveVaultBytes(phrase, salt, iterations)
    const check = await sealValue(await aesKey(raw), CHECK_TEXT)
    return {vault: {v: 1, salt: toB64(salt), iterations, check}, raw}
}

// The raw key when phrase is the vault's, else throws "Wrong unlock phrase".
/** @param {Vault} vault @param {string} phrase */
async function unlockVault(vault, phrase) {
    const raw = await deriveVaultBytes(phrase, fromB64(vault.salt), vault.iterations)
    try {
        if (await openValue(await aesKey(raw), vault.check) === CHECK_TEXT) return raw
    } catch {}
    throw new Error("Wrong unlock phrase")
}

/** @param {Vault} vault @param {Uint8Array} raw @returns {VaultKeyEntry} */
function keyEntry(vault, raw) {
    return {salt: vault.salt, key: toB64(raw)}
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
// another vault, or damaged), for changing the phrase or exporting; otherwise it stays sealed and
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

// The guard on every write of the records from an extension page or the worker (store.js): once
// a vault exists, no plain value is ever written. Plain values in patch are encrypted with this
// profile's key; locked, the write is refused. Without a vault, values are written as they are
// (records from before this feature, and the recorder's steps until a phrase is set).
// readVault: the saved vault, read only when patch has plain values and doesn't carry one.
/** @param {RecordsPatch} patch @param {() => Promise<Vault | undefined>} readVault @returns {Promise<RecordsPatch>} */
async function sealForWrite(patch, readVault) {
    if (!hasPlainValues(patch)) return patch
    const vault = "vault" in patch ? patch.vault : await readVault()
    if (!vault) return patch
    const key = await vaultKeyFor(vault)
    if (!key) throw new Error("This profile is locked: unlock it to save values")
    return {...patch, ...await sealRecords(patch, key)}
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
    isSealed, createVault, unlockVault, keyEntry, aesKey, vaultKeyFor, hasPlainValues,
    sealRecords, openRecords, sealForWrite, isLockedFlow, openRunSteps,
})
