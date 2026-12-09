// Plain data transforms for the stored records, kept free of DOM and chrome.* so
// they can be tested with node (test/records.test.mjs). Used by the popup UI (src/popup), the
// content scripts (autorun.js: autorunSteps; script.js: defaultSettings), the service worker (the
// picker's and the recorder's step edits) and the native host's merge. Classic script: the content
// scripts load it, the popup injects it again before Play, Target and Record.
// Shape: flows = {pageKey: {flowId: flow}}, flow = {name, steps, created, disabled?},
// step = {action: "click"|"fill", selector, value, delay} (older steps are a bare selector
// string); maxAttempts = {origin: n}, per site, so it is never tied to one flow's steps.
// Flows are keyed by id inside their page rather than in a list, so the host's add-only
// merge folds the same flow from two profiles together instead of keeping two copies.
// Before 1.3 there was one flow per page: autos = {pageKey: [step, ...]}, disabled =
// {pageKey: true}. migrate() turns that into the page's flow "0"; it is applied on every
// write (and by the host's merge), so old records move over the first time anything is saved.
// Only function declarations at the top: the picker and the recorder inject this file again
// into pages that already have it as a content script, where a second const would throw.
// Types: types/model.d.ts.
// @ts-check

// Steps saved before actions existed are a bare selector string or {selector, delay}.
/** @param {StoredStep} step @returns {Step} */
function normalize(step) {
    if (typeof step === "string") step = {selector: step}
    return {action: "click", value: "", delay: 0, ...step}
}

// The records with every old-shape page moved into flows; autos and disabled come back
// empty so writing the result clears them. A page that already has flow "0" keeps it.
/** @param {Records} data @returns {MigratedRecords} */
function migrate(data) {
    const flows = {...data.flows}
    for (const [url, steps] of Object.entries(data.autos || {})) {
        if (flows[url]?.["0"]) continue
        /** @type {StoredFlow} */
        const flow = {steps, created: 0}
        if ((data.disabled || {})[url]) flow.disabled = true
        flows[url] = {...flows[url], "0": flow}
    }
    return {...data, flows, autos: {}, disabled: {}}
}

// Every flow, one entry each, by page then creation order; steps normalized.
/** @param {Records} data @returns {Flow[]} */
function listFlows(data) {
    const {flows} = migrate(data)
    return Object.keys(flows).sort().flatMap(url => Object.entries(flows[url])
        .map(([id, flow]) => ({
            url, id,
            name: flow.name || "",
            steps: (flow.steps || []).map(normalize),
            disabled: !!flow.disabled,
            created: flow.created || 0,
        }))
        .sort((a, b) => a.created - b.created))
}

// What runs on page load: the steps of every enabled flow matching the page, flow after
// flow in creation order, as one run so max attempts is counted once per load. Each step
// carries source = {url, id, index}: the flow and position it came from, so a manual run
// can point the popup at a failed step. skip: flows to leave out (locked ones, see vault.js).
/** @param {Records} data @param {string} pageUrl @param {(flow: Flow) => boolean} [skip] @returns {RunStep[]} */
function autorunSteps(data, pageUrl, skip = () => false) {
    return listFlows(data)
        .filter(flow => !flow.disabled && urlMatches(pageUrl, flow.url) && !skip(flow))
        .sort((a, b) => a.created - b.created) // stable: same-age flows keep page order
        .flatMap(flow => flow.steps.map((step, index) => ({...step, source: {url: flow.url, id: flow.id, index}})))
}

// Each change returns the keys to write back with store.set (whole top-level values).
/** @param {Records} data @param {PageKey} url @param {FlowId} id @param {StoredFlow | null} flow @returns {RecordsPatch & {flows: Record<PageKey, StoredPage>}} */
function withFlow(data, url, id, flow) {
    const patch = migrate(data)
    const page = {...patch.flows[url]}
    if (flow) page[id] = flow
    else delete page[id]
    if (Object.keys(page).length) patch.flows[url] = page
    else delete patch.flows[url]
    return {flows: patch.flows, autos: {}, disabled: {}}
}

/** @param {Records} data @param {PageKey} url @param {FlowId} id */
function deleteFlow(data, url, id) {
    return withFlow(data, url, id, null)
}

// The URL screen's Clear all: every flow saved under that exact key. Wildcard keys that
// also match the page belong to other pages too, so they stay.
/** @param {Records} data @param {PageKey} url @returns {RecordsPatch} */
function deleteUrl(data, url) {
    const {flows} = migrate(data)
    delete flows[url]
    return {flows, autos: {}, disabled: {}}
}

// Puts flows in a new run order (order: [{url, id}], first runs first) by handing their
// creation times back out in that order. Times only ever go up from the smallest one, so
// flows outside the list keep their place relative to each other.
/** @param {Records} data @param {{url: PageKey, id: FlowId}[]} order @returns {RecordsPatch} */
function reorderFlows(data, order) {
    const patch = migrate(data)
    const times = order.map(({url, id}) => patch.flows[url]?.[id]?.created || 0).sort((a, b) => a - b)
    let previous = -Infinity
    order.forEach(({url, id}, i) => {
        const flow = patch.flows[url]?.[id]
        if (!flow) return
        const created = Math.max(times[i], previous + 1) // same-age flows (old records are all 0) get spread out
        patch.flows[url] = {...patch.flows[url], [id]: {...flow, created}}
        previous = created
    })
    return {flows: patch.flows, autos: {}, disabled: {}}
}

// What an editor's Save writes for one flow: its name, steps, enabled state and, when
// it was changed, the site's max attempts. A flow with no steps stays (Delete removes it).
/** @param {Records} data @param {PageKey} url @param {FlowId} id @param {EditorValues} values @returns {RecordsPatch} */
function applyEditor(data, url, id, {name, steps, enabled, created, origin, maxAttempts}) {
    /** @type {StoredFlow} */
    const flow = {name, steps, created}
    if (!enabled) flow.disabled = true
    /** @type {RecordsPatch} */
    const patch = withFlow(data, url, id, flow)
    if (origin && maxAttempts) patch.maxAttempts = {...data.maxAttempts, [origin]: maxAttempts}
    return patch
}

// The picker and the recorder change one flow's steps on their own: change gets the
// saved steps (normalized) and returns the new list. target = {url, id, name, created,
// disabled}, used to recreate the flow if it was deleted meanwhile.
/** @param {Records} data @param {FlowTarget} target @param {(steps: Step[]) => Step[]} change @returns {RecordsPatch} */
function changeSteps(data, target, change) {
    const saved = migrate(data).flows[target.url]?.[target.id]
    /** @type {StoredFlow} */
    const flow = saved || {name: target.name, created: target.created, ...(target.disabled ? {disabled: true} : {})}
    return withFlow(data, target.url, target.id, {...flow, steps: change((flow.steps || []).map(normalize))})
}

// The picker's and the recorder's change to a flow's steps, as data rather than a function so
// the service worker can apply it in its own read-modify-write (functions can't be messaged).
// {clear}: no steps (a recording starts the flow over). {step, mergeFill}: the recorder appends
// step, or updates the last one when both fill the same field (keeping its delay). {step, at,
// was}: the picker puts step at index at, double-checked against the selector that row had
// (was) in case the list changed since; not found (or a new row, at -1), it is appended.
/** @param {Step[]} steps @param {StepEdit} edit @returns {Step[]} */
function editSteps(steps, {clear, step: maybeStep, mergeFill, at, was}) {
    if (clear) return []
    const step = /** @type {Step} */ (maybeStep) // every edit but clear has one (the worker checks)
    const last = steps[steps.length - 1]
    if (mergeFill && step.action === "fill" && last?.action === "fill" && last.selector === step.selector)
        return [...steps.slice(0, -1), {...step, delay: last.delay}]
    if (mergeFill) return [...steps, step]
    let i = at ?? -1
    if (i < 0 || steps[i]?.selector !== was) i = was ? steps.findIndex(s => s.selector === was) : -1
    return i >= 0 ? steps.map((s, j) => j === i ? step : s) : [...steps, step]
}

// The Settings page's defaults, for whatever the user didn't set (chrome.storage.local "settings").
// Here because every runtime that needs them loads this file: the popup UI, the content scripts,
// and the Play on a tab without content scripts, where the popup injects it before script.js.
// A function, not a const: see the top of this file.
/** @returns {Settings} */
function defaultSettings() {
    return {defaultDelay: 100, maxAttempts: 3, stepTimeout: 10} // ms, runs, seconds
}

// The site a page key belongs to, or null for a wildcard key that isn't a URL.
/** @param {string} url @returns {Origin | null} */
function originOf(url) {
    try { return new URL(url).origin } catch { return null }
}

// The host permission a page key's auto-run needs, as a match pattern ("https://example.com/*"),
// or null when the key can't be one. Access is per site, so the path is dropped. A wildcard key keeps
// what a match pattern can say: "*" as the scheme (http and https), "*.example.com" (the domain and
// its subdomains) or "*" alone (every site) as the host. Any other "*" in the host
// ("https://ex*.com/...") has no match pattern, so such a flow can't get auto-run.
/** @param {PageKey} key @returns {string | null} */
function sitePattern(key) {
    const m = /^(\*|https?):\/\/([^/]+)/.exec(key)
    if (!m || m[2] !== "*" && !/^(\*\.)?[^*]+$/.test(m[2])) return null
    return `${m[1]}://${m[2]}/*`
}

// The sites auto-run needs access to: one pattern per site with at least one enabled flow.
/** @param {Records} data @returns {string[]} */
function autorunSites(data) {
    return [...new Set(listFlows(data).filter(flow => !flow.disabled).map(flow => sitePattern(flow.url)))]
        .filter(/** @returns {p is string} */ p => !!p).sort()
}

// Folds extra into base without ever dropping or changing a record: lists are unioned
// (base order first, then new items; identical items once), objects are merged key by key,
// and where both hold a plain value base wins. Both sides are first moved to the multi-flow
// shape (migrate), so an old one-flow-per-page record folds into that page's first flow
// instead of beside it. Used by the native host (profiles folding into the shared file);
// Import uses importRecords instead, which never changes a flow that is already saved.
/** @param {Records} base @param {Records} extra @returns {MigratedRecords} */
function mergeRecords(base, extra) {
    return union(migrate(base), migrate(extra))
}

// Import: adds the flows the saved records lack, whole. A flow already saved (same page key
// and id) is kept exactly as it is, even when the file holds another version of it, so an
// import never appends or changes steps. maxAttempts is added only for sites without one.
// Returns the keys to write; old one-flow-per-page records on either side are migrated first.
/** @param {Records} base @param {Records} extra @returns {MigratedRecords} */
function importRecords(base, extra) {
    const saved = migrate(base)
    const incoming = migrate(extra)
    const flows = {...saved.flows}
    for (const [url, page] of Object.entries(incoming.flows)) flows[url] = {...page, ...flows[url]}
    return {flows, autos: {}, disabled: {}, maxAttempts: {...incoming.maxAttempts, ...saved.maxAttempts}}
}

// Whether data has the stored records shape, old or new, so an imported file can't write
// anything else: a plain object whose flows (after migrate) hold flow objects with a list
// of steps, and whose maxAttempts holds positive whole numbers.
/** @param {unknown} data @returns {data is Records} */
function isRecords(data) {
    if (!isObject(data)) return false
    if (["flows", "autos", "disabled", "maxAttempts"].some(key => key in data && !isObject(data[key]))) return false
    if (!Object.values(data.autos || {}).every(Array.isArray)) return false
    if (!Object.values(data.maxAttempts || {}).every(n => Number.isInteger(n) && n > 0)) return false
    return Object.values(migrate(data).flows).every(page => isObject(page) && Object.values(page).every(flow =>
        isObject(flow) && (flow.name === undefined || typeof flow.name === "string")
        && (flow.steps === undefined || Array.isArray(flow.steps) && flow.steps.every(isStep))))
}

// A saved step: a bare selector (old records) or a step object with a known action.
/** @param {unknown} step @returns {step is StoredStep} */
function isStep(step) {
    if (typeof step === "string") return true
    return isObject(step) && typeof step.selector === "string" && [undefined, "click", "fill"].includes(step.action)
}

/** @param {any} base @param {any} extra @returns {any} */
function union(base, extra) {
    if (base === undefined) return extra
    if (Array.isArray(base) && Array.isArray(extra)) {
        const seen = new Set(base.map(canonical))
        return [...base, ...extra.filter(item => !seen.has(canonical(item)) && seen.add(canonical(item)))]
    }
    if (isObject(base) && isObject(extra)) {
        const out = {...base}
        for (const key of Object.keys(extra)) out[key] = union(base[key], extra[key])
        return out
    }
    return base
}

/** @param {unknown} v @returns {v is Record<string, any>} */
function isObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v)
}

// JSON with sorted keys, so {a, b} and {b, a} count as the same step.
/** @param {unknown} v */
function canonical(v) {
    return JSON.stringify(v, (_, x) => isObject(x) ? Object.fromEntries(Object.entries(x).sort()) : x)
}

// Set on globalThis: the bundled popup UI and the native host import this file as a
// module, where declarations aren't global.
Object.assign(globalThis, {
    normalize, migrate, listFlows, autorunSteps, deleteFlow, deleteUrl, reorderFlows, applyEditor, changeSteps, editSteps, originOf,
    mergeRecords, importRecords, isRecords, isStep, defaultSettings, sitePattern, autorunSites,
})
