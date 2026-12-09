// Every file the extension loads by path exists: the ones in manifest.json, the ones injected
// with executeScript({files: [...]}) and the service worker's importScripts. A moved or renamed
// script otherwise only fails in Chrome. Usage: node --test test/manifest.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import path from "node:path"
import assert from "node:assert/strict"

const root = path.join(import.meta.dirname, "..")
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
const exists = file => fs.existsSync(path.join(root, file.split("?")[0]))

// The paths the extension loads, relative to its root.
function referencedFiles() {
    const files = [
        manifest.options_page,
        manifest.action.default_popup,
        manifest.background.service_worker,
        ...Object.values(manifest.icons),
        ...manifest.content_scripts.flatMap(c => c.js || []),
    ]
    const sources = fs.readdirSync(path.join(root, "src"), {recursive: true})
        .filter(f => /\.(js|jsx|mjs)$/.test(f)).map(f => path.join("src", f))
    for (const file of sources) {
        const text = fs.readFileSync(path.join(root, file), "utf8")
        for (const [, list] of text.matchAll(/files:\s*\[([^\]]*)\]/g))
            files.push(...[...list.matchAll(/"([^"]+)"/g)].map(m => m[1]))
        // importScripts paths are relative to the worker's folder.
        for (const [, list] of text.matchAll(/importScripts\(([^)]*)\)/g))
            files.push(...[...list.matchAll(/"([^"]+)"/g)].map(m => path.join(path.dirname(file), m[1])))
    }
    return [...new Set(files)]
}

test("every file the manifest and the scripts load exists", () => {
    const files = referencedFiles()
    assert.ok(files.includes("src/picker.js") && files.includes("src/recorder.js"), "found the executeScript lists")
    assert.ok(files.includes("src/store.js"), "found the importScripts list")
    // ui/ is the build output (npm run build); the package check makes sure it is in the zip.
    assert.deepEqual(files.filter(f => !f.startsWith("ui/") && !exists(f)), [])
})
