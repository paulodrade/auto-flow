// The encrypted fill values (src/vault.js): the phrase check, value round trips, the write guard,
// what auto-run gets while locked, two profiles sharing one synced vault, and export/import with
// a vault. Each "profile" is a vm context with its own chrome.storage.local over shared records.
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
    // What lib/vault.ts does on set-up and unlock, minus the UI.
    ctx.setUp = async (records, phrase) => {
        const {vault, raw} = await ctx.createVault(phrase, FAST)
        Object.assign(records, await ctx.sealRecords(records, await ctx.aesKey(raw)), {vault})
        local.vaultKey = ctx.keyEntry(vault, raw)
    }
    ctx.unlock = async (records, phrase) => { local.vaultKey = ctx.keyEntry(records.vault, await ctx.unlockVault(records.vault, phrase)) }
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

test("values round-trip, each with its own IV, and nothing plain is left", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records, "correct horse")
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
    const {vault} = await profile().createVault("p")
    assert.equal(vault.iterations, 600000)
})

test("a wrong phrase is refused", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records, "right")
    await assert.rejects(p.unlockVault(records.vault, "wrong"), {message: "Wrong unlock phrase"})
})

test("the write guard: plain values are encrypted once a vault exists, refused while locked", async () => {
    const p = profile()
    const records = legacy()
    assert.deepEqual(plain(await p.sealForWrite(records, async () => undefined)), legacy(), "no vault: written as they are")
    await p.setUp(records, "pw")
    const edit = {flows: {...records.flows, "https://c.com": {n: {name: "New", created: 3, steps: [fill("#x", "typed")]}}}}
    const sealed = await p.sealForWrite(edit, async () => records.vault)
    assert.equal(p.hasPlainValues(sealed), false)
    assert.equal(sealed.flows["https://a.com/form"].f.steps[0].value, records.flows["https://a.com/form"].f.steps[0].value, "sealed values are kept as they are")
    const key = await p.vaultKeyFor(records.vault)
    assert.equal((await p.openRecords(sealed, key)).flows["https://c.com"].n.steps[0].value, "typed")
    // Clicks only: no read of the vault at all, nothing to refuse.
    const clicks = {flows: {"https://d.com": {d: {steps: [click("#d")]}}}}
    assert.equal(await p.sealForWrite(clicks, async () => { throw new Error("not read") }), clicks)
    // Locked (no key here, or a key from an older vault): a plain value is never written.
    delete p.local.vaultKey
    await assert.rejects(p.sealForWrite(edit, async () => records.vault), {message: "This profile is locked: unlock it to save values"})
    p.local.vaultKey = {salt: "c3RhbGU=", key: "AAAA"}
    await assert.rejects(p.sealForWrite(edit, async () => records.vault), /locked/)
})

test("auto-run while locked runs the click-only flows and skips the fill flows whole", async () => {
    const p = profile()
    const records = legacy()
    await p.setUp(records, "pw")
    const unlocked = plain(await p.openRunSteps(records, "https://a.com/form"))
    assert.deepEqual(unlocked.map(s => [s.selector, s.value]), [["#name", "Ana"], ["#go", ""], ["#ok", ""]], "decrypted right before running")
    delete p.local.vaultKey
    const locked = plain(await p.openRunSteps(records, "https://a.com/form"))
    assert.deepEqual(locked.map(s => s.selector), ["#ok"])
    // A value this key can't open (from another vault, or damaged) skips its flow too.
    await p.unlock(records, "pw")
    records.flows["https://a.com/form"].f.steps[0].value = "enc:v1:AAAAAAAAAAAAAAAA:AAAA"
    assert.deepEqual(plain(await p.openRunSteps(records, "https://a.com/form")).map(s => s.selector), ["#ok"])
    assert.equal(p.isLockedFlow(plain(p.listFlows(records))[0], false), true, "and its card shows locked")
})

test("two profiles share one synced vault: the second is locked until the phrase is entered", async () => {
    const synced = legacy() // chrome.storage.sync, the same for both
    const a = profile(), b = profile()
    await a.setUp(synced, "shared phrase")
    assert.equal(await b.vaultKeyFor(synced.vault), null, "B has no key: locked")
    assert.deepEqual(plain(await b.openRunSteps(synced, "https://a.com/form")).map(s => s.selector), ["#ok"])
    await assert.rejects(b.unlock(synced, "nope"), {message: "Wrong unlock phrase"})
    await b.unlock(synced, "shared phrase")
    assert.deepEqual(plain(await b.openRecords(synced, await b.vaultKeyFor(synced.vault))).flows, legacy().flows)
    // A value B saves, A reads.
    Object.assign(synced, await b.sealForWrite({flows: {...synced.flows, "https://e.com": {e: {steps: [fill("#e", "from B")]}}}}, async () => synced.vault))
    assert.equal((await a.openRecords(synced, await a.vaultKeyFor(synced.vault))).flows["https://e.com"].e.steps[0].value, "from B")
    // A changes the phrase (lib/vault.ts changePhrase): B's key is for the old vault, so B reads as locked.
    const opened = await a.openRecords(synced, await a.vaultKeyFor(synced.vault), true)
    const {vault, raw} = await a.createVault("new phrase", FAST)
    Object.assign(synced, await a.sealRecords(opened, await a.aesKey(raw)), {vault})
    a.local.vaultKey = a.keyEntry(vault, raw)
    assert.equal(await b.vaultKeyFor(synced.vault), null)
    await b.unlock(synced, "new phrase")
    assert.equal((await b.openRecords(synced, await b.vaultKeyFor(synced.vault))).flows["https://e.com"].e.steps[0].value, "from B")
})

test("export decrypts values into the passphrase file; import encrypts them with the other profile's key", async () => {
    const a = profile(), b = profile()
    const recordsA = legacy()
    await a.setUp(recordsA, "phrase A")
    // ExportDialog: values decrypted (strictly), the vault left out, then the v1 file as before.
    const {vault, ...rest} = recordsA
    const file = JSON.parse(JSON.stringify(await encryptExport(plain(await a.openRecords(rest, await a.vaultKeyFor(vault), true)), "export pw", FAST)))
    assert.equal(file.version, 1)
    const imported = await decryptExport(file, "export pw")
    assert.equal(imported.vault, undefined)
    assert.equal(b.hasPlainValues(imported), true)
    // ImportDialog on B, which has its own phrase: importRecords, then the write guard encrypts.
    const recordsB = {flows: {"https://z.com": {z: {steps: [click("#z")]}}}}
    await b.setUp(recordsB, "phrase B")
    Object.assign(recordsB, await b.sealForWrite(b.importRecords(recordsB, imported), async () => recordsB.vault))
    assert.equal(b.hasPlainValues(recordsB), false)
    const openB = plain(await b.openRecords(recordsB, await b.vaultKeyFor(recordsB.vault)))
    assert.deepEqual(openB.flows["https://a.com/form"], legacy().flows["https://a.com/form"])
    assert.deepEqual(openB.flows["https://b.com"]["0"].steps, legacy().autos["https://b.com"], "the old page shape too")
    // A strict open refuses values it can't decrypt, so an export never holds ciphertext.
    await assert.rejects(a.openRecords(recordsB, await a.vaultKeyFor(recordsA.vault), true), /can't be decrypted/)
})
