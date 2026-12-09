// Native messaging host for Auto Flow: keeps the extension's records in one
// JSON file shared by every Chrome profile on this machine.
// Protocol: each message is a 4-byte little-endian length followed by that many bytes of JSON.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import "../src/records-data.js" // mergeRecords(), shared with the extension

const dir = path.join(os.homedir(), ".config", "auto-flow")
const file = path.join(dir, "rules.json")

function read() {
    try {
        return {exists: true, data: JSON.parse(fs.readFileSync(file, "utf8"))}
    } catch (err) {
        if (err.code === "ENOENT") return {exists: false, data: {}}
        throw err
    }
}

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v)

function save(data) {
    fs.mkdirSync(dir, {recursive: true})
    // Write to a temp file and rename it over the old one, so a reader never sees half a file.
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, file)
    return {ok: true, data}
}

function handle(msg) {
    if (msg?.op === "ping") return {ok: true, data: {version: 1}} // the extension's "is it installed" check
    if (msg?.op === "get") return {ok: true, ...read()}
    if (msg?.op === "set" || msg?.op === "merge") {
        if (!isObject(msg.data)) throw new Error(msg.op + " needs an object in data")
        const current = read().data
        return save(msg.op === "set" ? {...current, ...msg.data} : globalThis.mergeRecords(current, msg.data))
    }
    throw new Error("unknown op: " + msg?.op)
}

function send(reply) {
    const body = Buffer.from(JSON.stringify(reply))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(body.length)
    process.stdout.write(Buffer.concat([header, body]))
}

let buffer = Buffer.alloc(0)
process.stdin.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        const length = buffer.readUInt32LE(0)
        const raw = buffer.subarray(4, 4 + length).toString("utf8")
        buffer = buffer.subarray(4 + length)
        try {
            send(handle(JSON.parse(raw)))
        } catch (err) {
            send({ok: false, error: String(err.message || err)})
        }
    }
})
// Nothing else keeps the process alive, so it exits on its own once Chrome closes stdin.
