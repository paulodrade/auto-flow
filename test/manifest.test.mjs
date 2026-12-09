// Every file the extension loads by path exists: the ones in manifest.json, the ones injected
// with executeScript({files: [...]}) and the service worker's importScripts. A moved or renamed
// script otherwise only fails in Chrome. npm run package also checks the zip it just made
// (CHECK_PACKAGE=1; skipped otherwise, since a later build makes an old zip stale). Usage: node --test test/manifest.test.mjs
import {test} from "node:test"
import {execFileSync} from "node:child_process"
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
        .filter(f => /\.(js|jsx|mjs|ts|tsx)$/.test(f)).map(f => path.join("src", f))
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

// script.js reads defaultSettings from records-data.js, so every way it gets into a page (the content
// scripts, the popup's Play on a tab without them, Record) must load records-data.js before it.
test("script.js always comes after records-data.js", () => {
    const lists = manifest.content_scripts.map(c => c.js || [])
    for (const file of fs.readdirSync(path.join(root, "src"), {recursive: true}).filter(f => /\.(js|jsx|ts|tsx)$/.test(f))) {
        const text = fs.readFileSync(path.join(root, "src", file), "utf8")
        for (const [, list] of text.matchAll(/files:\s*\[([^\]]*)\]/g)) lists.push([...list.matchAll(/"([^"]+)"/g)].map(m => m[1]))
    }
    const withScript = lists.filter(list => list.includes("src/script.js"))
    assert.ok(withScript.length >= 3, "found the content scripts, Play and Record")
    for (const list of withScript)
        assert.ok(list.indexOf("src/records-data.js") > -1 && list.indexOf("src/records-data.js") < list.indexOf("src/script.js"), list.join(", "))
})

const zip = path.join(root, "auto-flow.zip")
test("the package holds what the extension loads and nothing else", {skip: !process.env.CHECK_PACKAGE && "run by npm run package"}, () => {
    const listed = execFileSync("unzip", ["-Z1", zip], {encoding: "utf8"}).split("\n").filter(f => f && !f.endsWith("/"))
    const missing = referencedFiles().map(f => f.split("?")[0]).filter(f => !listed.includes(f))
    assert.deepEqual(missing, [])
    const built = fs.readdirSync(path.join(root, "ui"), {recursive: true})
        .map(f => path.join("ui", f)).filter(f => fs.statSync(path.join(root, f)).isFile())
    assert.deepEqual(built.filter(f => !listed.includes(f)), [], "the whole built UI")
    const allowed = /^(manifest\.json|ui\/.+|images\/icon-(16|48|128)\.png|src\/[^/]+\.js)$/
    assert.deepEqual(listed.filter(f => !allowed.test(f)), [], "no sources, tests or docs")
})
