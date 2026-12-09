// Self-test for the native host: runs host.mjs with this node against a throwaway HOME (never the
// real ~/.config/auto-flow) and checks ping/get/set/merge. host.sh only picks the node binary.
// Usage: node native/test-host.mjs
import {spawn} from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import assert from "node:assert/strict"

const home = fs.mkdtempSync(path.join(os.tmpdir(), "auto-flow-test-"))
const host = spawn(process.execPath, [path.join(import.meta.dirname, "host.mjs")], {env: {...process.env, HOME: home}})

const replies = []
let buffer = Buffer.alloc(0)
host.stdout.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        replies.push(JSON.parse(buffer.subarray(4, 4 + buffer.readUInt32LE(0))))
        buffer = buffer.subarray(4 + buffer.readUInt32LE(0))
    }
})
host.stderr.pipe(process.stderr)

function frame(msg) {
    const body = Buffer.from(JSON.stringify(msg))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(body.length)
    return Buffer.concat([header, body])
}

const rule = {"https://example.com/login": [{action: "click", selector: "#go", value: "", delay: 0}]}
host.stdin.write(frame({op: "ping"}))
host.stdin.write(frame({op: "get"}))
host.stdin.write(frame({op: "set", data: {autos: rule}}))
host.stdin.write(frame({op: "set", data: {disabled: {"https://example.com/login": true}}}))
host.stdin.write(frame({op: "get"}))
// A profile with A' (same page, one shared step in another key order, one new step), B, and
// its own settings, merged into the file holding A: nothing in the file changes or goes away.
const profile = {
    autos: {
        "https://example.com/login": [{delay: 0, value: "", selector: "#go", action: "click"}, {action: "fill", selector: "#user", value: "me", delay: 0}],
        "https://b.example/": ["#legacy"],
    },
    disabled: {"https://example.com/login": false, "https://b.example/": true},
    maxAttempts: {"https://b.example": 5},
}
host.stdin.write(frame({op: "merge", data: profile}))
host.stdin.write(frame({op: "merge", data: profile}))
// A profile already on several flows per page: same flow "0" with another name and one new
// step, plus a second flow. The file's name wins, the step and the flow are added.
const fill = {action: "fill", selector: "#pass", value: "x", delay: 100}
const multi = {flows: {"https://example.com/login": {
    "0": {name: "Mine", created: 0, steps: [rule["https://example.com/login"][0], fill]},
    "f2": {name: "Flow 2", created: 99, steps: [{action: "click", selector: "#ok", value: "", delay: 100}]},
}}}
host.stdin.write(frame({op: "merge", data: multi}))
// A profile still on the old shape merged after that: its steps land in flow "0", not beside it.
host.stdin.write(frame({op: "merge", data: {autos: {"https://example.com/login": ["#late"]}}}))
host.stdin.write(frame({op: "nope"}))
// One encryption key per file: a set or merge carrying another vault is refused, the file unchanged;
// only "Generate a new key" (set with replaceVault) replaces it.
const vaultA = {v: 1, salt: "salt-A", iterations: 1000, check: "enc:v1:a:a"}
const vaultB = {v: 1, salt: "salt-B", iterations: 1000, check: "enc:v1:b:b"}
const sealedB = {flows: {"https://k.example/": {k: {created: 5, steps: [{action: "fill", selector: "#k", value: "enc:v1:bb:bb", delay: 0}]}}}}
host.stdin.write(frame({op: "set", data: {vault: vaultA}}))              // no vault yet: taken
host.stdin.write(frame({op: "set", data: {vault: vaultB}}))              // another: refused
host.stdin.write(frame({op: "merge", data: {...sealedB, vault: vaultB}})) // another, by merge: refused
host.stdin.write(frame({op: "merge", data: {vault: vaultB}, replaceVault: true})) // merge never replaces
host.stdin.write(frame({op: "set", data: {vault: vaultA, maxAttempts: {"https://k.example": 2}}})) // the same: fine
host.stdin.write(frame({op: "merge", data: {vault: vaultA, autos: {}}}))  // the same, by merge: fine
host.stdin.write(frame({op: "set", data: {vault: vaultB}, replaceVault: true})) // Generate a new key
host.stdin.end()

const code = await new Promise(resolve => host.on("close", resolve))
try {
    for (const r of replies) console.log(JSON.stringify(r))
    assert.equal(code, 0, "host exits cleanly when stdin closes")
    assert.equal(replies.length, 17)
    assert.deepEqual(replies.shift(), {ok: true, data: {version: 1}}, "ping answers")
    assert.deepEqual(replies[0], {ok: true, exists: false, data: {}})
    assert.deepEqual(replies[1], {ok: true, data: {autos: rule}})
    assert.deepEqual(replies[2].data, {autos: rule, disabled: {"https://example.com/login": true}}, "set merges top-level keys")
    assert.deepEqual(replies[3], {ok: true, exists: true, data: replies[2].data})
    // Old one-flow-per-page records come out of a merge as each page's flow "0".
    const union = {
        flows: {
            "https://example.com/login": {"0": {created: 0, disabled: true,
                steps: [rule["https://example.com/login"][0], profile.autos["https://example.com/login"][1]]}},
            "https://b.example/": {"0": {created: 0, disabled: true, steps: ["#legacy"]}},
        },
        autos: {},
        disabled: {},
        maxAttempts: {"https://b.example": 5},
    }
    assert.deepEqual(replies[4], {ok: true, data: union}, "merge migrates, unions steps and keeps the file's settings")
    assert.deepEqual(replies[5], {ok: true, data: union}, "merging the same profile again changes nothing")
    const login = replies[6].data.flows["https://example.com/login"]
    assert.deepEqual(login["0"], {...union.flows["https://example.com/login"]["0"], name: "Mine",
        steps: [...union.flows["https://example.com/login"]["0"].steps, fill]}, "flow 0 gains the new step (and a name it had none of)")
    assert.deepEqual(login.f2, multi.flows["https://example.com/login"].f2, "a flow the file lacked is added whole")
    assert.deepEqual(replies[6].data.flows["https://b.example/"], union.flows["https://b.example/"], "other pages untouched")
    const final = replies[7].data
    assert.deepEqual(final.flows["https://example.com/login"]["0"].steps.at(-1), "#late", "an old record merged late joins flow 0")
    assert.deepEqual(Object.keys(final.flows["https://example.com/login"]).sort(), ["0", "f2"])
    assert.equal(replies[8].ok, false)
    const mismatch = {ok: false, error: "This profile's key doesn't match the shared flows' key"}
    assert.deepEqual(replies[9].data.vault, vaultA, "a file without a vault takes one")
    assert.deepEqual(replies[10], mismatch, "set with another vault refused")
    assert.deepEqual(replies[11], mismatch, "merge with another vault refused")
    assert.deepEqual(replies[12], mismatch, "replaceVault doesn't apply to merge")
    assert.deepEqual(replies[13].data.vault, vaultA)
    assert.equal(replies[13].data.flows["https://k.example/"], undefined, "the refused merge added nothing")
    assert.deepEqual(replies[14].data.vault, vaultA, "same vault by merge: accepted")
    assert.deepEqual(replies[15].data.vault, vaultB, "replaceVault on set replaces it")
    const final2 = replies[15].data
    const onDisk = JSON.parse(fs.readFileSync(path.join(home, ".config/auto-flow/rules.json"), "utf8"))
    assert.deepEqual(onDisk, final2)
    assert.deepEqual(fs.readdirSync(path.join(home, ".config/auto-flow")), ["rules.json"], "no temp file left behind")
    console.log("PASS")
} finally {
    fs.rmSync(home, {recursive: true, force: true})
}
