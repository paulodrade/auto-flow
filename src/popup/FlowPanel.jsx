import {useEffect, useLayoutEffect, useRef, useState} from "react"
import {
    ActionIcon, Box, Button, Collapse, Group, Loader, Modal, NativeSelect, NumberInput,
    PasswordInput, Stack, Switch, Text, TextInput, Tooltip,
    Input,
} from "@mantine/core"
import {
    IconAlertTriangle, IconArrowDown, IconCheck, IconChevronRight, IconCircleCheck, IconCircleX,
    IconDeviceFloppy, IconEraser, IconExternalLink, IconFocus2, IconGripVertical, IconPlayerPlayFilled, IconPlayerRecordFilled, IconPlus, IconTrash,
} from "@tabler/icons-react"
import {normalize, applyEditor, deleteFlow, originOf, isSecret, urlMatches, playOnTab, updateRecords, settings, OPEN_FLOW_KEY} from "./lib.js"
let nextId = 0
const toRow = rule => ({id: ++nextId, ...rule, delay: rule.delay || "", invalid: {}})
// A row as stored: the value only matters when the step fills.
function readRow(row) {
    return {
        action: row.action,
        selector: row.selector,
        value: row.action === "fill" ? row.value : "",
        delay: Math.max(0, parseInt(row.delay, 10) || 0),
    }
}
// The fields a step still needs: always a selector, and a value when it fills.
function missingFields(row) {
    const fields = []
    if (!row.selector.trim()) fields.push("selector")
    if (row.action === "fill" && !row.value) fields.push("value")
    return fields
}
// Only complete steps are saved; an unfinished one stays on screen until it is.
const isComplete = row => !missingFields(row).length
// How long auto save waits after the last keystroke in a text field.
const AUTO_SAVE_DELAY = 500
// CSS can only put the "…" at the end of a text. This keeps as much of the URL as
// fits, split evenly between its start and its end, with the "…" in the middle.
function fitMiddle(element, text) {
    const cut = n => text.slice(0, Math.ceil(n / 2)) + "…" + text.slice(text.length - Math.floor(n / 2))
    const fits = () => element.scrollWidth <= element.clientWidth
    element.textContent = text
    if (fits()) return
    let lo = 0, hi = text.length - 1 // binary search for the most characters that fit
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        element.textContent = cut(mid)
        if (fits()) lo = mid
        else hi = mid - 1
    }
    element.textContent = cut(lo)
}
export function SiteTitle({url, link = true}) {
    const ref = useRef(null)
    useEffect(() => {
        const observer = new ResizeObserver(() => fitMiddle(ref.current, url))
        observer.observe(ref.current)
        return () => observer.disconnect()
    }, [url])
    // The title box shrinks to the text so the link icon sits right after it; fitMiddle puts
    // the whole URL back before measuring, so the box first grows to the room it really has.
    return (
        <Group gap={6} wrap="nowrap">
            <Box style={{flex: "0 1 auto", minWidth: 0}}>
                <Text ref={ref} className="site-title" fw={700} title={url}>{url}</Text>
            </Box>
            {link && /^https?:\/\/[^*]+$/.test(url) &&
                <ActionIcon variant="subtle" size="sm" title="Open in a new tab" aria-label="Open in a new tab"
                            onClick={() => chrome.tabs.create({url})}>
                    <IconExternalLink size={16}/>
                </ActionIcon>}
        </Group>
    )
}
const FEEDBACK_ICONS = {message: IconCircleCheck, error: IconCircleX, warn: IconAlertTriangle, saved: IconCheck}
const FEEDBACK_COLORS = {message: "green.8", error: "red.7", warn: "orange.8", saved: "dimmed"}
// Every delete or clear asks first. confirm = {title, text, label, Icon, run}, or null when closed.
// Above other modals (it also opens from the records page's URL modal).
export function ConfirmDialog({confirm, onClose}) {
    return (
        <Modal opened={!!confirm} onClose={onClose} title={confirm?.title} centered zIndex={300}>
            {confirm &&
                <Stack gap="lg">
                    <Text size="sm" style={{overflowWrap: "anywhere"}}>{confirm.text}</Text>
                    <Group justify="flex-end">
                        <Button variant="default" onClick={onClose}>Cancel</Button>
                        <Button color="danger" leftSection={<confirm.Icon size={16}/>}
                                onClick={() => { onClose(); confirm.run() }}>{confirm.label}</Button>
                    </Group>
                </Stack>}
        </Modal>
    )
}
// One flow (a page can have several) as an accordion card: header (chevron, enable, name over
// the page URL, max attempts, add step, record), the steps, and the Delete / Clear all / Save
// row. The URL screen (UrlFlows) renders one per flow, in the popup and in the records page's modal.
// tabUrl: the page under the popup. Without it (the modal) Target, Record and Play are hidden,
// since they work on that tab. A save writes this flow only, on a fresh read. With autoSave on
// every change is saved by itself (text fields AUTO_SAVE_DELAY after typing stops, or on blur;
// everything else at once); off, edits stay on screen until Save (or the list's Save all, which
// bumps saveAllTick). unsaved: a new flow not in storage yet, so it starts out with changes to save.
// onSaved(records) gets the records as written; onDirtyChange(dirty) tells the list what is unsaved.
// flow = {url, id, name, steps (normalized), disabled, created}, as listFlows gives it.
// fix = {index, field, message}: a step that failed when played; that field shows the message
// as its error (until it is edited) and the card scrolls to it.
// playing: this flow's Play is running on the tab; its Play buttons show it (the list disables the rest).
// A dragged step's image: frame around it (room for the shadow) and its own padding; match .step-ghost.
const GHOST = {frame: 24, x: 15, y: 10}

export default function FlowPanel({flow, data, tabUrl, onDeleted, initiallyOpen, isNew, showUrl, grip = null, onOpenChange,
                                   autoSave, unsaved, saveAllTick, onSaved, onDirtyChange, fix = null, playing = false}) {
    const {url, id, created} = flow
    const origin = originOf(url) // the attempts limit is per site, not per page
    const root = useRef(null)
    const [rows, setRows] = useState(() => flow.steps.map(toRow)
        .map((row, i) => fix && i === fix.index ? {...row, invalid: {[fix.field]: fix.message}} : row))
    const [name, setName] = useState(() => flow.name || "Flow 1") // only pre-1.3 flows have no name, and each was its page's only one
    const [enabled, setEnabled] = useState(() => !flow.disabled)
    const savedName = useRef(flow.name || "Flow 1")
    const nameToSave = () => name.trim() || savedName.current // a cleared name keeps the last one
    const [attempts, setAttempts] = useState(() => (origin && (data.maxAttempts || {})[origin]) || settings.maxAttempts)
    const [attemptsChanged, setAttemptsChanged] = useState(false)
    const [dirty, setDirty] = useState(!!unsaved)
    // Bumped on every edit, so a save that finishes after a newer edit doesn't mark it saved.
    const revision = useRef(0)
    // The next auto save runs at once rather than after the typing delay.
    const urgent = useRef(false)
    // The scheduled auto save, run early on blur, Play, or when the card or the popup goes away.
    const pending = useRef(null)
    const [open, setOpen] = useState(!!initiallyOpen)
    // Tells the list, which remounts the cards after a reload (e.g. a reorder), so it can keep each one as it was.
    useEffect(() => { onOpenChange?.(open) }, [open])
    const [feedback, setFeedback] = useState(null) // {kind, text}
    const [confirm, setConfirm] = useState(null)
    // Step drag-and-drop, like the flow cards: the dragged step fades in place, a placeholder marks
    // where it lands ({id, at}, at = index into rows), and on drop the steps slide into the new order.
    const [drag, setDrag] = useState(null)
    const stepsBox = useRef(null)
    const before = useRef(null)
    const [flip, setFlip] = useState(0)
    // A flow just added with New flow shows up at the end of the page: bring it into view.
    useEffect(() => {
        if (isNew) root.current.scrollIntoView({behavior: "smooth", block: "nearest"})
    }, [isNew])
    // A failed step: bring it into view once the card has opened.
    useEffect(() => {
        if (!fix) return
        const timer = setTimeout(() => root.current.querySelectorAll(".option")[fix.index]
            ?.scrollIntoView({behavior: "smooth", block: "center"}), 250)
        return () => clearTimeout(timer)
    }, [])
    // Every message fades out on its own.
    useEffect(() => {
        if (!feedback) return
        const timer = setTimeout(() => setFeedback(null), feedback.kind === "saved" ? 2000 : 5000)
        return () => clearTimeout(timer)
    }, [feedback])
    const error = text => setFeedback({kind: "error", text})
    const warn = text => setFeedback({kind: "warn", text})
    // Marks an edit. now: switches, selects, adding, removing and moving steps auto save at once.
    function touch(now = false) {
        revision.current++
        if (now) urgent.current = true
        setDirty(true)
    }
    function update(id, patch, now = false) {
        setRows(rs => rs.map(r => r.id === id ? {...r, ...patch, invalid: {}} : r))
        touch(now)
    }
    // Saves the complete steps in on-screen order; unfinished ones stay on screen, still unsaved.
    // done: a message to show; without it, a quiet "Saved" that fades.
    // currentRows: the rows to save when the state update that set them hasn't rendered yet.
    async function save(done, currentRows = rows) {
        const at = revision.current
        const steps = currentRows.filter(isComplete).map(readRow)
        const keepAttempts = attemptsChanged && attempts !== "" // an emptied field isn't saved as the default
        const limit = keepAttempts ? Math.max(1, parseInt(attempts, 10) || settings.maxAttempts) : null
        const savedAs = nameToSave()
        try {
            onSaved?.(await updateRecords(fresh => applyEditor(fresh, url, id, {name: savedAs, steps, enabled, created, origin, maxAttempts: limit})))
        } catch (err) {
            error("Couldn't save: " + err.message)
            return false
        }
        savedName.current = savedAs
        if (revision.current === at) {
            setDirty(currentRows.length !== steps.length)
            if (keepAttempts) setAttemptsChanged(false)
        }
        setFeedback(done ? {kind: "message", text: done} : {kind: "saved", text: "Saved", at: Date.now()})
        return true
    }
    // Auto save: after every edit while there is something to save. Text edits wait for typing
    // to stop; the rest (and turning auto save on) go at once.
    useEffect(() => { if (autoSave && dirty) urgent.current = true }, [autoSave])
    useEffect(() => {
        pending.current = null
        if (autoSave !== true || !dirty) return
        const run = () => {
            clearTimeout(timer)
            pending.current = null
            save()
        }
        const timer = setTimeout(run, urgent.current ? 0 : AUTO_SAVE_DELAY)
        urgent.current = false
        pending.current = run
        return () => clearTimeout(timer)
    }, [autoSave, dirty, rows, name, enabled, attempts])
    const flush = () => pending.current?.()
    // A save still waiting when the card unmounts (the modal closes) or the popup closes runs then.
    useEffect(() => {
        const onHide = () => pending.current?.()
        window.addEventListener("pagehide", onHide)
        return () => {
            window.removeEventListener("pagehide", onHide)
            onHide()
        }
    }, [])
    // The list counts the cards with unsaved changes for its Save all.
    useEffect(() => { onDirtyChange?.(dirty) }, [dirty])
    useEffect(() => () => onDirtyChange?.(false), [])
    // The Save button (auto save off), and Save all for every card with changes.
    async function saveNow() {
        if (!rows.length) {
            setOpen(true)
            return warn("Add a step before saving this flow.")
        }
        if (checkRequired() && await checkUnique()) return save()
        setOpen(true) // so the message shows
    }
    useEffect(() => { if (saveAllTick && dirty) saveNow() }, [saveAllTick])
    // A step without a selector would be dropped on save without a word, so refuse
    // to save the flow until every step has one.
    function checkRequired() {
        let first = null
        const marked = rows.map((row, i) => {
            const fields = missingFields(row)
            if (fields.length && !first) first = `Step ${i + 1}: ` + (fields[0] === "selector" ? "CSS selector is required" : "text to fill in is required")
            return fields.length ? {...row, invalid: Object.fromEntries(fields.map(f => [f, true]))} : row
        })
        if (!first) return true
        setRows(marked)
        error(first)
        return false
    }
    // Before saving, check every selector against the page the popup is over: each
    // must match exactly one element. Zero is allowed, since the element may only
    // show up later in the flow. Flows for other pages can't be checked here.
    // report: error blocks a manual save; auto save only warns (report = warn).
    async function checkUnique(report = error) {
        if (!tabUrl || !urlMatches(tabUrl, url)) return true
        const checked = rows.filter(r => r.selector.trim())
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true})
        let counts
        try {
            [{result: counts}] = await chrome.scripting.executeScript({
                target: {tabId: tab.id},
                func: selectors => selectors.map(s => { try { return document.querySelectorAll(s).length } catch { return -1 } }),
                args: [checked.map(r => r.selector)],
            })
        } catch {
            return true // can't inspect this page; the runner still skips ambiguous steps
        }
        let problem = null
        const bad = new Set()
        checked.forEach((row, i) => {
            if (counts[i] >= 0 && counts[i] <= 1) return
            bad.add(row.id)
            if (!problem) problem = counts[i] < 0
                ? `Step ${i + 1}: not a valid CSS selector`
                : `Step ${i + 1}: selector matches ${counts[i]} elements, it must be unique`
        })
        setRows(rs => rs.map(r => bad.has(r.id) ? {...r, invalid: {selector: true}} : r))
        if (problem) report(problem)
        return !problem
    }
    // Where the picker and the recorder write: this flow, recreated as it is now if it was deleted meanwhile.
    const flowTarget = () => ({url, id, name: nameToSave(), created, disabled: !enabled})
    // The popup closes as soon as the user clicks the page, so the picker saves the
    // rule itself, into this flow at the row's position. This flow's unsaved
    // edits are saved first so they survive.
    async function pick(row) {
        const index = rows.filter(isComplete).indexOf(row) // -1 for a new or unfinished row: appended
        const target = {flow: flowTarget(), index, ...readRow(row)}
        try {
            if (!await save("Saved before picking")) return
            // Bring the popup back with this card open.
            await chrome.storage.session.set({[OPEN_FLOW_KEY]: {url, id, at: Date.now()}})
            const [tab] = await chrome.tabs.query({active: true, currentWindow: true})
            await chrome.scripting.executeScript({
                target: {tabId: tab.id},
                func: t => { window.__autoFlowPickTarget = t },
                args: [target],
            })
            await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["src/store.js", "src/records-data.js", "src/selector.js", "src/picker.js"]})
            window.close()
        } catch (err) {
            chrome.storage.session.remove(OPEN_FLOW_KEY)
            error("Can't pick on this page: " + err.message)
        }
    }
    // Records clicks and edited fields on the page as new steps of this flow. Like picking,
    // the popup closes as soon as the page is clicked, so the recorder saves each step itself.
    // A recording replaces the flow's steps, so with steps already there it asks first.
    function askRecord() {
        if (!steps) return record()
        setConfirm({
            title: "Record new steps?",
            text: <>Recording replaces this flow's steps: the {steps} existing {steps === 1 ? "step" : "steps"} will be deleted. Do you want to continue?</>,
            label: "Delete and record", Icon: IconPlayerRecordFilled, run: record,
        })
    }
    // The existing steps are cleared by the recorder itself (clear), once it was injected and
    // runs, so when it can't be injected the flow keeps them. Other unsaved edits are saved first.
    async function record() {
        try {
            if (!await save("Saved before recording")) return
            await chrome.storage.session.set({[OPEN_FLOW_KEY]: {url, id, at: Date.now()}})
            const [tab] = await chrome.tabs.query({active: true, currentWindow: true})
            await chrome.scripting.executeScript({
                target: {tabId: tab.id},
                func: t => { window.__autoFlowRecordTarget = t },
                args: [{flow: flowTarget(), firstDelay: settings.defaultDelay, clear: true}],
            })
            await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["src/store.js", "src/records-data.js", "src/selector.js", "src/script.js", "src/recorder.js"]})
            setRows([])
            window.close()
        } catch (err) {
            chrome.storage.session.remove(OPEN_FLOW_KEY)
            error("Can't record on this page: " + err.message)
        }
    }
    // A new step only once the last one is complete, so the flow never grows a
    // half-filled step; otherwise point at what is missing.
    function addStep() {
        const last = rows[rows.length - 1]
        const missing = last ? missingFields(last) : []
        if (missing.length) {
            setRows(rs => rs.map(r => r === last ? {...r, invalid: Object.fromEntries(missing.map(f => [f, true]))} : r))
            lastRow()?.querySelector(`.${missing[0]} input`)?.focus()
            return error(`Finish step ${rows.length} first: add ${missing[0] === "selector" ? "a CSS selector" : "the text to fill in"}.`)
        }
        setRows(rs => [...rs, toRow(normalize({selector: "", delay: settings.defaultDelay}))])
        touch(true)
        setOpen(true)
        setTimeout(() => lastRow()?.querySelector(".selector input")?.focus())
    }
    const lastRow = () => [...root.current.querySelectorAll(".option")].at(-1)
    // Starts the saved flow on the current tab and closes the popup, leaving only the page:
    // its bar shows the progress and has the Stop button. Only offered when there is nothing
    // unsaved (with auto save, a waiting save runs first), so what runs is exactly what is saved.
    // Also offered on a closed card's header: a failure opens the card so its message shows.
    async function play() {
        flush()
        // source: where each step is saved, so a failed step can bring the popup back to it.
        const rules = rows.filter(isComplete).map((row, index) => ({...readRow(row), source: {url, id, index}}))
        setOpen(true)
        try {
            if (await playOnTab(rules, `${url}\n${id}`) === "busy") return error("Auto Flow is already recording or playing on this page.")
            window.close()
        } catch (err) {
            error("Can't play on this page: " + err.message)
        }
    }
    async function clearAll() {
        if (await save("All steps removed and saved.", [])) setRows([])
    }
    // Nothing to lose in a flow without steps: delete it without asking.
    const askDeleteFlow = () => rows.length === 0 ? removeFlow() : setConfirm({
        title: "Delete this flow?",
        text: <>{name || "This flow"} and its {steps} {steps === 1 ? "step" : "steps"} for <strong>{url}</strong> will be deleted from every profile. Do you want to continue?</>,
        label: "Delete flow", Icon: IconTrash, run: removeFlow,
    })
    async function removeFlow() {
        pending.current = null // nothing left to save
        try {
            await updateRecords(fresh => deleteFlow(fresh, url, id))
        } catch (err) {
            return error("Couldn't delete, nothing was changed: " + err.message)
        }
        onDeleted()
    }
    // Drag-and-drop reorder within this flow; only the handle starts a drag.
    const dragFrom = drag ? rows.findIndex(r => r.id === drag.id) : -1
    // Landing right before or right after itself changes nothing: no placeholder there.
    const dropAt = drag && drag.at !== null && drag.at !== dragFrom && drag.at !== dragFrom + 1 ? drag.at : null

    function onStepDragOver(e, i) {
        if (!drag) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "move"
        const box = e.currentTarget.getBoundingClientRect()
        const at = i + (e.clientY > box.top + box.height / 2 ? 1 : 0)
        if (at !== drag.at) setDrag({...drag, at})
    }

    function onStepDrop(e) {
        e.preventDefault()
        const at = dropAt
        if (at === null) return setDrag(null)
        before.current = Object.fromEntries([...stepsBox.current.querySelectorAll(".option")]
            .map(el => [el.dataset.id, el.getBoundingClientRect().top]))
        // The dropped step starts from the placeholder, where it was let go.
        const slot = stepsBox.current.querySelector(".flow-drop")
        if (slot) before.current[drag.id] = slot.getBoundingClientRect().top
        const next = [...rows]
        const [moved] = next.splice(dragFrom, 1)
        next.splice(at > dragFrom ? at - 1 : at, 0, moved)
        setRows(next)
        setDrag(null)
        setFlip(n => n + 1)
        touch(true)
    }

    useLayoutEffect(() => {
        const tops = before.current
        if (!tops || !stepsBox.current) return
        before.current = null
        for (const el of stepsBox.current.querySelectorAll(".option")) {
            const dy = tops[el.dataset.id] - el.getBoundingClientRect().top
            if (dy) el.animate([{transform: `translateY(${dy}px)`}, {transform: "none"}],
                {duration: 300, easing: "cubic-bezier(.2, .8, .2, 1)"})
        }
        for (const arrow of stepsBox.current.querySelectorAll(".step-arrow")) {
            arrow.animate([{opacity: 0}, {opacity: 1}], {duration: 150, delay: 200, fill: "backwards"})
        }
    }, [flip])

    const stepPlaceholder = <div className="flow-drop" onDragOver={e => { e.preventDefault() }} onDrop={onStepDrop}>
        Drop here
    </div>

    // The header area itself opens and closes the card; its controls keep their own clicks.
    function onHeaderClick(e) {
        if (!e.target.closest("input, button, label, select, a, .mantine-NumberInput-root, .mantine-TextInput-root, .flow-grip")) setOpen(o => !o)
    }
    const FeedbackIcon = feedback && FEEDBACK_ICONS[feedback.kind]
    const steps = rows.length
    // Play runs the saved steps: with auto save they are the complete ones on screen.
    const canPlay = tabUrl && rows.some(isComplete) && (autoSave === true || !dirty)
    // Sits with the actions on the right of the header, open or closed.
    const stepCount = <Text size="sm" c="dimmed" style={{whiteSpace: "nowrap"}}>{steps} {steps === 1 ? "step" : "steps"}</Text>
    return (
        <Stack ref={root} gap={0} className={"flow" + (open ? "" : " flow-closed")}>
            <Group className="flow-header" justify="space-between" wrap="nowrap" gap={40}
                   onClick={onHeaderClick}>
                {/* [drag grip] | chevron | switch | name (+ the URL of a wildcard flow) */}
                <Group gap={8} wrap="nowrap" align="center" style={{flex: 1, minWidth: 0}}>
                        {grip}
                        <IconChevronRight size={18} className={"chevron" + (open ? " open" : "")}/>
                        {/* No visible label: the tooltip says what it does, like the icon buttons. */}
                        <Tooltip multiline w={260} label={enabled
                            ? "Auto-run on: this flow runs by itself when the page loads."
                            : "Auto-run off: this flow only runs with Play."}>
                            <Box style={{display: "flex"}}>
                                <Switch checked={enabled} aria-label="Auto-run"
                                        onChange={e => {
                                            setEnabled(e.currentTarget.checked)
                                            touch(true)
                                            if (!autoSave) warn(`Auto-run ${e.currentTarget.checked ? "on" : "off"}. Click Save to apply.`)
                                        }}/>
                            </Box>
                        </Tooltip>
                        <Stack gap={2} style={{flex: 1, minWidth: 0}}>
                            <Group gap={8} wrap="nowrap">
                                <TextInput size="xs" w={220} value={name} aria-label="Flow name"
                                           placeholder="Flow name" spellCheck={false}
                                           onChange={e => {
                                               setName(e.currentTarget.value)
                                               touch()
                                           }}
                                           onBlur={() => {
                                               setName(nameToSave())
                                               flush()
                                           }}/>
                            </Group>
                            {/* The bar above already shows the page URL; only a wildcard flow names its own. */}
                            {showUrl && <SiteTitle url={url}/>}
                        </Stack>
                </Group>
                {/* A closed card offers Play (popup only, saved steps only, as in the footer) and deleting.
                    Record needs the page under the popup. */}
                {!open
                    ? <Group gap={16} wrap="nowrap">
                        {stepCount}
                        {canPlay &&
                            <Tooltip label={playing ? "Playing…" : "Play this flow"}>
                                <ActionIcon variant="outline" size={36} aria-label={playing ? "Playing…" : "Play this flow"}
                                            loading={playing} onClick={play}>
                                    <IconPlayerPlayFilled size={18}/>
                                </ActionIcon>
                            </Tooltip>}
                        <Tooltip label="Delete flow">
                            <ActionIcon variant="outline" color="danger" size={36} aria-label="Delete flow" onClick={askDeleteFlow}>
                                <IconTrash size={18}/>
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                    : <Group gap={16} wrap="nowrap">
                    {stepCount}
                    {origin &&
                        <Group gap={8} wrap="nowrap" title="How many times in a row the flow may run in one tab before it stops (e.g. a failed login that keeps reloading)">
                            <Text component="label" size="sm" c="dimmed" style={{whiteSpace: "nowrap"}}>Max attempts</Text>
                            <NumberInput w={70} min={1} step={1} value={attempts} aria-label="Max attempts"
                                         hideControls
                                         onChange={value => {
                                             setAttempts(value)
                                             setAttemptsChanged(true)
                                             touch()
                                         }}
                                         onBlur={() => {
                                             const value = Math.max(1, parseInt(attempts, 10) || settings.maxAttempts)
                                             if (value === attempts) return flush()
                                             setAttempts(value) // an emptied or bad value becomes a real one, saved at once
                                             if (attemptsChanged) touch(true)
                                         }}/>
                        </Group>}
                    <Tooltip label="Add step">
                        <ActionIcon variant="outline" size={36} aria-label="Add step" onClick={addStep}>
                            <IconPlus size={18}/>
                        </ActionIcon>
                    </Tooltip>
                    {tabUrl &&
                        <Tooltip label="Record steps">
                            <ActionIcon variant="outline" color="red" size={36} aria-label="Record steps" onClick={askRecord}>
                                <IconPlayerRecordFilled size={18}/>
                            </ActionIcon>
                        </Tooltip>}
                </Group>}
            </Group>
            {/* The one spacing that can't be a gap: a gap stays even while the Collapse is closed (0px tall),
                so the space below the header is padding inside it. */}
            <Collapse in={open}>
                <Stack gap={15} pt={15}>
                    <Stack gap={15} ref={stepsBox}>
                        {!steps &&
                            <div className="empty">
                                <Text fw={700} c="gray.7">No steps yet</Text>
                                <Text size="sm" c="dimmed">Click <strong>Add step</strong> to build the flow for this page.</Text>
                            </div>}
                        {rows.map((row, i) => {
                            const fill = row.action === "fill"
                            const ValueInput = fill && isSecret(row.selector) ? PasswordInput : TextInput
                            return (
                                <div key={row.id}>
                                    {dropAt === i && stepPlaceholder}
                                    {i > 0 && <div className="step-arrow"><IconArrowDown size={20}/></div>}
                                    <Group className={"option" + (drag?.id === row.id ? " dragging" : "")} data-id={row.id}
                                           gap={15} align="flex-start" wrap="nowrap"
                                           onDragStart={e => {
                                               if (e.target !== e.currentTarget) return
                                               // Stops here: the flow card around it has its own drag.
                                               e.stopPropagation()
                                               e.dataTransfer.effectAllowed = "move"
                                               e.dataTransfer.setData("text/plain", "")
                                               // The drag image: a copy of the step lifted like a card (padding, rounded
                                               // corners, shadow). It sits in a transparent frame so the shadow isn't cut off.
                                               const box = e.currentTarget.getBoundingClientRect()
                                               const ghost = document.createElement("div")
                                               ghost.className = "step-ghost"
                                               const copy = e.currentTarget.cloneNode(true)
                                               copy.style.width = `${box.width + 2 * GHOST.x}px`
                                               ghost.append(copy)
                                               document.body.append(ghost)
                                               e.dataTransfer.setDragImage(ghost, e.clientX - box.left + GHOST.frame + GHOST.x,
                                                   e.clientY - box.top + GHOST.frame + GHOST.y)
                                               setTimeout(() => ghost.remove())
                                               // Faded on the next render, after the browser took the drag image.
                                               setDrag({id: row.id, at: null})
                                           }}
                                           onDragOver={e => onStepDragOver(e, i)}
                                           onDrop={onStepDrop}
                                           onDragEnd={e => {
                                               e.currentTarget.draggable = false
                                               setDrag(null)
                                           }}>
                                        {/* Rows align at the top, so a field's error text grows it downwards;
                                            the handle and the delete button sit in a bottom-aligned group with the field next to them
                                            (Action and Delay never show an error), so they stay level with its input. */}
                                        <Group gap={15} align="flex-end" wrap="nowrap">
                                            {steps > 1 &&
                                                <div className="drag" title="Drag to reorder" aria-label="Drag to reorder"
                                                     onMouseDown={e => { e.currentTarget.closest(".option").draggable = true }}
                                                     onMouseUp={e => { e.currentTarget.closest(".option").draggable = false }}>
                                                    <IconGripVertical size={18}/>
                                                </div>}
                                        <NativeSelect label="Action" w={90} value={row.action}
                                                      data={[{value: "click", label: "Click"}, {value: "fill", label: "Fill"}]}
                                                      onChange={e => update(row.id, {action: e.currentTarget.value}, true)}/>
                                        </Group>
                                        <TextInput className="selector" label="CSS selector" style={{flex: 1, minWidth: 0}}
                                                   placeholder="e.g. #login-button" spellCheck={false}
                                                   value={row.selector} error={row.invalid.selector || false}
                                                   onChange={e => update(row.id, {selector: e.currentTarget.value})}
                                                   onBlur={() => {
                                                       flush()
                                                       if (autoSave && row.selector.trim()) checkUnique(warn)
                                                   }}
                                                   leftSectionPointerEvents="all"
                                                   leftSection={tabUrl &&
                                                       <ActionIcon variant="subtle" color="gray"
                                                                   title="Pick the element by clicking it on the page" aria-label="Pick element"
                                                                   onClick={() => pick(row)}>
                                                           <IconFocus2 size={18}/>
                                                       </ActionIcon>}/>
                                        {fill &&
                                            <ValueInput className="value" label="Value" style={{flex: 1, minWidth: 0}}
                                                        placeholder="Text to type in" spellCheck={false} autoComplete="off"
                                                        value={row.value} error={row.invalid.value || false}
                                                        onChange={e => update(row.id, {value: e.currentTarget.value})}
                                                        onBlur={flush}/>}
                                        <Group gap={15} align="flex-end" wrap="nowrap">
                                        <NumberInput label="Delay (ms)" w={110} min={0} step={100} placeholder="0"
                                                     value={row.delay} hideControls
                                                     title="Milliseconds to wait after the previous action (the first one counts from page load)"
                                                     onChange={value => update(row.id, {delay: value})}
                                                     onBlur={flush}/>
                                        <ActionIcon variant="outline" color="danger" size={36} title="Remove rule" aria-label="Remove rule"
                                                    tabIndex={-1}
                                                    onClick={() => {
                                                        const remove = () => {
                                                            setRows(rs => rs.filter(r => r.id !== row.id))
                                                            touch(true)
                                                            if (!autoSave) warn("Step removed. Click Save to apply.")
                                                        }
                                                        // A blank step goes without asking.
                                                        if (!row.selector?.trim() && !String(row.value ?? "").trim()) return remove()
                                                        setConfirm({
                                                        title: `Remove step ${i + 1}?`,
                                                        text: <>Step {i + 1} ({row.action}{row.selector ? <> on <code>{row.selector}</code></> : null}) will be removed.{!autoSave && " Click Save afterwards to apply."}</>,
                                                        label: "Remove step", Icon: IconTrash, run: remove,
                                                        })
                                                    }}>
                                            <IconTrash size={18}/>
                                        </ActionIcon>
                                        </Group>
                                    </Group>
                                </div>
                            )
                        })}
                        {dropAt === rows.length && stepPlaceholder}
                    </Stack>
                    <Group className="flow-footer" gap={16} wrap="nowrap">
                        <Button variant="subtle" color="danger" leftSection={<IconTrash size={16}/>}
                                onClick={askDeleteFlow}>Delete flow</Button>
                        <Box style={{flex: 1, minWidth: 0}}>
                            {feedback &&
                                <Text key={feedback.at} size="sm" fw={feedback.kind === "saved" ? 400 : 700} c={FEEDBACK_COLORS[feedback.kind]}
                                      className={feedback.kind === "saved" ? "saved-status" : undefined}
                                      style={{display: "flex", alignItems: "center", gap: 8}}>
                                    <FeedbackIcon size={18} style={{flex: "none"}}/>
                                    {feedback.text}
                                </Text>}
                        </Box>
                        {/* Clear all and Play only show when the flow has steps. */}
                        {steps > 0 &&
                        <Button variant="subtle" color="danger" onClick={() => setConfirm({
                                    title: "Clear all steps?",
                                    text: <>All {steps} {steps === 1 ? "step" : "steps"} of {name || "this flow"} for <strong>{url}</strong> will be removed and saved right away, in every profile. Do you want to continue?</>,
                                    label: "Clear all", Icon: IconEraser, run: clearAll,
                                })}
                                leftSection={<IconEraser size={16}/>}>
                            Clear all
                        </Button>}
                        {/* Save needs a step to save; a new, empty flow is saved by Add step + Save. */}
                        {autoSave === false && dirty
                            ? <Button leftSection={<IconDeviceFloppy size={16}/>} disabled={!steps} onClick={saveNow}
                                      title={steps ? undefined : "Add a step to save this flow"}>
                                Save
                            </Button>
                            : canPlay && <Button onClick={play}
                                                 leftSection={playing ? <Loader size={14} color="currentColor"/> : <IconPlayerPlayFilled size={16}/>}>
                                {playing ? "Playing…" : "Play"}
                            </Button>}
                    </Group>
                </Stack>
            </Collapse>
            <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)}/>
        </Stack>
    )
}