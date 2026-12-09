// Injected on demand from the popup: highlights the element under the mouse and, on
// click, saves a CSS selector for it as a step of the flow in __autoFlowPickTarget.flow. Esc cancels.
(() => {
    if (window.__autoFlowPicking) return
    window.__autoFlowPicking = true

    const target = window.__autoFlowPickTarget
    const box = document.createElement("div")
    box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;" +
        "border:2px solid #0d6efd;background:rgba(13,110,253,.15);border-radius:3px;display:none"
    const toast = document.createElement("div")
    toast.style.cssText = "position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);" +
        "background:#212529;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:8px 14px;" +
        "border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.3);max-width:90vw;word-break:break-all"
    toast.textContent = target.action === "fill"
        ? "Auto Flow: click the field to auto-fill (Esc cancels)"
        : "Auto Flow: click the element to auto-click (Esc cancels)"
    document.documentElement.append(box, toast)

    // Clicks usually land on an icon or span inside the real control.
    function clickable(el) {
        const control = target.action === "fill"
            ? "input, textarea, select, [contenteditable]"
            : "button, a, input, select, label, summary, [role=button], [role=link], [onclick]"
        return el.closest(control) || el
    }

    const {unique, selectorFor} = globalThis.autoFlowSelector

    function onMove(e) {
        if (e.target === toast) return
        const r = clickable(e.target).getBoundingClientRect()
        Object.assign(box.style, {display: "block", top: r.top + "px", left: r.left + "px",
            width: r.width + "px", height: r.height + "px"})
    }

    // Swallow the whole press so the page never reacts to the picking click.
    function block(e) {
        e.preventDefault()
        e.stopImmediatePropagation()
    }

    function onClick(e) {
        block(e)
        if (e.target === toast) return
        const selector = selectorFor(clickable(e.target))
        stop()
        if (!unique(selector)) return flash("Auto Flow: couldn't build a unique selector for that element, nothing saved")
        save(selector)
    }

    function onKey(e) {
        if (e.key !== "Escape") return
        block(e)
        stop()
        flash("Auto Flow: picking cancelled")
    }

    async function save(selector) {
        const rule = {action: target.action, selector, value: target.value, delay: target.delay}
        // The popup saved the flow just before picking and sent the row's position in it
        // (-1 for a new row); the selector double-checks it, in case the list changed since.
        await store.set(changeSteps(await store.get(), target.flow, rules => {
            let i = target.index ?? -1
            if (i < 0 || rules[i]?.selector !== target.selector)
                i = target.selector ? rules.findIndex(r => r.selector === target.selector) : -1
            if (i >= 0) rules[i] = rule
            else rules.push(rule)
            return rules
        }))
        flash("Auto Flow saved: " + selector)
    }

    // Every way out of picking ends here: show the outcome and bring the popup back,
    // since Chrome closed it the moment the page was clicked.
    function flash(text) {
        toast.textContent = text
        document.documentElement.append(toast)
        setTimeout(() => toast.remove(), 3000)
        chrome.runtime.sendMessage({type: "reopen-popup"})
    }

    const pressEvents = ["pointerdown", "mousedown", "pointerup", "mouseup"]
    function stop() {
        window.removeEventListener("mousemove", onMove, true)
        window.removeEventListener("click", onClick, true)
        window.removeEventListener("keydown", onKey, true)
        pressEvents.forEach(t => window.removeEventListener(t, block, true))
        box.remove()
        window.__autoFlowPicking = false
    }

    window.addEventListener("mousemove", onMove, true)
    window.addEventListener("click", onClick, true)
    window.addEventListener("keydown", onKey, true)
    pressEvents.forEach(t => window.addEventListener(t, block, true))
})()
