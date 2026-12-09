// Popup components rendered to HTML (react-dom/server), bundled on the fly with rolldown (vite's
// bundler), with a stubbed chrome. Usage: node --test test/ui.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import path from "node:path"
import assert from "node:assert/strict"
import {build} from "rolldown"

const root = path.resolve(import.meta.dirname, "..")
// Inside node_modules so the bundle's imports of react and Mantine resolve; removed after loading.
fs.mkdirSync(path.join(root, "node_modules/.cache"), {recursive: true})
const dir = fs.mkdtempSync(path.join(root, "node_modules/.cache/ui-test-"))
const entry = path.join(dir, "entry.tsx")
fs.writeFileSync(entry, `
import {renderToStaticMarkup} from "react-dom/server"
import {MantineProvider} from "@mantine/core"
import UrlRow from ${JSON.stringify(path.join(root, "src/popup/components/UrlRow.tsx"))}
export * as vaultState from ${JSON.stringify(path.join(root, "src/popup/lib/vault.ts"))}
export const render = (props: any) => renderToStaticMarkup(<MantineProvider><UrlRow url="https://a.com/x" count={2} onOpen={() => {}} {...props}/></MantineProvider>)
`)

// A stubbed chrome, and a stand-in for store.js (it keeps a store already on globalThis), so the
// popup's vault state can be driven: records, and whether the store writes go to answers.
const local = {}
const area = {
    get: async keys => keys == null ? {...local} : Object.fromEntries([].concat(keys).filter(k => k in local).map(k => [k, local[k]])),
    set: async o => { Object.assign(local, o) },
    remove: async keys => { for (const k of [].concat(keys)) delete local[k] },
}
globalThis.location = {protocol: "chrome-extension:"}
globalThis.chrome = {runtime: {}, storage: {sync: area, local: area, onChanged: {addListener() {}, removeListener() {}}}}
let records = {}
let hostDown = false
const writes = []
globalThis.store = {
    get: async () => structuredClone(records),
    readForVault: async () => { if (hostDown) throw new Error("Shared storage unavailable"); return structuredClone(records) },
    set: async patch => { writes.push(patch); Object.assign(records, structuredClone(patch)) },
}

const out = path.join(dir, "out.mjs")
await build({input: entry, cwd: root, platform: "node", transform: {jsx: "react-jsx"}, logLevel: "silent",
    output: {file: out, format: "esm"}, external: [/^node:/]})
const {render: renderRow, vaultState} = await import(out)
const render = Object.assign(renderRow, {vault: vaultState})
fs.rmSync(dir, {recursive: true, force: true})

test("All records: a URL with locked flows shows the orange lock with why, not a disabled trash", () => {
    const html = render({onDelete() {}, locked: true})
    assert.match(html, /aria-label="Locked: enter the encryption key to delete this page&#x27;s flows"/)
    assert.match(html, /role="button"/)
    assert.doesNotMatch(html, /Delete URL/)
    assert.doesNotMatch(html, /disabled/)
})

test("All records: an unlocked URL keeps its Delete button", () => {
    const html = render({onDelete() {}})
    assert.match(html, /aria-label="Delete URL"/)
    assert.doesNotMatch(html, /Locked/)
})

const fill = (selector, value) => ({action: "fill", selector, value, delay: 0})

test("an unlocked profile encrypts plain values (another profile's first merge) when it opens", async () => {
    const {createVault, keyEntry, aesKey, sealRecords} = globalThis
    const {vault, raw} = await createVault("ABCDEFGH", 1000)
    // A's own value sealed with the file's key, B's merged in plain (recordsToShare in vault.js).
    records = {vault, ...await sealRecords({flows: {"https://a.com": {mine: {created: 1, steps: [fill("#a", "kept")]}}}}, await aesKey(raw))}
    records.flows["https://a.com"].merged = {created: 2, steps: [fill("#b", "plain from B")]}
    local.vaultKey = keyEntry(vault, raw, "ABCDEFGH")
    writes.length = 0
    await render.vault.refreshVault()
    assert.equal(writes.length, 1)
    const values = JSON.stringify(records.flows)
    assert.equal(values.includes("plain from B"), false)
    assert.equal(values.includes("kept"), false)
    assert.equal(records.vault.salt, vault.salt, "same key")
})

test("no key is created on open while the store the write would go to does not answer", async () => {
    records = {flows: {"https://a.com": {r: {created: 1, steps: [fill("#a", "plain")]}}}}
    delete local.vaultKey
    hostDown = true
    writes.length = 0
    await assert.rejects(render.vault.refreshVault(), /Shared storage unavailable/)
    assert.equal(writes.length, 0)
    assert.equal(records.vault, undefined)
    assert.equal(local.vaultKey, undefined)
})
