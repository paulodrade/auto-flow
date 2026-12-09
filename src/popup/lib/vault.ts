// The encryption key as the extension pages see it (popup and records page): whether a vault exists
// and this profile holds its key, and the actions that change that. The crypto is in src/vault.js,
// shared with the service worker; the key itself is generated there on the first saved value.
// One state for the whole page, followed by every component.
import "../../vault.js"
import {useSyncExternalStore} from "react"
import {store} from "./records.ts"

export const {
    parseKey, formatKey, isSealed, createVault, unlockVault, keyEntry, aesKey, vaultKeyFor, hasPlainValues,
    sealRecords, openRecords, isLockedFlow, openRunSteps, generateKey,
} = globalThis
/** chrome.storage.local: this profile's key (VAULT_KEY in vault.js). */
const VAULT_KEY = "vaultKey"
/** chrome.storage.local: the key dialog opened on its own once and was closed. */
const PROMPT_KEY = "keyPromptDismissed"

/** none: no key yet (made on the first saved value); locked: a key exists but this profile doesn't
 * have it; unlocked: this profile holds the key. */
export type VaultStatus = "none" | "locked" | "unlocked"
interface VaultState {
    status: VaultStatus
    /** The 8-character key, while unlocked. */
    code: string | null
    /** The key dialog already opened on its own in this profile. */
    prompted: boolean
}

let state: VaultState | null = null
const watchers = new Set<() => void>()
function set(next: VaultState) {
    state = next
    watchers.forEach(w => w())
}

/** Reads the vault and this profile's key again. */
export async function refreshVault() {
    const [data, local] = await Promise.all([store.get(), chrome.storage.local.get<LocalStorage>([VAULT_KEY, PROMPT_KEY])])
    const entry = local[VAULT_KEY]
    const status: VaultStatus = !data.vault ? "none" : entry?.salt === data.vault.salt ? "unlocked" : "locked"
    set({status, code: status === "unlocked" ? entry!.code ?? null : null, prompted: !!local[PROMPT_KEY]})
    // Values saved before any key existed (an older version, or the local app's file), or added plain
    // by another profile's first merge into the shared file (recordsToShare in vault.js), don't wait
    // for the next save to get encrypted. Both read again from the store the write goes to: with
    // sharing on and the local app not answering, nothing is created or written (store.js readFrom).
    // Once per page: a failed write must not retry in a loop.
    if (writing || !hasPlainValues(data)) return
    if (status === "none" && !autoCreated) {
        autoCreated = true
        await createKeyNow()
    } else if (status === "unlocked" && !autoSealed) {
        autoSealed = true
        await sealPlainValues()
    }
}
let autoCreated = false
let autoSealed = false

/** Encrypts the plain values still in the records with this profile's key, if it holds the saved vault's. */
async function sealPlainValues() {
    const data = await store.readForVault!()
    const key = await vaultKeyFor(data.vault)
    if (key && hasPlainValues(data)) await store.set(await sealRecords(data, key))
}

// While this page writes a new vault and then its key, the records briefly hold a vault this
// profile has no key for: reading then would show "locked" for a moment (and reload the flows,
// dropping unsaved edits). The action reads the state itself once both are written.
let writing = false
async function whileWriting(job: () => Promise<void>) {
    writing = true
    try {
        await job()
    } finally {
        writing = false
        await refreshVault()
    }
}

// A key saved, forgotten or replaced here or in another page of this profile (the worker's
// recorder included), or a vault that arrived through Chrome sync.
function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (writing) return
    if (area === "local" && VAULT_KEY in changes || area === "sync" && "vault" in changes) refreshVault().catch(() => {})
}
function subscribe(watcher: () => void) {
    if (!watchers.size) {
        chrome.storage.onChanged.addListener(onChanged)
        refreshVault().catch(() => {})
    }
    watchers.add(watcher)
    return () => {
        watchers.delete(watcher)
        if (!watchers.size) chrome.storage.onChanged.removeListener(onChanged)
    }
}

/** The vault state, null until read. */
export const useVault = () => useSyncExternalStore(subscribe, () => state)

/** The flows' values as the editor shows them: decrypted with this profile's key where it can. */
export async function readOpenRecords(): Promise<Records> {
    const data = await store.get()
    return openRecords(data, await vaultKeyFor(data.vault))
}

/** A vault exists and this profile has no key for it, read fresh (not the page's state). */
export async function isProfileLocked() {
    const data = await store.get()
    return !!data.vault && !await vaultKeyFor(data.vault)
}

/** After values were saved: the write may have just created the vault (store.js), which the local
 * app's file doesn't announce like Chrome sync does. */
export function afterValuesSaved() {
    if (state?.status === "none") refreshVault().catch(() => {})
}

/** Checks the key as typed against the synced vault, keeps it in this profile, then encrypts any plain
 * value still in the records. Throws "That key doesn't match". */
export async function unlock(input: string) {
    const data = await store.get()
    if (!data.vault) throw new Error("No encryption key exists yet")
    const {code, raw} = await unlockVault(data.vault, input)
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(data.vault, raw, code)})
    if (hasPlainValues(data)) await store.set(await sealRecords(data, await aesKey(raw)))
    await refreshVault()
}

/** Forgets this profile's key: its values can't be read, edited or run until it is entered again. */
export async function lockProfile() {
    await chrome.storage.local.remove(VAULT_KEY)
    await refreshVault()
}

/** The key dialog was closed after opening on its own: it doesn't open by itself again here. */
export async function dismissKeyPrompt() {
    await chrome.storage.local.set({[PROMPT_KEY]: true})
    if (state) set({...state, prompted: true})
}

/** Creates the key now (Settings' Create key, or values still stored plain): every plain value is
 * encrypted with it. Does nothing when a vault already exists, e.g. one another profile made. */
export const createKeyNow = () => whileWriting(async () => {
    // Read from the store the vault will be written to: never decided from this profile's storage
    // while the shared file (which may hold a key already) doesn't answer.
    const data = await store.readForVault!()
    if (data.vault) return
    const code = generateKey()
    const {vault, raw} = await createVault(code)
    await store.set({...await sealRecords(data, await aesKey(raw)), vault})
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(vault, raw, code)})
})

/** A new key for every profile: all values are decrypted with this profile's key and encrypted with
 * the new one. Refused when one can't be decrypted, so no value is lost. Other profiles read as
 * locked until the new key is entered there. */
export const newKey = () => whileWriting(async () => {
    const data = await store.readForVault!()
    const key = await vaultKeyFor(data.vault)
    if (!key) throw new Error("Enter the encryption key first")
    const opened = await openRecords(data, key, true)
    const code = generateKey()
    const {vault, raw} = await createVault(code)
    // Records first, key second: if the write fails, the old key still opens the old values. The
    // moment in between reads as locked; whileWriting hides it from this page.
    await store.set({...await sealRecords(opened, await aesKey(raw)), vault}, {replaceVault: true})
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(vault, raw, code)})
})
