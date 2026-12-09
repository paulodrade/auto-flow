// Backward compatibility of the stored records: one fixture per shape ever written, run through
// every transform in src/records-data.js with exact expected output. If one of these changes, a
// user's saved flows would read or write differently. Usage: node --test test/storage-compat.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v)) // vm objects come from another realm
const r = vm.createContext({URL})
vm.runInContext(src("match.js"), r)
vm.runInContext(src("records-data.js"), r)

const click = (selector, delay = 0) => ({action: "click", selector, value: "", delay})
const fill = (selector, value, delay = 0) => ({action: "fill", selector, value, delay})

// Before 1.3, steps before actions existed: bare selector strings, one flow per page.
const legacyStrings = {
    autos: {"https://a.com/login": ["#user", "#go"], "https://b.com": ["#ok"]},
    disabled: {"https://b.com": true},
    maxAttempts: {"https://a.com": 4},
}
// Before 1.3, steps with a delay but no action yet.
const legacyObjects = {
    autos: {"https://c.com": [{selector: "#one", delay: 300}, {selector: "#two"}]},
    disabled: {},
}
// 1.3+: several flows per page.
const current = {
    flows: {
        "https://a.com/login": {
            "f1": {name: "Login", created: 10, steps: [fill("#user", "me"), click("#go", 200)]},
            "f2": {name: "Off", created: 20, disabled: true, steps: [click("#off")]},
        },
        "https://a.com/*": {"w": {name: "Wild", created: 15, steps: [click("#wild")]}},
    },
    autos: {}, disabled: {},
    maxAttempts: {"https://a.com": 2},
}
// Mixed: migrated flows plus old records left over (one for a page that already has flow "0").
const mixed = {
    flows: {"https://a.com/login": {"0": {name: "Kept", created: 0, steps: [click("#kept")]}}},
    autos: {"https://a.com/login": ["#ignored"], "https://d.com": ["#d"]},
    disabled: {"https://d.com": true},
}

test("listFlows reads every shape", () => {
    assert.deepEqual(plain(r.listFlows(legacyStrings)), [
        {url: "https://a.com/login", id: "0", name: "", steps: [click("#user"), click("#go")], disabled: false, created: 0},
        {url: "https://b.com", id: "0", name: "", steps: [click("#ok")], disabled: true, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows(legacyObjects)), [
        {url: "https://c.com", id: "0", name: "", steps: [click("#one", 300), click("#two")], disabled: false, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows(current)), [
        {url: "https://a.com/*", id: "w", name: "Wild", steps: [click("#wild")], disabled: false, created: 15},
        {url: "https://a.com/login", id: "f1", name: "Login", steps: [fill("#user", "me"), click("#go", 200)], disabled: false, created: 10},
        {url: "https://a.com/login", id: "f2", name: "Off", steps: [click("#off")], disabled: true, created: 20},
    ])
    assert.deepEqual(plain(r.listFlows(mixed)), [
        {url: "https://a.com/login", id: "0", name: "Kept", steps: [click("#kept")], disabled: false, created: 0},
        {url: "https://d.com", id: "0", name: "", steps: [click("#d")], disabled: true, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows({})), [])
})

test("autorunSteps runs enabled matching flows in creation order", () => {
    const run = (data, url) => plain(r.autorunSteps(data, url))
    assert.deepEqual(run(legacyStrings, "https://a.com/login?x=1#h"), [
        {...click("#user"), source: {url: "https://a.com/login", id: "0", index: 0}},
        {...click("#go"), source: {url: "https://a.com/login", id: "0", index: 1}},
    ])
    assert.deepEqual(run(legacyStrings, "https://b.com/"), [], "an old disabled page stays off")
    assert.deepEqual(run(legacyObjects, "https://c.com"), [
        {...click("#one", 300), source: {url: "https://c.com", id: "0", index: 0}},
        {...click("#two"), source: {url: "https://c.com", id: "0", index: 1}},
    ])
    assert.deepEqual(run(current, "https://a.com/login"), [
        {...fill("#user", "me"), source: {url: "https://a.com/login", id: "f1", index: 0}},
        {...click("#go", 200), source: {url: "https://a.com/login", id: "f1", index: 1}},
        {...click("#wild"), source: {url: "https://a.com/*", id: "w", index: 0}},
    ])
    assert.deepEqual(run(mixed, "https://a.com/login"), [{...click("#kept"), source: {url: "https://a.com/login", id: "0", index: 0}}])
    assert.deepEqual(run(mixed, "https://d.com"), [])
})

test("applyEditor writes one flow and migrates the rest", () => {
    assert.deepEqual(plain(r.applyEditor(legacyStrings, "https://a.com/login", "0",
        {name: "Named", steps: [click("#go")], enabled: false, created: 0, origin: "https://a.com", maxAttempts: 7})), {
        flows: {
            "https://a.com/login": {"0": {name: "Named", steps: [click("#go")], created: 0, disabled: true}},
            "https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 7},
    })
    assert.deepEqual(plain(r.applyEditor(current, "https://a.com/login", "f3", {name: "New", steps: [], enabled: true, created: 30})), {
        flows: {...current.flows, "https://a.com/login": {...current.flows["https://a.com/login"], f3: {name: "New", steps: [], created: 30}}},
        autos: {}, disabled: {},
    })
})

test("changeSteps edits a flow's saved steps, normalized", () => {
    const append = steps => [...steps, click("#new")]
    assert.deepEqual(plain(r.changeSteps(legacyObjects, {url: "https://c.com", id: "0"}, append)), {
        flows: {"https://c.com": {"0": {steps: [click("#one", 300), click("#two"), click("#new")], created: 0}}},
        autos: {}, disabled: {},
    })
    assert.deepEqual(plain(r.changeSteps(mixed, {url: "https://d.com", id: "0"}, append)).flows["https://d.com"],
        {"0": {steps: [click("#d"), click("#new")], created: 0, disabled: true}})
    assert.deepEqual(plain(r.changeSteps(current, {url: "https://n.com", id: "x", name: "Gone", created: 5, disabled: true}, append)).flows["https://n.com"],
        {x: {name: "Gone", created: 5, disabled: true, steps: [click("#new")]}}, "a deleted flow is recreated from the target")
})

test("reorderFlows hands creation times out in the new order", () => {
    const patch = plain(r.reorderFlows(mixed, [{url: "https://d.com", id: "0"}, {url: "https://a.com/login", id: "0"}]))
    assert.deepEqual(patch, {
        flows: {
            "https://a.com/login": {"0": {name: "Kept", created: 1, steps: [click("#kept")]}},
            "https://d.com": {"0": {steps: ["#d"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
    })
    const order = plain(r.reorderFlows(current, [{url: "https://a.com/login", id: "f2"}, {url: "https://a.com/login", id: "f1"}]))
    assert.deepEqual([order.flows["https://a.com/login"].f2.created, order.flows["https://a.com/login"].f1.created], [10, 20])
})

test("deleteUrl clears one key, migrating the rest", () => {
    assert.deepEqual(plain(r.deleteUrl(legacyStrings, "https://a.com/login")), {
        flows: {"https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}}},
        autos: {}, disabled: {},
    })
    assert.deepEqual(Object.keys(plain(r.deleteUrl(current, "https://a.com/login")).flows), ["https://a.com/*"], "wildcard keys stay")
})

test("mergeRecords unions old and new shapes step by step", () => {
    assert.deepEqual(plain(r.mergeRecords(current, legacyStrings)), {
        flows: {
            ...current.flows,
            "https://a.com/login": {...current.flows["https://a.com/login"], "0": {steps: ["#user", "#go"], created: 0}},
            "https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 2},
    })
    assert.deepEqual(plain(r.mergeRecords(mixed, {autos: {"https://a.com/login": ["#more"]}})).flows["https://a.com/login"]["0"].steps,
        [click("#kept"), "#more"])
})

test("transforms never mutate their input", () => {
    const before = JSON.stringify([legacyStrings, legacyObjects, current, mixed])
    for (const data of [legacyStrings, legacyObjects, current, mixed]) {
        r.listFlows(data)
        r.migrate(data)
        r.deleteUrl(data, "https://a.com/login")
        r.changeSteps(data, {url: "https://a.com/login", id: "0"}, s => [...s, click("#z")])
        r.mergeRecords(data, current)
    }
    assert.equal(JSON.stringify([legacyStrings, legacyObjects, current, mixed]), before)
})
