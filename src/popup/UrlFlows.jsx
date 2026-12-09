import {useEffect, useRef, useState} from "react"
import {Box, Button, Group, Loader, Paper, Stack, Text} from "@mantine/core"
import {IconArrowDown, IconDeviceFloppy, IconEraser, IconGripVertical, IconPlayerPlayFilled, IconPlayerStopFilled, IconPlus} from "@tabler/icons-react"
import FlowPanel from "./FlowPanel.jsx"
import SiteTitle from "./components/SiteTitle.tsx"
import {useConfirm} from "./components/ConfirmDialog.tsx"
import {store, urlMatches, listFlows, autorunSteps, deleteFlow, deleteUrl, reorderFlows, applyEditor, updateRecords} from "./lib/records.ts"
import {playOnTab} from "./lib/tab.ts"
import {useAutoSave} from "./hooks/useChromeStorage.ts"
import {useRecords} from "./hooks/useRecords.ts"
import {useTimedMessage} from "./hooks/useTimedMessage.ts"
import {useDragReorder} from "./hooks/useDragReorder.tsx"
import {plural} from "./lib/text.ts"
import StatusLine from "./components/StatusLine.tsx"
import EmptyState from "./components/EmptyState.tsx"
import Notice from "./components/Notice.tsx"
import {ICON, SPACE} from "./theme.ts"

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
    // New flows not read back from storage yet. A page with no flows shows the empty state,
    // never a placeholder flow, so deleting the last one really leaves none. A read drops them.
    const [drafts, setDrafts] = useState([])
    // A failed read draws no editor at all, so nothing can be saved over the real records.
    // loadCount: the cards' keys, so they remount after every read.
    const {records, setRecords, load, loads: loadCount, remove} = useRecords(() => setDrafts([]))
    const [error, setError] = useTimedMessage(5000)
    const [ask, confirmDialog] = useConfirm()
    // Each card's open state by key. Cards remount after every reload (a reorder, Clear all…);
    // this keeps an open card open and a closed one closed, wherever it ends up.
    const openCards = useRef({})
    const flowsBox = useRef(null)
    useScrollbarPadding(flowsBox, SPACE.pagePx) // .flows' padding, --af-page-px
    const [autoSave] = useAutoSave()
    // Cards with unsaved changes (key -> true), for the footer's Save all; saveAll bumps to run it.
    const [unsaved, setUnsaved] = useState({})
    const [saveAll, setSaveAll] = useState(0)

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

    // Drag-and-drop of whole flows; only the card's grip starts it. The new order shows in the same
    // frame as the drop (no reload in between, which flashed the old order), the cards slide into it,
    // and it is saved in the background. Cards don't remount, so open/closed state and unsaved edits stay.
    const drag = useDragReorder({items: shown, keyOf, box: flowsBox, onMove: order => {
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
        updateRecords(reorder).catch(err => {
            setError("Couldn't save the new order: " + err.message)
            load()
        })
    }})

    const clearUrl = () => remove(fresh => deleteUrl(fresh, url), setError)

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
                <Notice className="playing-notice" color="blue" actionColor="red"
                        actionLabel="Stop" actionIcon={IconPlayerStopFilled} onAction={onStop}>
                    A flow is playing on this page. Stop it to edit, here or from the bar on the page.
                </Notice>}
            {/* display: contents, so the bar, the cards and the footer stay the column's own items. */}
            <fieldset className="lock" disabled={!!playing}>
            <Group className="url-bar" justify="space-between" wrap="nowrap" gap="md">
                <Stack gap={2} flex={1} miw={0}>
                    <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                        {tabUrl ? "This page" : "Page"} · {count} {plural(count, "flow")}
                    </Text>
                    {/* In the popup that page is the open tab: no link to open it again. */}
                    <SiteTitle url={url} link={!tabUrl}/>
                </Stack>
                <Group gap={8} wrap="nowrap">
                    {/* Clear all and Play All Flows only show when there is a flow to act on. */}
                    {count > 0 &&
                    <Button variant="subtle" color="danger" leftSection={<IconEraser size={ICON.md}/>}
                            onClick={() => ask({
                                title: "Clear all flows?",
                                text: <>All {count} {plural(count, "flow")} for <strong>{url}</strong> will be deleted from every profile. Do you want to continue?</>,
                                label: "Clear all", Icon: IconEraser, run: clearUrl,
                            })}>
                        Clear all
                    </Button>}
                    {tabUrl && count > 1 &&
                        <Button variant="outline" onClick={playAll}
                                leftSection={playing === "all" ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}
                                title="Run the saved flows of this page that have Auto-run on, in order">
                            {playing === "all" ? "Playing…" : "Play All Flows"}
                        </Button>}
                    <Button leftSection={<IconPlus size={ICON.md}/>} disabled={!data} onClick={addFlow}>
                        Add auto flow
                    </Button>
                    {extra}
                </Group>
            </Group>

            <Stack ref={flowsBox} className="flows" gap="sm">
                {(error || records?.error) &&
                    <StatusLine kind="error">
                        {error || `Couldn't read the saved records, so editing is off. Reopen to try again. (${records.error})`}
                    </StatusLine>}
                {data && !shown.length &&
                    <EmptyState title="No flows for this page">Click <strong>Add auto flow</strong> to create one.</EmptyState>}
                {/* The flows run one after another, top to bottom: an arrow between each two. */}
                {data && shown.map((flow, i) => [
                    drag.placeholder(i),
                    i > 0 && <div key={`arrow:${keyOf(flow)}`} className="flow-arrow" {...drag.arrowProps}><IconArrowDown size={ICON.xl}/></div>,
                    <Group key={`${loadCount}:${keyOf(flow)}`} {...drag.itemProps(i, keyOf(flow))} gap={8} align="flex-start" wrap="nowrap"
                           className={"flow-row" + (drag.dragging === keyOf(flow) ? " dragging" : "")}>
                        <Paper withBorder radius="md" p={SPACE.cardP} bg="white" flex={1} miw={0}>
                            <FlowPanel flow={flow} data={data} tabUrl={tabUrl} isNew={drafts.includes(flow)} showUrl={flow.url !== url}
                                       playing={playing === keyOf(flow)}
                                       autoSave={autoSave} unsaved={added.includes(flow)} saveAllTick={saveAll}
                                       fix={loadCount === 1 && fix?.url === flow.url && fix.id === flow.id ? fix : null}
                                       onSaved={written => setRecords({data: written})}
                                       onDirtyChange={dirty => setUnsaved(u => !!u[keyOf(flow)] === dirty ? u : {...u, [keyOf(flow)]: dirty})}
                                       grip={canDrag &&
                                           // Inside the card's header, left of the chevron; it makes the whole row draggable.
                                           <Box className="flow-grip" title="Drag to change the run order"
                                                data-no-toggle {...drag.gripProps}>
                                               <IconGripVertical size={ICON.lg}/>
                                           </Box>}
                                       initiallyOpen={openCards.current[keyOf(flow)] ??
                                           (drafts.includes(flow) || (openFlow ? openFlow.url === flow.url && openFlow.id === flow.id : i === 0))}
                                       onOpenChange={open => { openCards.current[keyOf(flow)] = open }}
                                       onDeleted={() => removeFlow(flow)}/>
                        </Paper>
                    </Group>,
                ])}
                {drag.placeholder(shown.length)}
            </Stack>

            {/* Auto save off: Save all, for every card with changes (new flows included). */}
            {autoSave === false && unsavedCount > 0 &&
                <Group className="url-footer" justify="space-between" wrap="nowrap" gap="md">
                    <Text size="sm" c="dimmed">{unsavedCount} unsaved {plural(unsavedCount, "flow")}</Text>
                    <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!shown.length}
                            onClick={() => setSaveAll(n => n + 1)}>
                        Save all
                    </Button>
                </Group>}
            </fieldset>

            {confirmDialog}
        </div>
    )
}
