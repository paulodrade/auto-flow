// The service worker's message routing (src/service_worker.js), loaded in vm with a stubbed
// chrome: storage requests from content scripts, the manual run's session key and "Open flow
// to fix". Usage: node --test test/worker.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v ?? null)) // vm objects come from another realm
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise(setImmediate) }

// A storage area like chrome.storage.*: get(null | key | [keys]), set, remove.
function area(data) {
    return {
        get: async keys => keys == null ? {...data} : Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])),
        set: async o => { Object.assign(data, o) },
        remove: async keys => { for (const k of [].concat(keys)) delete data[k] },
    }
}

// granted: the host permissions this profile has (exact patterns; "*://*/*" covers every site).
function loadWorker({openPopup = async () => {}, granted = []} = {}) {
    const listeners = {}
    const on = name => ({addListener: fn => (listeners[name] ||= []).push(fn)})
    const sync = {}, local = {}, session = {}
    const popups = [], registered = [], removed = []
    // Every runtime.onX event the worker listens to, without listing them here.
    const runtime = new Proxy({id: "self-id"}, {
        get: (t, k) => k in t ? t[k] : typeof k === "string" && k.startsWith("on") ? (t[k] = on(k)) : undefined,
    })
    const chrome = {
        runtime,
        contextMenus: {removeAll: done => done(), create() {}, onClicked: on("menu")},
        action: {openPopup: async opts => { popups.push(opts); return openPopup(opts) }},
        tabs: {onRemoved: on("tabRemoved"), onUpdated: on("tabUpdated")},
        scripting: {
            executeScript: async () => [{result: false}],
            getRegisteredContentScripts: async ({ids}) => registered.filter(s => ids.includes(s.id)),
            registerContentScripts: async scripts => { registered.push(...scripts) },
            unregisterContentScripts: async ({ids}) => { registered.splice(0, Infinity, ...registered.filter(s => !ids.includes(s.id))) },
        },
        permissions: {
            contains: async ({origins}) => origins.every(o => granted.includes(o) || granted.includes("*://*/*")),
            remove: async ({origins}) => { granted.splice(0, Infinity, ...granted.filter(g => !origins.includes(g))); removed.push(...origins); return true },
            onAdded: on("permissionsAdded"), onRemoved: on("permissionsRemoved"),
        },
        storage: {sync: area(sync), local: area(local), session: area(session), onChanged: on("storageChanged")},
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
    // Fires a chrome event the worker listens to (onInstalled, permissions.onAdded…) and lets its work
    // (stubbed, so only promise hops) finish.
    const fire = async (name, ...args) => {
        for (const fn of listeners[name] || []) fn(...args)
        await settle()
    }
    return {send, sync, local, session, popups, ctx, registered, removed, granted, fire}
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
    // No key yet: plain values run as before, with the site's attempts and the settings.
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => [s.selector, s.value]), [["#n", "Ana"], ["#ok", ""]])
    assert.deepEqual(await w.send({type: "autorun"}, page).then(r => [r.maxAttempts, r.settings]), [5, {stepTimeout: 4}])
    // This profile's key: what is stored is encrypted, what the page gets is not.
    w.local.vaultKey = await w.ctx.createKey("ABCDEFGH", 1000)
    assert.deepEqual(await w.send({type: "store", op: "set", obj: {flows: w.sync.flows}}), {})
    assert.match(w.sync.flows["https://a.com/form"].f.steps[0].value, /^enc:v2:/, "the worker's writes encrypt")
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.value), ["Ana", ""])
    // Another key in its place (another profile's, say): the fill flow is locked and left out, the
    // click-only one still runs, and the locked flow can't be changed.
    w.local.vaultKey = await w.ctx.createKey("ABCDEFGJ", 1000)
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.selector), ["#ok"])
    const edit = {type: "store", op: "edit-steps", target: {url: "https://a.com/form", id: "f"}, edit: {step: fill("#x", "typed"), mergeFill: true}}
    assert.match((await w.send(edit)).error, /Locked flows can't be changed/)
    assert.equal(JSON.stringify(w.sync).includes("typed"), false)
    // Paused, from another extension, or from a page that isn't a web page: nothing.
    w.local.pausedAll = true
    assert.deepEqual(await w.send({type: "autorun"}, page), {steps: []})
    delete w.local.pausedAll
    assert.deepEqual(await w.send({type: "autorun"}, {...page, id: "other"}), {steps: []})
    assert.deepEqual(await w.send({type: "autorun"}, {...page, url: "chrome://settings"}), {steps: []})
})

test("a recorded value with no key yet makes the key silently and is stored encrypted", async () => {
    const w = loadWorker()
    w.sync.flows = {"https://a.com": {r: {created: 1, steps: []}}}
    const fill = {action: "fill", selector: "#n", value: "secret", delay: 0}
    const reply = await w.send({type: "store", op: "edit-steps", target: {url: "https://a.com", id: "r"}, edit: {step: fill, mergeFill: true}})
    assert.equal(reply.error, undefined)
    assert.match(w.local.vaultKey.code, /^[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(w.sync.keys[w.local.vaultKey.id].salt, w.local.vaultKey.salt)
    assert.match(w.sync.flows["https://a.com"].r.steps[0].value, /^enc:v2:/)
    assert.equal(JSON.stringify(w.sync).includes("secret"), false)
    assert.equal(JSON.stringify(w.sync).includes(w.local.vaultKey.code), false, "the key is never synced")
})

// Waits for something the worker does in the background (the real 600000-round key derivation).
async function until(check) {
    for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 20))
    assert.ok(check())
}

test("install makes this profile's key silently, even with flows synced in under another key", async () => {
    const w = loadWorker()
    w.sync.keys = {OTHERKEY: {salt: "OTHERKEYsalt", iterations: 1000, check: "x"}}
    w.sync.flows = {"https://a.com": {f: {created: 1, steps: [{action: "fill", selector: "#a", value: "enc:v2:OTHERKEY:i:d", delay: 0}]}}}
    await w.fire("onInstalled", {reason: "install"})
    await until(() => w.local.vaultKey)
    assert.match(w.local.vaultKey.code, /^[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(w.local.vaultKey.id, w.local.vaultKey.salt.replace(/\+/g, "-").replace(/\//g, "_").slice(0, 8))
    assert.equal(JSON.stringify(w.sync).includes(w.local.vaultKey.code), false, "nothing written to the records")
})

test("an update makes a key only when the records use none; otherwise the profile waits to adopt one", async () => {
    const waiting = loadWorker()
    waiting.sync.keys = {OTHERKEY: {salt: "OTHERKEYsalt", iterations: 1000, check: "x"}}
    waiting.sync.flows = {"https://a.com": {f: {created: 1, steps: [{action: "fill", selector: "#a", value: "enc:v2:OTHERKEY:i:d", delay: 0}]}}}
    await waiting.fire("onInstalled", {reason: "update"})
    await new Promise(r => setTimeout(r, 300))
    assert.equal(waiting.local.vaultKey, undefined)
    const fresh = loadWorker()
    fresh.sync.flows = {"https://a.com": {c: {created: 1, steps: [{action: "click", selector: "#a", value: "", delay: 0}]}}}
    await fresh.fire("onInstalled", {reason: "update"})
    await until(() => fresh.local.vaultKey)
})

test("the auto-run registration plan: granted sites registered, sites no flow needs given back", async () => {
    const {ctx} = loadWorker()
    const plan = (...args) => plain(ctx.autorunPlan(...args))
    assert.deepEqual(plan(["https://a.com/*", "https://b.com/*"], ["https://a.com/*"], []), {matches: ["https://a.com/*"], release: []})
    assert.deepEqual(plan(["https://a.com/*"], ["https://a.com/*"], ["https://a.com/*", "https://gone.com/*"]),
        {matches: ["https://a.com/*"], release: ["https://gone.com/*"]})
    assert.deepEqual(plan([], [], []), {matches: [], release: []})
})

test("auto-run scripts follow the records and the granted sites", async () => {
    const w = loadWorker({granted: ["https://a.com/*"]})
    const flow = (disabled = false) => ({steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1, ...(disabled ? {disabled} : {})})
    w.sync.flows = {"https://a.com/p": {f: flow()}, "https://b.com/p": {g: flow()}, "https://c.com/p": {h: flow(true)}}
    await w.fire("onInstalled", {reason: "install"})
    assert.deepEqual(plain(w.registered), [{id: "autorun", matches: ["https://a.com/*"], persistAcrossSessions: true,
        js: ["src/match.js", "src/records-data.js", "src/store.js", "src/overlay.js", "src/selector.js", "src/script.js", "src/autorun.js"]}])
    assert.deepEqual(plain(w.local.autorunSites), ["https://a.com/*", "https://b.com/*"], "b.com wants access, not granted yet")
    // b.com allowed (the notice's button): registered too.
    w.granted.push("https://b.com/*")
    await w.fire("permissionsAdded", {origins: ["https://b.com/*"]})
    assert.deepEqual(plain(w.registered[0].matches), ["https://a.com/*", "https://b.com/*"])
    // The last enabled flow of a.com deleted: unregistered and its access given back.
    delete w.sync.flows["https://a.com/p"]
    await w.send({type: "autorun-changed"}, {id: "self-id"})
    await settle()
    assert.deepEqual(plain(w.registered[0].matches), ["https://b.com/*"])
    assert.deepEqual(plain(w.removed), ["https://a.com/*"])
    // Every flow off: nothing registered.
    w.sync.flows = {"https://b.com/p": {g: flow(true)}}
    await w.fire("storageChanged", {flows: {}}, "sync")
    assert.deepEqual(plain(w.registered), [])
})

test("the update from all-sites access gives it back once and keeps flows on", async () => {
    const w = loadWorker({granted: ["*://*/*"]})
    const on = {steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1}
    w.sync.flows = {"https://a.com/p": {f: on}, "https://b.com/p": {g: on}}
    await w.fire("onInstalled", {reason: "update", previousVersion: "1.5.49"})
    assert.deepEqual(plain(w.removed), ["*://*/*"])
    assert.deepEqual(plain(w.registered), [], "no site allowed yet: nothing runs by itself")
    assert.deepEqual(plain(w.local.autorunSites), ["https://a.com/*", "https://b.com/*"], "what the popup's notice asks for")
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, undefined, "Auto-run stays on")
    // A later update, after the user allowed every site again in chrome://extensions: left alone.
    w.granted.push("*://*/*")
    await w.fire("onInstalled", {reason: "update", previousVersion: "1.5.50"})
    assert.deepEqual(plain(w.removed), ["*://*/*"])
    assert.deepEqual(plain(w.registered[0].matches), ["https://a.com/*", "https://b.com/*"])
    // A wildcard flow for every site keeps the grant.
    const wild = loadWorker({granted: ["*://*/*"]})
    wild.sync.flows = {"*://*/*": {f: on}}
    await wild.fire("onInstalled", {reason: "update"})
    assert.deepEqual(plain(wild.removed), [])
})

test("a switch's pending request turns the flow on once Chrome grants the site", async () => {
    const w = loadWorker()
    const off = {steps: [], created: 1, disabled: true}
    w.sync.flows = {"https://a.com/p": {f: off}}
    w.session.pendingAutorun = {url: "https://a.com/p", id: "f", pattern: "https://a.com/*", at: Date.now()}
    w.granted.push("https://a.com/*")
    await w.fire("permissionsAdded", {origins: ["https://b.com/*"]})
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, true, "another site: nothing")
    await w.fire("permissionsAdded", {origins: ["https://a.com/*"]})
    await new Promise(setImmediate)
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, undefined)
    assert.equal(w.session.pendingAutorun, undefined)
})
