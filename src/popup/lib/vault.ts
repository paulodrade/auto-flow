// The unlock phrase as the extension pages see it (popup and records page): whether a vault exists
// and this profile holds its key, and the actions that change that. The crypto is in src/vault.js,
// shared with the service worker. One state for the whole page, followed by every component.
import "../../vault.js"
import {useSyncExternalStore} from "react"
import {store} from "./records.ts"

export const {
    isSealed, createVault, unlockVault, keyEntry, aesKey, vaultKeyFor, hasPlainValues,
    sealRecords, openRecords, isLockedFlow, openRunSteps,
} = globalThis
/** chrome.storage.local: this profile's key (VAULT_KEY in vault.js). */
const VAULT_KEY = "vaultKey"

/** none: no phrase set yet (values are plain); locked: a phrase exists but this profile hasn't
 * entered it; unlocked: this profile holds the key. */
export type VaultStatus = "none" | "locked" | "unlocked"
interface VaultState {
    status: VaultStatus
    /** No vault yet and the records hold plain values (saved before this feature, or recorded). */
    plain: boolean
    /** The user closed the first-use dialog without setting a phrase in this page. */
    declined: boolean
}

let state: VaultState | null = null
const watchers = new Set<() => void>()
function set(next: VaultState) {
    state = next
    watchers.forEach(w => w())
}

/** Reads the vault and this profile's key again. */
export async function refreshVault() {
    const [data, {[VAULT_KEY]: entry}] = await Promise.all([store.get(), chrome.storage.local.get<LocalStorage>(VAULT_KEY)])
    const status: VaultStatus = !data.vault ? "none" : entry?.salt === data.vault.salt ? "unlocked" : "locked"
    set({status, plain: !data.vault && hasPlainValues(data), declined: state?.declined ?? false})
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

// A key saved, forgotten or replaced here or in another page of this profile, or a vault that
// arrived through Chrome sync.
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

/** Sets the first unlock phrase: every plain value is encrypted, the check is synced, and the key
 * kept in this profile. Records first, key second: a key with no matching vault is just ignored. */
export const setUpVault = (phrase: string) => whileWriting(async () => {
    const data = await store.get()
    if (data.vault) throw new Error("An unlock phrase is already set")
    const {vault, raw} = await createVault(phrase)
    const key = await aesKey(raw)
    await store.set({...await sealRecords(data, key), vault})
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(vault, raw)})
})

/** Checks phrase against the synced vault, keeps the key in this profile, then encrypts any plain
 * value still in the records (saved before the phrase, or by an older version on another device). */
export async function unlock(phrase: string) {
    const data = await store.get()
    if (!data.vault) throw new Error("No unlock phrase is set")
    const raw = await unlockVault(data.vault, phrase)
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(data.vault, raw)})
    if (hasPlainValues(data)) await store.set(await sealRecords(data, await aesKey(raw)))
    await refreshVault()
}

/** Forgets this profile's key: its values can't be read, edited or run until it is unlocked again. */
export async function lockProfile() {
    await chrome.storage.local.remove(VAULT_KEY)
    await refreshVault()
}

/** A new phrase for every profile: all values are decrypted with this profile's key and encrypted
 * with the new one. Refused when one can't be decrypted, so no value is lost. Other profiles read
 * as locked until the new phrase is entered there. */
export const changePhrase = (phrase: string) => whileWriting(async () => {
    const data = await store.get()
    const key = await vaultKeyFor(data.vault)
    if (!key) throw new Error("Unlock this profile first")
    const opened = await openRecords(data, key, true)
    const {vault, raw} = await createVault(phrase)
    await store.set({...await sealRecords(opened, await aesKey(raw)), vault})
    await chrome.storage.local.set({[VAULT_KEY]: keyEntry(vault, raw)})
})

// The first-use dialog (VaultSetupDialog) registers here; ensureVault opens it.
let opener: (() => Promise<boolean>) | null = null
export function registerSetup(open: (() => Promise<boolean>) | null) { opener = open }

/** Before values are saved: true once a phrase exists (asking for it when there is none). auto: an
 * auto save, which doesn't ask again once the user closed the dialog in this page. */
export async function ensureVault(auto = false): Promise<boolean> {
    if (!state) await refreshVault()
    if (state!.status !== "none") return true
    if (auto && state!.declined) return false
    const done = opener ? await opener() : false
    if (!done) set({...state!, declined: true})
    return done
}
