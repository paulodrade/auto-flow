// The service worker's message routing (src/service_worker.js), loaded in vm with a stubbed
// chrome: storage requests from content scripts, the manual run's session key and "Open flow
// to fix". Usage: node --test test/worker.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v ?? null)) // vm objects come from another realm

// A storage area like chrome.storage.*: get(null | key | [keys]), set, remove.
function area(data) {
    return {
        get: async keys => keys == null ? {...data} : Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])),
        set: async o => { Object.assign(data, o) },
        remove: async keys => { for (const k of [].concat(keys)) delete data[k] },
    }
}

function loadWorker({openPopup = async () => {}} = {}) {
    const listeners = {}
    const on = name => ({addListener: fn => (listeners[name] ||= []).push(fn)})
    const sync = {}, local = {}, session = {}
    const popups = []
    // Every runtime.onX event the worker listens to, without listing them here.
    const runtime = new Proxy({id: "self-id"}, {
        get: (t, k) => k in t ? t[k] : typeof k === "string" && k.startsWith("on") ? (t[k] = on(k)) : undefined,
    })
    const chrome = {
        runtime,
        contextMenus: {removeAll: done => done(), create() {}, onClicked: on("menu")},
        action: {openPopup: async opts => { popups.push(opts); return openPopup(opts) }},
        tabs: {onRemoved: on("tabRemoved"), onUpdated: on("tabUpdated")},
        scripting: {executeScript: async () => [{result: false}]},
        storage: {sync: area(sync), local: area(local), session: area(session)},
    }
    const ctx = {chrome, console: {log() {}, warn() {}}, location: {protocol: "chrome-extension:"}, URL, crypto, TextEncoder, TextDecoder, btoa, atob}
    ctx.globalThis = ctx
    ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(src(f), ctx))
    vm.createContext(ctx)
    vm.runInContext(src("service_worker.js"), ctx)

    // Delivers a message like chrome.runtime.sendMessage: the answer, or undefined when no
    // listener keeps the channel open.
    function send(message, sender = {id: "self-id", tab: {id: 7, windowId: 3}}) {
        return new Promise(resolve => {
            let open = false
            for (const fn of listeners.onMessage || []) if (fn(message, sender, resolve) === true) open = true
            if (!open) resolve(undefined)
        }).then(plain)
    }
    return {send, sync, local, session, popups, ctx}
}

test("content scripts read and write records through the worker", async () => {
    const w = loadWorker()
    const flows = {"https://a.com": {"0": {steps: ["#go"], created: 0}}}
    assert.deepEqual(await w.send({type: "store", op: "set", obj: {flows}}), {}) // {data: undefined}
    assert.deepEqual(w.sync.flows, flows, "without the native host the worker writes this profile's storage")
    assert.deepEqual(await w.send({type: "store", op: "get", keys: "flows"}), {data: {flows}})
    assert.deepEqual(await w.send({type: "store", op: "get"}), {data: {flows}})
})

test("a manual run keeps its tab's session key", async () => {
    const w = loadWorker()
    assert.equal(await w.send({type: "play-started", which: "all"}), null)
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {"playing:7": {which: "all"}})
    await w.send({type: "play-ended"})
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {})
    await w.send({type: "play-started", which: "all"}, {id: "self-id"}) // not from a tab: ignored
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {})
})

test("Open flow to fix ends the run, keeps the request and opens the popup", async () => {
    const w = loadWorker()
    w.session["playing:7"] = {which: "all"}
    const fix = {url: "https://a.com", id: "0", index: 1, field: "selector", message: "not found"}
    assert.deepEqual(await w.send({type: "fix-step", fix}), {opened: true})
    assert.deepEqual(plain(w.session), {})
    const {at, ...kept} = w.local.fixStep
    assert.deepEqual(kept, fix)
    assert.equal(typeof at, "number")
    assert.deepEqual(plain(w.popups), [{windowId: 3}])

    const failing = loadWorker({openPopup: async () => { throw new Error("no window") }})
    assert.deepEqual(await failing.send({type: "fix-step", fix}), {opened: false})
    assert.deepEqual(failing.local.fixStep.url, fix.url, "the request waits for the user to open the popup")
})

test("storage requests from elsewhere or with a bad payload are refused", async () => {
    const w = loadWorker()
    const refused = /^Storage request refused: /
    for (const [message, sender] of [
        [{type: "store", op: "get"}, {id: "other-extension", tab: {id: 1}}],
        [{type: "store", op: "get"}, {}],
        [{type: "store", op: "drop"}, undefined],
        [{type: "store", op: "get", keys: [1]}, undefined],
        [{type: "store", op: "set", obj: "x"}, undefined],
        [{type: "store", op: "set", obj: [1]}, undefined],
        [{type: "store", op: "edit-steps", target: {url: "u"}, edit: {clear: true}}, undefined],
        [{type: "store", op: "edit-steps", target: {url: "u", id: "0"}, edit: {step: {selector: 3}}}, undefined],
    ]) assert.match((await w.send(message, sender)).error, refused, JSON.stringify(message))
    assert.deepEqual(plain(w.sync), {}, "nothing written")
})

test("step edits from the picker and the recorder are applied one at a time", async () => {
    const w = loadWorker()
    const target = {url: "https://a.com", id: "f", name: "F", created: 1}
    const step = selector => ({action: "click", selector, value: "", delay: 0})
    w.sync.flows = {"https://a.com": {f: {name: "F", created: 1, steps: [step("#old")]}}}
    assert.deepEqual(await w.send({type: "store", op: "edit-steps", target, edit: {clear: true}}), {data: {count: 0}})
    // Sent together: without the queue both would read the same steps and one would be lost.
    const replies = await Promise.all(["#1", "#2", "#3"].map(s =>
        w.send({type: "store", op: "edit-steps", target, edit: {step: step(s), mergeFill: true}})))
    assert.deepEqual(replies, [{data: {count: 1}}, {data: {count: 2}}, {data: {count: 3}}])
    assert.deepEqual(plain(w.sync.flows), {"https://a.com": {f: {name: "F", created: 1, steps: [step("#1"), step("#2"), step("#3")]}}})
    await w.send({type: "store", op: "edit-steps", target, edit: {step: step("#picked"), at: 1, was: "#2"}})
    assert.deepEqual(plain(w.sync.flows["https://a.com"].f.steps).map(s => s.selector), ["#1", "#picked", "#3"])
})

test("auto-run gets the decrypted steps of the page it runs on, never the locked flows", async () => {
    const w = loadWorker()
    const page = {id: "self-id", url: "https://a.com/form?x=1", tab: {id: 7, windowId: 3}}
    const fill = (selector, value) => ({action: "fill", selector, value, delay: 0})
    const click = selector => ({action: "click", selector, value: "", delay: 0})
    w.sync.flows = {
        "https://a.com/form": {f: {created: 1, steps: [fill("#n", "Ana")]}, c: {created: 2, steps: [click("#ok")]}},
        "https://other.com": {o: {created: 3, steps: [click("#o")]}},
    }
    w.local.settings = {stepTimeout: 4}
    w.sync.maxAttempts = {"https://a.com": 5}
    // No vault yet: plain values run as before, with the site's attempts and the settings.
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => [s.selector, s.value]), [["#n", "Ana"], ["#ok", ""]])
    assert.deepEqual(await w.send({type: "autorun"}, page).then(r => [r.maxAttempts, r.settings]), [5, {stepTimeout: 4}])
    // A vault set in this profile: what is stored is encrypted, what the page gets is not.
    const {vault, raw} = await w.ctx.createVault("pw", 1000)
    w.local.vaultKey = w.ctx.keyEntry(vault, raw)
    assert.deepEqual(await w.send({type: "store", op: "set", obj: {vault, flows: w.sync.flows}}), {})
    assert.match(w.sync.flows["https://a.com/form"].f.steps[0].value, /^enc:v1:/, "the worker's writes encrypt")
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.value), ["Ana", ""])
    // Locked: the fill flow is left out, the click-only one still runs; a plain value can't be written.
    delete w.local.vaultKey
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.selector), ["#ok"])
    const edit = {type: "store", op: "edit-steps", target: {url: "https://a.com/form", id: "c"}, edit: {step: fill("#x", "typed"), mergeFill: true}}
    assert.match((await w.send(edit)).error, /locked/)
    assert.equal(JSON.stringify(w.sync).includes("typed"), false)
    // Paused, from another extension, or from a page that isn't a web page: nothing.
    w.local.pausedAll = true
    assert.deepEqual(await w.send({type: "autorun"}, page), {steps: []})
    delete w.local.pausedAll
    assert.deepEqual(await w.send({type: "autorun"}, {...page, id: "other"}), {steps: []})
    assert.deepEqual(await w.send({type: "autorun"}, {...page, url: "chrome://settings"}), {steps: []})
})
