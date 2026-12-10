// One flow card's editing state and saving. Runs in the popup and the records page's URL modal.
// A save writes this flow only, on a fresh read. With auto save on every change is saved by itself
// (text fields AUTO_SAVE_DELAY after typing stops, or on blur; everything else at once); off, edits
// stay on screen until Save (or the list's Save all, which bumps saveAllTick).
import {useEffect, useRef, useState} from "react"
import {applyEditor, moveFlow, originOf, updateRecords, urlMatches} from "../lib/records.ts"
import {settings} from "../lib/settings.ts"
import {afterValuesSaved} from "../lib/vault.ts"
import {activeTab} from "../lib/tab.ts"
import {isComplete, missingFields, readRow, toRow} from "../lib/steps.ts"
import type {StepRow} from "../lib/steps.ts"
import type {StatusKind} from "../components/StatusLine.tsx"
import {useTimedMessage} from "./useTimedMessage.ts"

// How long auto save waits after the last keystroke in a text field.
const AUTO_SAVE_DELAY = 500

/** A message under the card. at: makes each "Saved" a new one, so its fade starts over. */
export interface Feedback { kind: StatusKind; text: string; at?: number }

/** Where a flow is saved. */
export interface FlowPlace { url: PageKey; id: FlowId }

export interface FlowEditorOptions {
    /** As listFlows gives it. */
    flow: Flow
    /** The site's own max attempts, if it has one (else the Settings default shows). */
    siteAttempts?: number
    /** The page under the popup, or null (records page). */
    tabUrl: string | null
    autoSave: boolean | null
    /** A new flow not in storage yet, so it starts out with changes to save. */
    unsaved: boolean
    saveAllTick: number
    /** A step that failed when played: that field shows the message as its error until it is edited. */
    fix: FixRequest | null
    /** Gets the records as written. */
    onSaved?: (records: Records) => void
    /** The flow was saved under a new address (called right before onSaved). */
    onMoved?: (from: FlowPlace, to: FlowPlace) => void
    /** Tells the list what is unsaved. */
    onDirtyChange?: (dirty: boolean) => void
    /** Opens the card, so a message about it shows. */
    reveal: () => void
    /** This profile has no key to save values with (lib/vault.ts needsKey). */
    needsKey?: boolean
}

export function useFlowEditor({flow, siteAttempts, tabUrl, autoSave, unsaved, saveAllTick, fix, onSaved, onMoved, onDirtyChange, reveal}: FlowEditorOptions) {
    const {url, id, created} = flow
    const [address, setAddress] = useState(url) // the "Runs on" field; a save moves the flow there
    // Where the flow is saved now: ahead of the props, for a save or delete queued behind a move.
    const place = useRef<FlowPlace>({url, id})
    const origin = originOf(address) // the attempts limit is per site, not per page
    const [rows, setRows] = useState<StepRow[]>(() => flow.steps.map(toRow)
        .map((row, i) => fix && i === fix.index ? {...row, invalid: {[fix.field]: fix.message}} : row))
    const [name, setName] = useState(() => flow.name || "Flow 1") // only pre-1.3 flows have no name, and each was its page's only one
    const [enabled, setEnabled] = useState(() => !flow.disabled)
    const savedName = useRef(flow.name || "Flow 1")
    const nameToSave = () => name.trim() || savedName.current // a cleared name keeps the last one
    // "" while the field is empty.
    const [attempts, setAttempts] = useState<number | string>(() => siteAttempts || settings.maxAttempts)
    const [attemptsChanged, setAttemptsChanged] = useState(false)
    // Moved to another site: that site's limit.
    useEffect(() => { if (!attemptsChanged) setAttempts(siteAttempts || settings.maxAttempts) }, [originOf(url)])
    const [dirty, setDirty] = useState(!!unsaved)
    // Bumped on every edit, so a save that finishes after a newer edit doesn't mark it saved.
    const revision = useRef(0)
    // The next auto save runs at once rather than after the typing delay.
    const urgent = useRef(false)
    // The scheduled auto save, run early on blur, Play, or when the card or the popup goes away.
    const pending = useRef<(() => void) | null>(null)
    // Every message fades out on its own.
    const [feedback, setFeedback] = useTimedMessage<Feedback>(f => f.kind === "saved" ? 2000 : 5000)
    const error = (text: string) => setFeedback({kind: "error", text})
    const warn = (text: string) => setFeedback({kind: "warn", text})

    // Marks an edit. now: switches, selects, adding, removing and moving steps auto save at once.
    function touch(now = false) {
        revision.current++
        if (now) urgent.current = true
        setDirty(true)
    }
    function update(id: number, patch: Partial<StepRow>, now = false) {
        setRows(rs => rs.map(r => r.id === id ? {...r, ...patch, invalid: {}} : r))
        touch(now)
    }
    // Saves the complete steps in on-screen order; unfinished ones stay on screen, still unsaved.
    // done: a message to show; without it, a quiet "Saved" that fades.
    // currentRows: the rows to save when the state update that set them hasn't rendered yet.
    async function save(done?: string, currentRows = rows) {
        const at = revision.current
        const steps = currentRows.filter(isComplete).map(readRow)
        const keepAttempts = attemptsChanged && attempts !== "" // an emptied field isn't saved as the default
        const limit = keepAttempts ? Math.max(1, parseInt(String(attempts), 10) || settings.maxAttempts) : null
        const savedAs = nameToSave()
        try {
            let to = place.current
            const written = await updateRecords(fresh => {
                const values = {name: savedAs, steps, enabled, created, origin, maxAttempts: limit}
                to = place.current
                if (address === to.url) return applyEditor(fresh, to.url, to.id, values)
                const moved = moveFlow(fresh, to, address, values)
                to = {url: address, id: moved.id}
                return moved.patch
            })
            if (to !== place.current) {
                onMoved?.(place.current, to)
                place.current = to
            }
            onSaved?.(written)
        } catch (err) {
            error("Couldn't save: " + (err as Error).message)
            return false
        }
        savedName.current = savedAs
        if (steps.some(s => s.action === "fill")) afterValuesSaved()
        if (revision.current === at) {
            setDirty(currentRows.length !== steps.length)
            if (keepAttempts) setAttemptsChanged(false)
        }
        setFeedback(done ? {kind: "success", text: done} : {kind: "saved", text: "Saved", at: Date.now()})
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
            save(undefined, rows)
        }
        const timer = setTimeout(run, urgent.current ? 0 : AUTO_SAVE_DELAY)
        urgent.current = false
        pending.current = run
        return () => clearTimeout(timer)
    }, [autoSave, dirty, rows, name, enabled, attempts, address])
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
            reveal()
            return warn("Add a step before saving this flow.")
        }
        if (checkRequired() && await checkUnique()) return save()
        reveal() // so the message shows
    }
    useEffect(() => { if (saveAllTick && dirty) saveNow() }, [saveAllTick])
    // A step without a selector would be dropped on save without a word, so refuse
    // to save the flow until every step has one.
    function checkRequired() {
        let first: string | null = null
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
        if (!tabUrl || !urlMatches(tabUrl, address)) return true
        const checked = rows.filter(r => r.selector.trim())
        const tab = await activeTab()
        let counts: number[]
        try {
            // Serialized into the page, so it can't use selector.js: a copy of its count().
            const [injected] = await chrome.scripting.executeScript({
                target: {tabId: tab.id!},
                // count() of selector.js, shadow DOM parts (" >>> ") included.
                func: (selectors: string[]) => selectors.map(s => {
                    try {
                        let found: (Document | Element)[] = [document]
                        for (const part of s.split(" >>> ")) found = found.flatMap(node => {
                            const scope = node === document ? document : (node as Element).shadowRoot
                            return scope ? [...scope.querySelectorAll(part)] : []
                        })
                        return found.length
                    } catch { return -1 }
                }),
                args: [checked.map(r => r.selector)],
            })
            counts = injected.result!
        } catch {
            return true // can't inspect this page; the runner still skips ambiguous steps
        }
        let problem: string | null = null
        const bad = new Set<number>()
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
    const flowTarget = (): FlowTarget => ({...place.current, name: nameToSave(), created, disabled: !enabled})
    // Nothing left to save (the flow is being deleted).
    const dropPending = () => { pending.current = null }

    return {
        autoSave, origin, address, setAddress, rows, setRows, name, setName, nameToSave, enabled, setEnabled,
        attempts, setAttempts, attemptsChanged, setAttemptsChanged, dirty, feedback, error, warn,
        touch, update, save, flush, saveNow, checkUnique, flowTarget, dropPending,
    }
}

export type FlowEditor = ReturnType<typeof useFlowEditor>
