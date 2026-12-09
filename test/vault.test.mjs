// The encrypted fill values (src/vault.js): the generated key, value round trips, the write guard
// (key made on the first value, locked flows untouchable), what auto-run gets while locked, two
// profiles sharing one synced vault, a new key, and export/import with a vault. Each "profile" is a vm context with its own chrome.storage.local over shared records.
// Usage: node --test test/vault.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"
import {encryptExport, decryptExport} from "../src/popup/lib/crypto.ts"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v ?? null)) // vm objects come from another realm
const FAST = 1000 // the real 600000 would make every case slow

// One Chrome profile: its own local storage (where the key lives), the shared records passed in.
function profile() {
    const local = {}
    const chrome = {storage: {local: {
        get: async key => key in local ? {[key]: local[key]} : {},
        set: async o => { Object.assign(local, o) },
        remove: async key => { delete local[key] },
    }}}
    const ctx = vm.createContext({URL, crypto, TextEncoder, TextDecoder, btoa, atob, chrome})
    for (const file of ["match.js", "records-data.js", "vault.js"]) vm.runInContext(src(file), ctx)
    // A vault made the way the first saved value makes it, minus the slow KDF.
    ctx.setUp = async records => {
        const code = ctx.generateKey()
        const {vault, raw} = await ctx.createVault(code, FAST)
        Object.assign(records, await ctx.sealRecords(records, await ctx.aesKey(raw)), {vault})
        local.vaultKey = ctx.keyEntry(vault, raw, code)
        return code
    }
    // What lib/vault.ts unlock does, minus the UI.
    ctx.unlock = async (records, input) => {
        const {code, raw} = await ctx.unlockVault(records.vault, input)
        local.vaultKey = ctx.keyEntry(records.vault, raw, code)
    }
    // store.js write: the guard, then the patch written over the shared records.
    // replaceVault: "Generate a new key" (lib/vault.ts newKey).
    ctx.write = async (records, patch, read = async () => ({...records}), replaceVault = false) =>
        Object.assign(records, await ctx.sealForWrite(patch, read, async p => { Object.assign(records, p) }, replaceVault))
    ctx.local = local
    return ctx
}

const click = (selector, delay = 0) => ({action: "click", selector, value: "", delay})
const fill = (selector, value, delay = 0) => ({action: "fill", selector, value, delay})
// Plain values as saved before this feature: a fill flow, a click-only flow, and a pre-1.3 page.
const legacy = () => ({
    flows: {"https://a.com/form": {
        f: {name: "Fill", created: 1, steps: [fill("#name", "Ana"), click("#go")]},
        c: {name: "Clicks", created: 2, steps: [click("#ok")]},
    }},
    autos: {"https://b.com": [fill("#q", "old")]},
    maxAttempts: {"https://a.com": 2},
})
const fillValues = records => JSON.stringify(records).match(/"value":"[^"]+"/g)

const KEY_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/

test("generated keys: 8 symbols of the 32-symbol alphabet, about evenly spread", () => {
    const p = profile()
    const counts = {}
    for (let i = 0; i < 4000; i++) {
        const code = p.generateKey()
        assert.match(code, KEY_RE)
        for (const c of code) counts[c] = (counts[c] || 0) + 1
    }
    assert.equal(Object.keys(counts).length, 32, "every symbol shows up")
    // 32000 symbols, 1000 expected each; a biased pick (e.g. modulo over a non-divisor) shows as outliers.
    for (const [c, n] of Object.entries(counts)) assert.ok(n > 820 && n < 1180, `${c}: ${n}`)
})

test("keys are read with or without the dash, any case, spaces around; look-alikes are refused", () => {
    const p = profile()
    assert.equal(p.parseKey("abcd-efgh"), "ABCDEFGH")
    assert.equal(p.parseKey("  ABCDEFGH \n"), "ABCDEFGH")
    assert.equal(p.parseKey("aB2c-D3e4"), "AB2CD3E4")
    for (const bad of ["ABCD-EFG", "ABCD-EFGHJ", "ABCD-EFG0", "ABCD-EFGO", "ABCD-EFG1", "ABCD-EFGI", "ABCD EFGH", ""]) assert.equal(p.parseKey(bad), null, bad)
    assert.equal(p.formatKey("ABCDEFGH"), "ABCD-EFGH")
})

test("values round-trip, each with its own IV, and nothing plain is left", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records)
    assert.equal(records.vault.v, 1)
    assert.equal(records.vault.iterations, FAST)
    for (const v of fillValues(records)) assert.match(v, /"value":"enc:v1:[^:]+:[^:]+"/)
    assert.ok(!JSON.stringify(records).includes("Ana") && !JSON.stringify(records).includes("old"))
    assert.equal(p.hasPlainValues(records), false)
    const key = await p.vaultKeyFor(records.vault)
    assert.deepEqual(plain(await p.openRecords(records, key)), {...legacy(), vault: plain(records.vault)})
    // The same text twice gives two different ciphertexts.
    const twice = await p.sealRecords({flows: {u: {x: {steps: [fill("#a", "same"), fill("#b", "same")]}}}}, key)
    const [one, two] = twice.flows.u.x.steps.map(s => s.value)
    assert.notEqual(one, two)
})

test("the default is 600000 PBKDF2 rounds", async () => {
    const {vault} = await profile().createVault("ABCDEFGH")
    assert.equal(vault.iterations, 600000)
})

test("a wrong or malformed key is refused", async () => {
    const p = profile()
    const records = legacy()
    const code = await p.setUp(records)
    const other = code.startsWith("A") ? "B" + code.slice(1) : "A" + code.slice(1)
    await assert.rejects(p.unlockVault(records.vault, other), {message: "That key doesn't match"})
    await assert.rejects(p.unlockVault(records.vault, "nope"), {message: "That key doesn't match"})
    assert.equal(plain(await p.unlockVault(records.vault, p.formatKey(code).toLowerCase())).code, code)
})

test("the first saved value makes the key silently: stored in this profile, values encrypted", async () => {
    const p = profile()
    const records = {flows: {"https://c.com": {c: {steps: [click("#c")]}}}}
    await p.write(records, {flows: {...records.flows}}) // clicks only: no key needed
    assert.equal(records.vault, undefined)
    await p.write(records, legacy())
    assert.equal(records.vault.iterations, 600000)
    assert.match(p.local.vaultKey.code, KEY_RE)
    assert.equal(p.local.vaultKey.salt, records.vault.salt)
    assert.equal(p.hasPlainValues(records), false)
    assert.deepEqual(plain(await p.openRecords(records, await p.vaultKeyFor(records.vault))).flows, legacy().flows)
    // The code shown in Settings opens the vault.
    assert.equal(plain(await p.unlockVault(records.vault, p.formatKey(p.local.vaultKey.code))).code, p.local.vaultKey.code)
})

test("a vault that arrives through sync before the key is made is used, not a second one", async () => {
    const synced = {flows: {}}
    const a = profile(), b = profile()
    await a.setUp(synced)
    const vault = synced.vault
    // B's first read still has no vault; the read again under the lock sees A's.
    let reads = 0
    const read = async () => reads++ === 0 ? {flows: {}} : {...synced}
    await assert.rejects(b.write(synced, {flows: {"https://n.com": {n: {steps: [fill("#n", "B's")]}}}}, read), /locked/)
    assert.equal(synced.vault, vault, "A's vault kept")
    assert.equal(b.local.vaultKey, undefined, "B made no key")
    assert.equal(JSON.stringify(synced).includes("B's"), false)
})

test("the write guard: plain values are encrypted once a vault exists, refused while locked", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records)
    const edit = {flows: {...records.flows, "https://c.com": {n: {name: "New", created: 3, steps: [fill("#x", "typed")]}}}}
    const sealed = await p.sealForWrite(edit, async () => records)
    assert.equal(p.hasPlainValues(sealed), false)
    assert.equal(sealed.flows["https://a.com/form"].f.steps[0].value, records.flows["https://a.com/form"].f.steps[0].value, "sealed values are kept as they are")
    const key = await p.vaultKeyFor(records.vault)
    assert.equal((await p.openRecords(sealed, key)).flows["https://c.com"].n.steps[0].value, "typed")
    // Nothing about flows: no read at all.
    assert.deepEqual(plain(await p.sealForWrite({maxAttempts: {x: 1}}, async () => { throw new Error("not read") })), {maxAttempts: {x: 1}})
    // Locked (no key here, or a key from an older vault): a plain value is never written.
    delete p.local.vaultKey
    await assert.rejects(p.sealForWrite(edit, async () => records), {message: "This profile is locked: enter the encryption key to save values"})
    p.local.vaultKey = {salt: "c3RhbGU=", key: "AAAA", code: "AAAAAAAA"}
    await assert.rejects(p.sealForWrite(edit, async () => records), /locked/)
})

test("locked: flows that fill values can't be deleted, cleared, edited, reordered or replaced", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records)
    const entry = p.local.vaultKey
    delete p.local.vaultKey
    const before = JSON.stringify(records)
    const fillFlow = records.flows["https://a.com/form"].f
    const refused = /flows that fill values can't be changed or removed/
    const tries = {
        "delete flow": p.deleteFlow(records, "https://a.com/form", "f"),
        "clear URL": p.deleteUrl(records, "https://a.com/form"),
        "delete the pre-1.3 page": p.deleteUrl(records, "https://b.com"),
        "delete all": {flows: {}, autos: {}},
        "edit a step": {flows: {...records.flows, "https://a.com/form": {...records.flows["https://a.com/form"], f: {...fillFlow, steps: [fillFlow.steps[0]]}}}},
        "rename": {flows: {...records.flows, "https://a.com/form": {...records.flows["https://a.com/form"], f: {...fillFlow, name: "x"}}}},
        "reorder": {flows: {...records.flows, "https://a.com/form": {...records.flows["https://a.com/form"], f: {...fillFlow, created: 9}}}},
        "new vault": {vault: {...records.vault, salt: "bmV3"}},
    }
    for (const [what, patch] of Object.entries(tries)) await assert.rejects(p.write(records, plain(patch)), refused, what)
    assert.equal(JSON.stringify(records), before, "nothing written")
    // The click-only flow and new click-only flows still change; an import keeps the locked ones.
    await p.write(records, p.deleteFlow(records, "https://a.com/form", "c"))
    assert.equal(records.flows["https://a.com/form"].c, undefined)
    await p.write(records, p.importRecords(records, {flows: {"https://a.com/form": {f: {name: "Other", created: 1, steps: [click("#z")]}}, "https://z.com": {z: {steps: [click("#z")]}}}}))
    assert.deepEqual(records.flows["https://a.com/form"].f, fillFlow)
    assert.ok(records.flows["https://z.com"])
    // With the key again, everything can change.
    p.local.vaultKey = entry
    await p.write(records, p.deleteFlow(records, "https://a.com/form", "f"))
    assert.equal(records.flows["https://a.com/form"]?.f, undefined)
})

test("auto-run while locked runs the click-only flows and skips the fill flows whole", async () => {
    const p = profile()
    const records = legacy()
    const code = await p.setUp(records)
    const unlocked = plain(await p.openRunSteps(records, "https://a.com/form"))
    assert.deepEqual(unlocked.map(s => [s.selector, s.value]), [["#name", "Ana"], ["#go", ""], ["#ok", ""]], "decrypted right before running")
    delete p.local.vaultKey
    const locked = plain(await p.openRunSteps(records, "https://a.com/form"))
    assert.deepEqual(locked.map(s => s.selector), ["#ok"])
    // A value this key can't open (from another vault, or damaged) skips its flow too.
    await p.unlock(records, code)
    records.flows["https://a.com/form"].f.steps[0].value = "enc:v1:AAAAAAAAAAAAAAAA:AAAA"
    assert.deepEqual(plain(await p.openRunSteps(records, "https://a.com/form")).map(s => s.selector), ["#ok"])
    assert.equal(p.isLockedFlow(plain(p.listFlows(records))[0], false), true, "and its card shows locked")
})

test("two profiles share one synced vault: locked until the key is entered; a new key re-encrypts", async () => {
    const synced = legacy() // chrome.storage.sync, the same for both
    const a = profile(), b = profile()
    const code = await a.setUp(synced)
    assert.equal(await b.vaultKeyFor(synced.vault), null, "B has no key: locked")
    assert.deepEqual(plain(await b.openRunSteps(synced, "https://a.com/form")).map(s => s.selector), ["#ok"])
    await assert.rejects(b.unlock(synced, "AAAA-AAAA"), {message: "That key doesn't match"})
    await b.unlock(synced, " " + a.formatKey(code).toLowerCase() + " ")
    assert.equal(b.local.vaultKey.code, code, "B can show the key too")
    assert.deepEqual(plain(await b.openRecords(synced, await b.vaultKeyFor(synced.vault))).flows, legacy().flows)
    // A value B saves, A reads.
    await b.write(synced, {flows: {...synced.flows, "https://e.com": {e: {steps: [fill("#e", "from B")]}}}})
    assert.equal((await a.openRecords(synced, await a.vaultKeyFor(synced.vault))).flows["https://e.com"].e.steps[0].value, "from B")
    // A generates a new key (lib/vault.ts newKey): every value encrypted again; B is locked out.
    const oldValue = synced.flows["https://e.com"].e.steps[0].value
    const opened = await a.openRecords(synced, await a.vaultKeyFor(synced.vault), true)
    const next = a.generateKey()
    const {vault, raw} = await a.createVault(next, FAST)
    const patch = {...await a.sealRecords(opened, await a.aesKey(raw)), vault}
    await assert.rejects(a.write(synced, patch), {message: "This profile's key doesn't match the shared flows' key"},
        "a write never replaces the saved vault on its own")
    await a.write(synced, patch, undefined, true)
    a.local.vaultKey = a.keyEntry(vault, raw, next)
    assert.notEqual(synced.flows["https://e.com"].e.steps[0].value, oldValue)
    assert.equal(await b.vaultKeyFor(synced.vault), null)
    await assert.rejects(b.unlock(synced, code), {message: "That key doesn't match"})
    await b.unlock(synced, next)
    assert.equal((await b.openRecords(synced, await b.vaultKeyFor(synced.vault))).flows["https://e.com"].e.steps[0].value, "from B")
    // Lock this profile: the key is forgotten, the flows read as locked again.
    delete b.local.vaultKey
    assert.equal(await b.vaultKeyFor(synced.vault), null)
})

test("export decrypts values into the passphrase file; import encrypts them with the other profile's key", async () => {
    const a = profile(), b = profile()
    const recordsA = legacy()
    await a.setUp(recordsA)
    // ExportDialog: values decrypted (strictly), the vault left out, then the v1 file as before.
    const {vault, ...rest} = recordsA
    const file = JSON.parse(JSON.stringify(await encryptExport(plain(await a.openRecords(rest, await a.vaultKeyFor(vault), true)), "export pw", FAST)))
    assert.equal(file.version, 1)
    const imported = await decryptExport(file, "export pw")
    assert.equal(imported.vault, undefined)
    assert.equal(b.hasPlainValues(imported), true)
    // ImportDialog on B, which has its own key: importRecords, then the write guard encrypts.
    const recordsB = {flows: {"https://z.com": {z: {steps: [click("#z")]}}}}
    await b.setUp(recordsB)
    await b.write(recordsB, b.importRecords(recordsB, imported))
    assert.equal(b.hasPlainValues(recordsB), false)
    const openB = plain(await b.openRecords(recordsB, await b.vaultKeyFor(recordsB.vault)))
    assert.deepEqual(openB.flows["https://a.com/form"], legacy().flows["https://a.com/form"])
    assert.deepEqual(openB.flows["https://b.com"]["0"].steps, legacy().autos["https://b.com"], "the old page shape too")
    // A strict open refuses values it can't decrypt, so an export never holds ciphertext.
    await assert.rejects(a.openRecords(recordsB, await a.vaultKeyFor(recordsA.vault), true), /can't be decrypted/)
})

test("first sharing: values sealed with this profile's key go decrypted, without its vault; locked refuses", async () => {
    const b = profile()
    const own = legacy()
    await b.setUp(own)
    const fileVault = {v: 1, salt: "file-salt", iterations: FAST, check: "x"}
    const sent = plain(await b.recordsToShare(own, fileVault))
    assert.equal(sent.vault, undefined)
    assert.deepEqual(sent.flows, legacy().flows, "values decrypted")
    assert.deepEqual(plain(await b.recordsToShare(own, own.vault)), plain(own), "same key: as it is")
    assert.deepEqual(plain(await b.recordsToShare(own, undefined)), plain(own), "no key in the file yet: as it is")
    delete b.local.vaultKey
    await assert.rejects(b.recordsToShare(own, fileVault), /enter this profile's encryption key first/)
})
