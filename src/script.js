// Replays a flow's steps one after another, in the order they are listed
// (src/autorun.js starts it on page load). Each step's delay counts from the previous
// action (the first one from page load); then it waits for its element and clicks or
// fills it. Wrapped in a block so the popup's Play button can inject this file again on
// pages opened before the extension loaded, without redeclaring anything.
if (!globalThis.autoFlowRun) {
    // A step whose element never shows up is skipped after this many seconds; Settings can
    // change it (chrome.storage.local "settings".stepTimeout, read when a run starts).
    const STEP_TIMEOUT = 10

    // A disabled element swallows click() without dispatching an event at all.
    // aria-busy means the page is already working on it.
    function isClickable(element) {
        return element.isConnected
            && !element.disabled
            && element.getAttribute("aria-disabled") !== "true"
            && element.getAttribute("aria-busy") !== "true"
    }

    // A selector must point at exactly one element: with several matches there is no
    // telling which one the user meant, so the step waits (and is skipped) instead.
    function count(selector) {
        try { return document.querySelectorAll(selector).length } catch { return -1 }
    }

    function findClickable(selector) {
        if (count(selector) !== 1) return null
        const element = document.querySelector(selector)
        return isClickable(element) ? element : null
    }

    // Resolves with the element once it exists and is clickable, or null on timeout.
    function waitFor(selector, timeout) {
        return new Promise(resolve => {
            const found = findClickable(selector)
            if (found) return resolve(found)
            const observer = new MutationObserver(() => {
                const element = findClickable(selector)
                if (element) done(element)
            })
            const timer = setTimeout(() => done(null), timeout)
            function done(element) {
                observer.disconnect()
                clearTimeout(timer)
                resolve(element)
            }
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["disabled", "aria-disabled", "aria-busy"]
            })
        })
    }

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

    // Frameworks like React track an input's value through the native setter and only
    // notice a change from the input/change events, so assigning .value alone is lost.
    function fill(element, value) {
        element.focus()
        if (element.isContentEditable) {
            element.textContent = value
        } else {
            const proto = Object.getPrototypeOf(element)
            Object.getOwnPropertyDescriptor(proto, "value").set.call(element, value)
        }
        element.dispatchEvent(new Event("input", {bubbles: true}))
        element.dispatchEvent(new Event("change", {bubbles: true}))
    }

    // A flow that ends up back on the same page (e.g. a failed login reloading the
    // form) would otherwise run forever. Runs that did something are counted per tab
    // and origin in sessionStorage, which survives reloads; a run that finds nothing
    // to do means the flow is no longer on screen, so the count starts over.
    const RUNS_KEY = "__autoFlowRuns"
    const DEFAULT_MAX_ATTEMPTS = 3

    function notice(text) {
        const toast = document.createElement("div")
        toast.style.cssText = "position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);" +
            "background:#212529;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:8px 14px;" +
            "border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.3)"
        toast.textContent = text
        document.documentElement.append(toast)
        setTimeout(() => toast.remove(), 5000)
    }

    // manual: started from the popup's Play button, so it isn't counted against maxAttempts.
    // A bar at the top of the page with a status text and a Stop button; Esc stops too.
    // Shared with the recorder (the popup injects this file before it). Returns
    // {set(text), done(text)}: done drops the button and fades the bar out.
    // onPause (optional, the player only) adds an icon button right of Stop: pause, and play to resume.
    globalThis.autoFlowBar = (text, onStop, onPause) => {
        const bar = document.createElement("div")
        bar.style.cssText = "position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);" +
            "display:flex;flex-direction:column;gap:8px;background:#212529;color:#fff;" +
            "font:14px/1.4 system-ui,sans-serif;padding:8px 8px 8px 14px;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.3)"
        const top = document.createElement("div")
        top.style.cssText = "display:flex;align-items:center;gap:12px"
        const label = document.createElement("span")
        const stopButton = document.createElement("button")
        stopButton.textContent = "Stop"
        stopButton.style.cssText = "all:unset;cursor:pointer;background:#fa5252;color:#fff;padding:4px 12px;border-radius:4px;font-weight:600;margin-left:auto"
        top.append(label)
        // Pause and play icons (filled), built node by node: pages with Trusted Types reject innerHTML.
        const ICONS = {
            pause: ["M6 5h4v14h-4z", "M14 5h4v14h-4z"],
            play: ["M7 4v16l13-8z"],
        }
        // locked: shown paused but not clickable (a failed step waits for "Open flow to fix" or Stop).
        function setPaused(paused, locked = false) {
            if (!pauseButton) return
            pauseButton.disabled = locked
            pauseButton.style.opacity = locked ? ".5" : "1"
            pauseButton.style.cursor = locked ? "default" : "pointer"
            const NS = "http://www.w3.org/2000/svg"
            const svg = document.createElementNS(NS, "svg")
            for (const [k, v] of Object.entries({width: 16, height: 16, viewBox: "0 0 24 24", fill: "currentColor"})) svg.setAttribute(k, v)
            for (const d of ICONS[paused ? "play" : "pause"]) {
                const path = document.createElementNS(NS, "path")
                path.setAttribute("d", d)
                svg.append(path)
            }
            pauseButton.replaceChildren(svg)
            pauseButton.title = paused ? "Resume" : "Pause"
            pauseButton.setAttribute("aria-label", pauseButton.title)
            setTip(paused
                ? "Auto Flow is paused — Stop (or Esc) to use the page."
                : "Auto Flow is playing — clicks on the page are blocked. Stop (or Esc) to use the page.")
        }
        let pauseButton = null
        let tip = null // the overlay's tooltip
        const setTip = text => { if (tip) tip.textContent = text }
        if (onPause) {
            pauseButton = document.createElement("button")
            pauseButton.style.cssText = "all:unset;cursor:pointer;background:#495057;color:#fff;width:28px;height:28px;" +
                "border-radius:4px;display:flex;align-items:center;justify-content:center"
            pauseButton.addEventListener("click", e => { e.stopPropagation(); onPause() })
        }
        top.append(stopButton)
        if (pauseButton) top.append(pauseButton)
        bar.append(top)
        // While a flow plays (the player passes onPause; the recorder doesn't, it needs the page),
        // a full-page layer under the bar keeps the user's clicks off the page. The steps' own
        // clicks are programmatic and go through.
        const shield = onPause && document.createElement("div")
        if (shield) {
            shield.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.15);cursor:not-allowed"
            for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "contextmenu"]) {
                shield.addEventListener(type, e => { e.preventDefault(); e.stopPropagation() }, {passive: false})
            }
            // Says why the page doesn't respond: a dark tip that follows the mouse while it is
            // over the layer (a title would show late and in the browser's own style).
            tip = document.createElement("div")
            tip.style.cssText = "position:fixed;display:none;pointer-events:none;max-width:320px;background:#212529;color:#fff;" +
                "font:12px/1.4 system-ui,sans-serif;padding:6px 10px;border-radius:4px;box-shadow:0 4px 12px rgba(0,0,0,.3)"
            shield.append(tip)
            shield.addEventListener("mousemove", e => {
                tip.style.display = "block"
                // 14px right of and below the cursor, flipped to the other side near the window's edges.
                const x = e.clientX + 14 + tip.offsetWidth > innerWidth ? e.clientX - 14 - tip.offsetWidth : e.clientX + 14
                const y = e.clientY + 18 + tip.offsetHeight > innerHeight ? e.clientY - 10 - tip.offsetHeight : e.clientY + 18
                tip.style.left = `${Math.max(0, x)}px`
                tip.style.top = `${Math.max(0, y)}px`
            })
            shield.addEventListener("mouseleave", () => { tip.style.display = "none" })
            document.documentElement.append(shield)
        }
        setPaused(false)
        document.documentElement.append(bar)
        label.textContent = text
        const onKey = e => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopImmediatePropagation()
            onStop()
        }
        // (onStop is swapped for "close" once the run is done.)
        stopButton.addEventListener("click", e => { e.stopPropagation(); onStop() })
        window.addEventListener("keydown", onKey, true)
        return {
            bar,
            set: t => { label.textContent = t },
            setTip,
            setPaused,
            close() {
                window.removeEventListener("keydown", onKey, true)
                shield?.remove()
                bar.remove()
            },
            // The run is over: the page is free again and the bar stays with its final text until
            // the user closes it with X (or Esc).
            done(t) {
                shield?.remove()
                stopButton.remove()
                pauseButton?.remove()
                label.textContent = t
                const close = document.createElement("button")
                close.title = "Close"
                close.setAttribute("aria-label", "Close")
                close.style.cssText = "all:unset;cursor:pointer;background:#495057;color:#fff;width:28px;height:28px;" +
                    "border-radius:4px;display:flex;align-items:center;justify-content:center;margin-left:auto"
                const NS = "http://www.w3.org/2000/svg"
                const svg = document.createElementNS(NS, "svg")
                for (const [k, v] of Object.entries({width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
                    stroke: "currentColor", "stroke-width": 2.5, "stroke-linecap": "round"})) svg.setAttribute(k, v)
                const path = document.createElementNS(NS, "path")
                path.setAttribute("d", "M18 6L6 18M6 6l12 12")
                svg.append(path)
                close.append(svg)
                const remove = () => {
                    window.removeEventListener("keydown", onKey, true)
                    bar.remove()
                }
                close.addEventListener("click", e => { e.stopPropagation(); remove() })
                onStop = remove // Esc closes it too
                top.append(close)
            },
        }
    }

    // The steps of a manual run under the bar: 4 rows visible, sliding up as the run moves on,
    // each with its state and its delay: dimmed while pending, counting down to 0 while it runs,
    // the full delay again once it ends. Once the delay is over and the element still isn't
    // ready, the timer counts the wait up in amber and a line under the row says why, live.
    // A failed step keeps its timer where it stopped and shows its error under the row.
    // mm:ss.mmm, e.g. 01:02.813
    function clock(ms) {
        ms = Math.max(0, Math.round(ms))
        const pad = (n, w) => String(n).padStart(w, "0")
        return `${pad(Math.floor(ms / 60000), 2)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`
    }

    const WAIT_COLOR = "#ffa94d"

    function stepList(parent, rules) {
        const ROW = 22, VISIBLE = 4
        const view = document.createElement("div")
        view.style.cssText = "overflow:hidden;transition:height .25s ease;" +
            "font:12px/22px ui-monospace,SFMono-Regular,Menlo,monospace;color:#adb5bd"
        const track = document.createElement("div")
        track.style.cssText = "position:relative;transition:transform .25s ease"
        const MARK = {pending: "·", running: "▶", done: "✓", skipped: "✗", error: "!"}
        const COLOR = {pending: "#868e96", running: "#fff", done: "#69db7c", skipped: "#ffa94d", error: "#ff6b6b"}
        const rows = rules.map(({action, selector}, i) => {
            const row = document.createElement("div")
            const line = document.createElement("div")
            line.style.cssText = `display:flex;gap:8px;height:${ROW}px;white-space:nowrap`
            const mark = document.createElement("span")
            const text = document.createElement("span")
            text.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:420px"
            text.textContent = `${i + 1}. ${action === "fill" ? "Fill" : "Click"} ${selector}`
            const time = document.createElement("span")
            time.style.cssText = "min-width:64px;text-align:right"
            time.textContent = clock(Number(rules[i].delay) || 0)
            time.style.opacity = ".5"
            // Under the row: why it waits, or its error with the fix button.
            const detail = document.createElement("div")
            detail.style.cssText = "display:none;margin:0 0 4px 16px;max-width:500px;white-space:normal;" +
                "word-break:break-all;font:12px/1.4 system-ui,sans-serif"
            line.append(mark, text, time)
            row.append(line, detail)
            track.append(row)
            return {row, line, mark, time, detail}
        })
        view.append(track)
        parent.append(view)
        const paint = (i, state) => {
            rows[i].mark.textContent = MARK[state]
            rows[i].line.style.color = COLOR[state]
        }
        rows.forEach((_, i) => paint(i, "pending"))

        // The current step is the second row (the one before it stays in view), kept in range so
        // the last rows don't slide past the end. Rows with a detail line are taller, so the
        // view's height and offset are measured, not counted.
        let current = -1, released = false
        function layout() {
            if (!rows.length || released) return
            const first = Math.max(0, Math.min(current - 1, rules.length - VISIBLE))
            const last = rows[Math.min(rules.length, first + VISIBLE) - 1].row
            const top = rows[first].row.offsetTop
            view.style.height = `${last.offsetTop + last.offsetHeight - top}px`
            track.style.transform = `translateY(${-top}px)`
        }
        function setDetail(i, ...nodes) {
            rows[i].detail.replaceChildren(...nodes)
            rows[i].detail.style.display = nodes.length ? "block" : "none"
            layout()
        }
        layout()

        // mode: "delay" counts the delay down, "wait" counts the wait for the element up.
        let mode = "delay", startedAt = 0, frame = 0, pausedAt = 0, selector = "", reasonAt = 0
        const delayOf = i => Number(rules[i].delay) || 0
        const tick = () => {
            const now = performance.now()
            const row = rows[current]
            if (mode === "wait") {
                row.time.textContent = clock(now - startedAt)
                // Re-checked a few times a second, not every frame (it queries the page).
                if (now - reasonAt > 200) {
                    reasonAt = now
                    row.detail.textContent = "Waiting: " + waitReason(selector)
                }
            } else {
                row.time.textContent = clock(delayOf(current) - (now - startedAt))
            }
            frame = requestAnimationFrame(tick)
        }
        const reset = i => {
            rows[i].time.style.color = ""
            setDetail(i)
        }
        return {
            start(i) {
                current = i
                mode = "delay"
                startedAt = performance.now()
                pausedAt = 0
                paint(i, "running")
                rows[i].time.style.opacity = "1"
                layout()
                cancelAnimationFrame(frame)
                tick()
            },
            // The delay is over and the element isn't ready yet.
            waiting(i, sel) {
                mode = "wait"
                selector = sel
                startedAt = performance.now()
                reasonAt = 0
                rows[i].time.style.color = WAIT_COLOR
                rows[i].detail.style.color = WAIT_COLOR
                setDetail(i, document.createTextNode("Waiting: " + waitReason(sel)))
                cancelAnimationFrame(frame)
                if (!pausedAt) tick()
                else pausedAt = performance.now()
            },
            finish(i, state) {
                cancelAnimationFrame(frame)
                rows[i].time.textContent = clock(delayOf(i))
                reset(i)
                paint(i, state)
            },
            // The step failed: its timer stops where it is, and its error shows under it in red.
            // onFix (optional) adds the "Open flow to fix" button.
            fail(i, message, onFix) {
                cancelAnimationFrame(frame)
                paint(i, "error")
                rows[i].time.style.color = COLOR.error
                const box = document.createElement("div")
                box.style.cssText = "display:flex;align-items:center;gap:8px;background:#c92a2a;color:#fff;" +
                    "padding:6px 6px 6px 10px;border-radius:4px;font-size:13px"
                const text = document.createElement("span")
                text.style.cssText = "flex:1;min-width:0"
                // The quoted selector in bold, the rest as plain text.
                message.split(/("[^]*")/).forEach((part, k) => {
                    if (!part) return
                    if (k % 2) {
                        const strong = document.createElement("b")
                        strong.textContent = part
                        text.append(strong)
                    } else text.append(part)
                })
                box.append(text)
                if (onFix) {
                    const button = document.createElement("button")
                    button.textContent = "Open flow to fix"
                    button.style.cssText = "all:unset;cursor:pointer;background:#fff;color:#c92a2a;padding:3px 10px;" +
                        "border-radius:4px;font-weight:600;white-space:nowrap"
                    button.addEventListener("click", e => { e.stopPropagation(); onFix() }, {once: true})
                    box.append(button)
                }
                rows[i].detail.style.color = ""
                setDetail(i, box)
            },
            stop() {
                cancelAnimationFrame(frame)
            },
            // The run is over: same height, but the list scrolls freely instead of sliding.
            release() {
                if (!rows.length) return
                layout()
                const top = -parseFloat(track.style.transform.replace(/[^-\d.]/g, "") || 0)
                released = true
                track.style.transition = "none"
                track.style.transform = "none"
                view.style.overflowY = "auto"
                view.scrollTop = top
            },
            // The running step's timer stands still while the run is paused.
            pause(paused) {
                if (current < 0) return
                if (paused) {
                    pausedAt = performance.now()
                    cancelAnimationFrame(frame)
                } else if (pausedAt) {
                    startedAt += performance.now() - pausedAt
                    pausedAt = 0
                    tick()
                }
            },
        }
    }

    function whyMissing(selector) {
        const n = count(selector)
        if (n < 0) return `"${selector}" is not a valid CSS selector`
        if (n > 1) return `"${selector}" matches ${n} elements, it must match only one`
        if (n === 1) return `"${selector}" is on the page but disabled or busy`
        return `no element matches "${selector}"`
    }

    // The short form shown live under a step that waits.
    function waitReason(selector) {
        const n = count(selector)
        if (n > 1) return `matches ${n} elements…`
        if (n === 1) return "disabled or busy…"
        return "no element matches…"
    }

    // "Open flow to fix": the service worker stores the fix request (the popup reads it when it
    // opens) and opens the popup. Resolves true once the popup opened.
    async function openFix(source, message) {
        try {
            const answer = await chrome.runtime.sendMessage({type: "fix-step", fix: {...source, field: "selector", message}})
            return !!answer?.opened
        } catch {
            return false
        }
    }

    // which: the Play that started a manual run ("all" or "<url>\n<flowId>"), reported to the
    // service worker so the popup shows that tab locked until the run ends.
    async function run(rules, maxAttempts, manual = false, which = "all") {
        // The Settings page's defaults (DEFAULT_SETTINGS in popup/lib.js); a site's own max attempts wins.
        const {settings} = await chrome.storage.local.get("settings").catch(() => ({}))
        maxAttempts = maxAttempts || settings?.maxAttempts || DEFAULT_MAX_ATTEMPTS
        const stepTimeout = (settings?.stepTimeout || STEP_TIMEOUT) * 1000
        let counted = manual
        // Only a run started from Play shows the bar and can be stopped; every wait races the Stop.
        let stopped = false, stop
        const stopping = new Promise(resolve => { stop = resolve })
        const stopRun = () => { stopped = true; stop(null) }
        // Pause holds the run between steps and freezes the delay countdown; Resume goes on from there.
        let paused = false, pauseChanged = () => {}
        const nextPauseChange = () => new Promise(resolve => { pauseChanged = resolve })
        let status = ""
        const show = () => bar.set(paused ? status.replace("▶ Auto Flow playing", "⏸ Auto Flow paused") : status)
        const bar = !manual ? null : autoFlowBar("", stopRun, () => {
            paused = !paused
            bar.setPaused(paused)
            list.pause(paused)
            show()
            pauseChanged()
        })
        const list = manual ? stepList(bar.bar, rules) : null
        // Set when the run ends on "Open flow to fix": "" closes the bar at once, a text stays in it.
        let ending = null
        async function untilResumed() {
            while (paused && !stopped) await Promise.race([nextPauseChange(), stopping])
        }
        async function wait(ms) {
            let left = ms
            while (left > 0 && !stopped) {
                await untilResumed()
                if (stopped) break
                const from = performance.now()
                await Promise.race([sleep(left), stopping, nextPauseChange()])
                left -= performance.now() - from
            }
        }
        if (manual) {
            window.__autoFlowPlaying = true
            globalThis.autoFlowStop = stopRun // the popup's Stop, same as the bar's
            chrome.runtime.sendMessage({type: "play-started", which}).catch(() => {})
        }
        try {
            for (const [i, {selector, delay, action, value, source}] of rules.entries()) {
                const step = `step ${i + 1}/${rules.length} (${selector})`
                if (manual) {
                    await untilResumed()
                    if (stopped) break
                    status = `▶ Auto Flow playing: step ${i + 1} of ${rules.length} (Esc stops)`
                    show()
                }
                list?.start(i)
                if (delay) await (manual ? wait(delay) : sleep(delay))
                if (stopped) break
                // Played by hand, an invalid selector fails at once: waiting can't fix it.
                const invalid = manual && count(selector) < 0
                let element = invalid ? null : findClickable(selector)
                if (!element && !invalid) {
                    list?.waiting(i, selector)
                    element = await Promise.race([waitFor(selector, stepTimeout), stopping])
                }
                if (manual) await untilResumed() // paused while looking for it: act only after Resume
                if (stopped) break
                // Played by hand, a step whose element isn't there stops the run where it is, with
                // the error under its row, until the user opens the flow to fix it or stops.
                // On page load it is skipped, as before.
                if (!element && manual) {
                    const message = whyMissing(selector)
                    let fix
                    const fixing = new Promise(resolve => { fix = resolve })
                    list.fail(i, `Step ${i + 1}: ${message}`, source && fix)
                    bar.set(`⏸ Auto Flow paused: step ${i + 1} of ${rules.length} failed`)
                    bar.setPaused(true, true)
                    bar.setTip(`Step ${i + 1} failed — open the flow to fix it, or Stop.`)
                    await Promise.race([fixing, stopping])
                    if (stopped) break
                    const index = source.index + 1
                    ending = await openFix(source, message) ? "" : `Click the Auto Flow icon to fix step ${index}`
                    break
                }
                if (!element) {
                    console.log(`Auto Flow: ${step} ${whyMissing(selector)}, skipping`)
                    list?.finish(i, "skipped")
                    continue
                }
                if (!counted) {
                    const runs = Number(sessionStorage.getItem(RUNS_KEY)) || 0
                    if (runs >= maxAttempts) {
                        console.warn(`Auto Flow: stopped after ${runs} attempts in this tab`)
                        notice(`Auto Flow stopped after ${runs} attempts. Reload in a new tab to try again.`)
                        return
                    }
                    sessionStorage.setItem(RUNS_KEY, runs + 1)
                    counted = true
                }
                if (action === "fill") {
                    fill(element, value)
                    console.log(`Auto Flow: ${step} filled`)
                } else {
                    element.click()
                    console.log(`Auto Flow: ${step} clicked`)
                }
                list?.finish(i, "done")
            }
            if (!counted) sessionStorage.removeItem(RUNS_KEY)
        } finally {
            if (manual) {
                list.stop()
                list.release()
                window.__autoFlowPlaying = false
                globalThis.autoFlowStop = null
                chrome.runtime.sendMessage({type: "play-ended"}).catch(() => {})
                // Stopped by the user, or the popup opened to fix a step: the bar goes at once.
                if (stopped || ending === "") bar.close()
                else if (ending) bar.done(ending)
                else bar.done(`Auto Flow: played ${rules.length} ${rules.length === 1 ? "step" : "steps"}`)
            }
        }
        return stopped ? "stopped" : ending !== null ? "fix" : "done"
    }

    // The one entry point: autorun.js and the popup's Play button ({manual: true}, same isolated
    // world as executeScript) call this, since everything above is scoped to this block.
    globalThis.autoFlowRun = (rules, {manual = false, maxAttempts, which} = {}) =>
        run(rules, maxAttempts, manual, which)
}
