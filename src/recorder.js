// Injected on demand from the popup (after store.js, records-data.js and selector.js): records
// what the user does on the page as steps of the flow in window.__autoFlowRecordTarget.flow.
// Clicks become "click" steps and edited fields become "fill" steps with their final
// value. The page reacts normally. Each step is saved as soon as it happens, so a click
// that navigates away keeps everything recorded so far. Stop with the bar's button or Esc (the bar comes from script.js).
(() => {
    // One at a time: no recording while a flow plays (its clicks would be recorded) or twice.
    if (window.__autoFlowRecording || window.__autoFlowPlaying) return
    window.__autoFlowRecording = true

    const {flow, clear} = window.__autoFlowRecordTarget
    const {unique, selectorFor} = globalThis.autoFlowSelector
    // Each step's delay is the time since the previous step, as the user took it (they may
    // have waited for something to load), rounded to 100 ms and at least 100 ms. The first
    // step has no previous one to measure from, so it gets the default delay from Settings
    // (firstDelay, sent by the popup).
    const MIN_DELAY = 100
    const firstDelay = window.__autoFlowRecordTarget.firstDelay ?? MIN_DELAY
    let lastAt = null
    const delaySince = at => lastAt === null ? firstDelay : Math.max(MIN_DELAY, Math.round((at - lastAt) / 100) * 100)
    // A fill is saved when the field loses focus, after the typing, which replay skips
    // (it fills at once), so its delay runs up to when the field got focus.
    const focusedAt = new WeakMap()
    let count = 0
    let saving = Promise.resolve()

    const bar = autoFlowBar("", () => stop())
    const show = () => bar.set(`● Auto Flow recording: ${count} ${count === 1 ? "step" : "steps"} (Esc stops)`)
    show()
    // A recording replaces the flow's steps. The popup leaves that to the recorder, so the steps
    // are only cleared once it is running (a failed injection loses nothing), and first in line,
    // before any recorded step is saved.
    if (clear) saving = store.editSteps(flow, {clear: true})
        .catch(err => bar.set("Auto Flow: couldn't clear the flow's steps: " + err.message))

    // The recorded steps under the bar, the player's list in reverse: a row is added per step as
    // it is recorded, with its delay (mm:ss.mmm). 4 rows show; it scrolls, kept at the newest.
    const ROW = 22, VISIBLE = 4
    const list = document.createElement("div")
    list.style.cssText = `display:none;max-height:${ROW * VISIBLE}px;overflow-y:auto;` +
        "font:12px/22px ui-monospace,SFMono-Regular,Menlo,monospace;color:#868e96"
    bar.bar.append(list)
    const clock = ms => {
        const pad = (n, w) => String(n).padStart(w, "0")
        return `${pad(Math.floor(ms / 60000), 2)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`
    }
    let lastRow = null
    function addRow(step, update) {
        const line = `✓ ${count}. ${step.action === "fill" ? "Fill" : "Click"} ${step.selector}`
        if (update && lastRow) { lastRow.text.textContent = line; return }
        const row = document.createElement("div")
        row.style.cssText = `display:flex;gap:8px;height:${ROW}px;white-space:nowrap`
        const text = document.createElement("span")
        text.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:420px"
        text.textContent = line
        const time = document.createElement("span")
        time.style.cssText = "min-width:64px;text-align:right"
        time.textContent = clock(step.delay)
        row.append(text, time)
        // Only the newest step is green; the earlier ones dim, like the player's pending rows.
        if (lastRow) lastRow.row.style.cssText += ";color:#868e96;opacity:.6"
        row.style.color = "#69db7c"
        list.append(row)
        list.style.display = "block"
        list.scrollTop = list.scrollHeight
        lastRow = {row, text}
    }

    // Text-like fields are recorded by their value, not by the click that focuses them.
    const TYPED = /^(text|email|password|search|tel|url|number|date|datetime-local|month|week|time|color|)$/
    const isTyped = el => el.matches("textarea, select") || (el.localName === "input" && TYPED.test(el.type))

    function add(step) {
        // Writes go one at a time; the service worker applies each to the flow as saved
        // (editSteps in records-data.js: editing the same field again only updates its value).
        saving = saving.then(async () => {
            const {count: total} = await store.editSteps(flow, {step, mergeFill: true})
            // The flow started empty, so its step count is the recorded count: unchanged means
            // the last fill was updated rather than a step added.
            const updated = total === count
            count = total
            addRow(step, updated)
            show()
        }).catch(err => bar.set("Auto Flow: couldn't save the step: " + err.message))
    }

    function selectorOf(el) {
        const selector = selectorFor(el)
        return unique(selector) ? selector : null
    }

    function onClick(e) {
        if (!e.isTrusted || bar.bar.contains(e.target)) return
        const el = e.target.closest("button, a, input, select, textarea, label, summary, [role=button], [role=link], [onclick]") || e.target
        if (isTyped(el)) return
        // A label's click is replayed by the browser on its control, which gets recorded instead.
        if (el.localName === "label" && el.control) return
        const selector = selectorOf(el)
        if (!selector) return
        const now = performance.now()
        add({action: "click", selector, value: "", delay: delaySince(now)})
        lastAt = now
    }

    function onChange(e) {
        const el = e.target
        if (!e.isTrusted || !(el instanceof Element) || !isTyped(el)) return
        const selector = selectorOf(el)
        if (!selector) return
        const now = performance.now()
        add({action: "fill", selector, value: el.value, delay: delaySince(focusedAt.get(el) ?? now)})
        lastAt = now
    }

    function onFocus(e) {
        if (e.target instanceof Element && isTyped(e.target)) focusedAt.set(e.target, performance.now())
    }

    let stopping = false
    async function stop() {
        if (stopping) return
        stopping = true
        window.removeEventListener("click", onClick, true)
        window.removeEventListener("change", onChange, true)
        window.removeEventListener("focusin", onFocus, true)
        await saving
        // The bar stays with the recorded steps; X (or Esc) closes it.
        bar.done(`Auto Flow: recorded ${count} ${count === 1 ? "step" : "steps"}`)
        window.__autoFlowRecording = false
    }

    window.addEventListener("click", onClick, true)
    window.addEventListener("change", onChange, true)
    window.addEventListener("focusin", onFocus, true)
})()
