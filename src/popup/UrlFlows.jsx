import {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react"
import {Alert, Box, Button, Group, Loader, Paper, Stack, Text} from "@mantine/core"
import {IconArrowDown, IconCircleX, IconDeviceFloppy, IconEraser, IconGripVertical, IconPlayerPlayFilled, IconPlayerStopFilled, IconPlus} from "@tabler/icons-react"
import FlowPanel, {ConfirmDialog, SiteTitle} from "./FlowPanel.jsx"
import {store, urlMatches, listFlows, autorunSteps, deleteFlow, deleteUrl, reorderFlows, applyEditor, playOnTab, updateRecords, useAutoSave} from "./lib.js"

// A flow that exists only on screen until it is saved: right away with auto save, else by its Save,
// Save all, Record / Target (which save first) or a reorder.
const newDraft = (url, n) => ({url, id: crypto.randomUUID(), name: `Flow ${n}`, steps: [], disabled: false, created: Date.now()})

// Keeps a scroll box's content the same width whether or not its scrollbar shows: while it
// shows, its width comes off the right padding. Watches the box and every card in it, since
// a card opening or closing is what makes the scrollbar come and go.
function useScrollbarPadding(ref, padding) {
    useEffect(() => {
        const box = ref.current
        if (!box) return
        const update = () => {
            const bar = box.offsetWidth - box.clientWidth // 0 without a scrollbar
            box.style.paddingRight = `${Math.max(0, padding - bar)}px`
        }
        const resize = new ResizeObserver(update)
        const watch = () => {
            resize.disconnect()
            resize.observe(box)
            for (const child of box.children) resize.observe(child)
            update()
        }
        const mutations = new MutationObserver(watch)
        mutations.observe(box, {childList: true})
        watch()
        return () => { resize.disconnect(); mutations.disconnect() }
    }, [ref, padding])
}

// The automations screen of one URL: a bar with the URL and the page-level actions (Add auto
// flow, Play, Clear all), then one FlowPanel card per flow. The popup shows it for the page under
// it (tabUrl set: wildcard flows that also run there are listed too, and Play / Target / Record
// work on that tab); the records page shows it in a modal (tabUrl null: those are hidden).
// openFlow = {url, id} of the card to show open; without it the first card opens.
// fix = {url, id, index, field, message}: a step that failed in a run, marked in its card on the
// first load only (cards remount on later reloads). extra: what ends the bar (the modal's close
// button). Reads the records itself on mount.
// playing: the Play running on the tab ("all" or "<url>\n<flowId>", see usePlaying), or null. While
// set, a notice (with onStop) shows on top and everything below is disabled by one <fieldset disabled>;
// the button that started the run shows it playing.
export default function UrlFlows({url, tabUrl = null, openFlow = null, fix = null, extra = null, playing = null, onStop = null}) {
    // null while loading; {data} once read; {error} when the read failed. A failed read
    // draws no editor at all, so nothing can be saved over the real records.
    const [records, setRecords] = useState(null)
    const [loadCount, setLoadCount] = useState(0)
    // New flows not read back from storage yet. A page with no flows shows the empty state,
    // never a placeholder flow, so deleting the last one really leaves none.
    const [drafts, setDrafts] = useState([])
    const [error, setError] = useState(null)
    const [confirm, setConfirm] = useState(null)
    // While a card is dragged it stays in place, faded, and a placeholder marks where it would
    // land: {key, at}, at = index into shown (0 = before the first card).
    const [drag, setDrag] = useState(null)
    // Where each card was (key -> top) just before a drop; once the new order renders, every card
    // slides from there to its new place instead of jumping (FLIP).
    const before = useRef(null)
    const [flip, setFlip] = useState(0)
    // Each card's open state by key. Cards remount after every reload (a reorder, Clear all…);
    // this keeps an open card open and a closed one closed, wherever it ends up.
    const openCards = useRef({})
    const flowsBox = useRef(null)
    useScrollbarPadding(flowsBox, 20)
    const [autoSave] = useAutoSave()
    // Cards with unsaved changes (key -> true), for the footer's Save all; saveAll bumps to run it.
    const [unsaved, setUnsaved] = useState({})
    const [saveAll, setSaveAll] = useState(0)

    const load = useCallback(async () => {
        try {
            const data = await store.get()
            setDrafts([])
            setRecords({data})
        } catch (err) {
            setRecords({error: err.message})
        }
        setLoadCount(n => n + 1)
    }, [])

    useEffect(() => { load() }, [load])

    useEffect(() => {
        if (!error) return
        const timer = setTimeout(() => setError(null), 5000)
        return () => clearTimeout(timer)
    }, [error])

    const data = records?.data
    const flows = data ? listFlows(data) : []
    const own = flows.filter(f => f.url === url)
    const added = drafts.filter(d => !own.some(f => f.id === d.id))
    // Saved flows in run order (creation order, wildcard flows that also run here included),
    // then the new unsaved ones.
    const saved = [...own, ...(tabUrl ? flows.filter(f => f.url !== url && urlMatches(tabUrl, f.url)) : [])]
        .sort((a, b) => a.created - b.created)
    const keyOf = f => `${f.url}\n${f.id}`
    const shown = [...saved, ...added]
    const canDrag = shown.length > 1

    const addFlow = () => setDrafts([...added, newDraft(url, own.length + added.length + 1)])

    const removeFlow = flow => {
        setDrafts(ds => ds.filter(d => d.id !== flow.id))
        setRecords(r => ({...r, data: {...r.data, ...deleteFlow(r.data, flow.url, flow.id)}}))
    }

    // Drag-and-drop of whole flows; only the grip starts a drag. The order is saved on drop and
    // the cards reload, so unsaved edits in other cards are lost: save them first.
    const dragFrom = drag ? shown.findIndex(f => keyOf(f) === drag.key) : -1
    // Landing right before or right after itself changes nothing: no placeholder there.
    const dropAt = drag && drag.at !== null && drag.at !== dragFrom && drag.at !== dragFrom + 1 ? drag.at : null

    function onDragOver(e, i) {
        if (!drag) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "move"
        const box = e.currentTarget.getBoundingClientRect()
        const at = i + (e.clientY > box.top + box.height / 2 ? 1 : 0)
        if (at !== drag.at) setDrag({...drag, at})
    }

    // The new order shows in the same frame as the drop (no reload in between, which flashed the
    // old order), the cards slide into it, and it is saved in the background. Cards don't remount,
    // so open/closed state and unsaved edits stay.
    function onDrop(e) {
        e.preventDefault()
        const at = dropAt
        if (at === null) return setDrag(null)
        before.current = Object.fromEntries([...flowsBox.current.querySelectorAll(".flow-row")]
            .map(row => [row.dataset.key, row.getBoundingClientRect().top]))
        // The dropped card starts from the placeholder, where it was let go, not from its old slot.
        const slot = flowsBox.current.querySelector(".flow-drop")
        if (slot) before.current[drag.key] = slot.getBoundingClientRect().top
        const order = [...shown]
        const [moved] = order.splice(dragFrom, 1)
        order.splice(at > dragFrom ? at - 1 : at, 0, moved)
        // New flows get saved (empty) too, so they can hold their place.
        const reorder = records => {
            let next = records
            for (const draft of added) {
                next = {...next, ...applyEditor(next, draft.url, draft.id, {name: draft.name, steps: [], enabled: true, created: draft.created})}
            }
            return {...next, ...reorderFlows(next, order)}
        }
        setRecords(r => ({...r, data: reorder(r.data)}))
        setDrafts([])
        setDrag(null)
        setFlip(n => n + 1)
        updateRecords(reorder).catch(err => {
            setError("Couldn't save the new order: " + err.message)
            load()
        })
    }

    useLayoutEffect(() => {
        const tops = before.current
        if (!tops || !flowsBox.current) return
        before.current = null
        for (const row of flowsBox.current.querySelectorAll(".flow-row")) {
            const dy = tops[row.dataset.key] - row.getBoundingClientRect().top
            if (dy) row.animate([{transform: `translateY(${dy}px)`}, {transform: "none"}],
                {duration: 300, easing: "cubic-bezier(.2, .8, .2, 1)"})
        }
        // The arrows can't slide with "their" card (they belong to positions, not cards): they
        // fade back in once the cards have mostly settled.
        for (const arrow of flowsBox.current.querySelectorAll(".flow-arrow")) {
            arrow.animate([{opacity: 0}, {opacity: 1}], {duration: 150, delay: 200, fill: "backwards"})
        }
    }, [flip])

    const placeholder = <div key="drop-here" className="flow-drop" onDragOver={e => { e.preventDefault() }} onDrop={onDrop}>
        Drop here
    </div>

    async function clearUrl() {
        try {
            await updateRecords(fresh => deleteUrl(fresh, url))
        } catch (err) {
            return setError("Couldn't delete, nothing was changed: " + err.message)
        }
        load()
    }

    // Same as a page load: the saved, enabled flows that match the page, in creation order.
    // Manual, so it isn't counted against max attempts.
    async function playAll() {
        try {
            const steps = autorunSteps(await store.get(), tabUrl)
            if (!steps.length) return setError("No flow with Auto-run on and saved steps to play on this page.")
            if (await playOnTab(steps, "all") === "busy") return setError("Auto Flow is already recording or playing on this page.")
            window.close()
        } catch (err) {
            setError("Can't play on this page: " + err.message)
        }
    }

    const count = own.length
    const unsavedCount = shown.filter(f => unsaved[keyOf(f)]).length
    return (
        <div className="url-flows">
            {playing &&
                <Alert className="playing-notice" color="blue" radius={0} p="xs" px={20}>
                    <Group justify="space-between" wrap="nowrap" gap={16}>
                        <Text size="sm">A flow is playing on this page. Stop it to edit, here or from the bar on the page.</Text>
                        <Button size="xs" color="red" leftSection={<IconPlayerStopFilled size={14}/>} onClick={onStop}>
                            Stop
                        </Button>
                    </Group>
                </Alert>}
            {/* display: contents, so the bar, the cards and the footer stay the column's own items. */}
            <fieldset className="lock" disabled={!!playing}>
            <Group className="url-bar" justify="space-between" wrap="nowrap" gap={16}>
                <Stack gap={2} style={{flex: 1, minWidth: 0}}>
                    <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                        {tabUrl ? "This page" : "Page"} · {count} {count === 1 ? "flow" : "flows"}
                    </Text>
                    {/* In the popup that page is the open tab: no link to open it again. */}
                    <SiteTitle url={url} link={!tabUrl}/>
                </Stack>
                <Group gap={8} wrap="nowrap">
                    {/* Clear all and Play All Flows only show when there is a flow to act on. */}
                    {count > 0 &&
                    <Button variant="subtle" color="danger" leftSection={<IconEraser size={16}/>}
                            onClick={() => setConfirm({
                                title: "Clear all flows?",
                                text: <>All {count} {count === 1 ? "flow" : "flows"} for <strong>{url}</strong> will be deleted from every profile. Do you want to continue?</>,
                                label: "Clear all", Icon: IconEraser, run: clearUrl,
                            })}>
                        Clear all
                    </Button>}
                    {tabUrl && count > 1 &&
                        <Button variant="outline" onClick={playAll} className={playing === "all" ? "playing" : undefined}
                                leftSection={playing === "all" ? <Loader size={14} color="currentColor"/> : <IconPlayerPlayFilled size={16}/>}
                                title="Run the saved flows of this page that have Auto-run on, in order"
                                style={{whiteSpace: "nowrap"}}>
                            {playing === "all" ? "Playing…" : "Play All Flows"}
                        </Button>}
                    <Button leftSection={<IconPlus size={16}/>} disabled={!data} onClick={addFlow}
                            style={{whiteSpace: "nowrap"}}>
                        Add auto flow
                    </Button>
                    {extra}
                </Group>
            </Group>

            <Stack ref={flowsBox} className="flows" gap={12}>
                {(error || records?.error) &&
                    <Text c="red" fw={700} size="sm" style={{display: "flex", alignItems: "center", gap: 8}}>
                        <IconCircleX size={18} style={{flex: "none"}}/>
                        {error || `Couldn't read the saved records, so editing is off. Reopen to try again. (${records.error})`}
                    </Text>}
                {data && !shown.length &&
                    <div className="empty">
                        <Text fw={700}>No flows for this page</Text>
                        <Text size="sm" c="dimmed">Click <strong>Add auto flow</strong> to create one.</Text>
                    </div>}
                {/* The flows run one after another, top to bottom: an arrow between each two. */}
                {data && shown.map((flow, i) => [
                    dropAt === i && placeholder,
                    i > 0 && <div key={`arrow:${keyOf(flow)}`} className="flow-arrow"><IconArrowDown size={20}/></div>,
                    <Group key={`${loadCount}:${keyOf(flow)}`} data-key={keyOf(flow)} gap={8} align="flex-start" wrap="nowrap"
                           className={"flow-row" + (drag?.key === keyOf(flow) ? " dragging" : "")}
                           onDragStart={e => {
                               // Steps inside the card drag on their own; only the card's grip starts a flow drag.
                               if (e.target !== e.currentTarget) return
                               e.dataTransfer.effectAllowed = "move"
                               e.dataTransfer.setData("text/plain", keyOf(flow))
                               setDrag({key: keyOf(flow), at: null})
                           }}
                           onDragOver={e => onDragOver(e, i)}
                           onDrop={onDrop}
                           onDragEnd={e => {
                               e.currentTarget.draggable = false
                               setDrag(null)
                           }}>
                        <Paper withBorder radius="md" p={15} bg="white" style={{flex: 1, minWidth: 0}}>
                            <FlowPanel flow={flow} data={data} tabUrl={tabUrl} isNew={drafts.includes(flow)} showUrl={flow.url !== url}
                                       playing={playing === keyOf(flow)}
                                       autoSave={autoSave} unsaved={added.includes(flow)} saveAllTick={saveAll}
                                       fix={loadCount === 1 && fix?.url === flow.url && fix.id === flow.id ? fix : null}
                                       onSaved={written => setRecords({data: written})}
                                       onDirtyChange={dirty => setUnsaved(u => !!u[keyOf(flow)] === dirty ? u : {...u, [keyOf(flow)]: dirty})}
                                       grip={canDrag &&
                                           // Inside the card's header, left of the chevron; it makes the whole row draggable.
                                           <Box className="flow-grip" title="Drag to change the run order"
                                                onMouseDown={e => { e.currentTarget.closest(".flow-row").draggable = true }}
                                                onMouseUp={e => { e.currentTarget.closest(".flow-row").draggable = false }}>
                                               <IconGripVertical size={18}/>
                                           </Box>}
                                       initiallyOpen={openCards.current[keyOf(flow)] ??
                                           (drafts.includes(flow) || (openFlow ? openFlow.url === flow.url && openFlow.id === flow.id : i === 0))}
                                       onOpenChange={open => { openCards.current[keyOf(flow)] = open }}
                                       onDeleted={() => removeFlow(flow)}/>
                        </Paper>
                    </Group>,
                ])}
                {dropAt === shown.length && placeholder}
            </Stack>

            {/* Auto save off: Save all, for every card with changes (new flows included). */}
            {autoSave === false && unsavedCount > 0 &&
                <Group className="url-footer" justify="space-between" wrap="nowrap" gap={16}>
                    <Text size="sm" c="dimmed">{unsavedCount} unsaved {unsavedCount === 1 ? "flow" : "flows"}</Text>
                    <Button leftSection={<IconDeviceFloppy size={16}/>} disabled={!shown.length}
                            onClick={() => setSaveAll(n => n + 1)}>
                        Save all
                    </Button>
                </Group>}
            </fieldset>

            <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)}/>
        </div>
    )
}
