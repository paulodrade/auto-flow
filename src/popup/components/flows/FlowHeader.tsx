// A flow card's header: what the card shows open or closed. Runs in the side panel and the URL modal.
import type {MouseEvent, ReactNode} from "react"
import {ActionIcon, Box, Group, NumberInput, Stack, Switch, Text, TextInput, Tooltip, UnstyledButton} from "@mantine/core"
import {IconChevronRight, IconLock, IconPlayerPlayFilled, IconPlayerRecordFilled, IconPlus, IconTrash} from "@tabler/icons-react"
import SiteTitle from "../SiteTitle.tsx"
import LockedButton from "../LockedButton.tsx"
import {plural} from "../../lib/text.ts"
import {settings} from "../../lib/settings.ts"
import {sitePattern} from "../../lib/records.ts"
import {PENDING_AUTORUN_KEY} from "../../lib/keys.ts"
import {useNarrow} from "../../hooks/useNarrow.ts"
import type {FlowEditor} from "../../hooks/useFlowEditor.ts"
import {CARD_ACTION, ICON, MULTILINE_TOOLTIP} from "../../theme.ts"

interface FlowHeaderProps {
    editor: FlowEditor
    url: PageKey
    open: boolean
    /** The id of the card's collapsible body, which the expand button controls. */
    bodyId: string
    onToggle: () => void
    /** The list's drag grip, left of the chevron. */
    grip: ReactNode
    /** Only a wildcard flow names its own URL (the bar above shows the page's). */
    showUrl: boolean
    /** Play is offered: side panel only, saved steps only. */
    canPlay: boolean
    playing: boolean
    /** Record is offered: it needs the page under the side panel. */
    canRecord: boolean
    /** Record would be offered but this profile has no key to save values with: a lock takes its place. */
    recordLocked: boolean
    /** Fills values sealed with a key this profile doesn't hold: a lock says why everything is off,
     * and Delete stays usable (the card's fieldset turns every real button off). */
    locked: boolean
    onPlay: () => void
    onDelete: () => void
    onAddStep: () => void
    onRecord: () => void
}

/** [grip] | chevron | Auto-run switch | name (+ URL), then the step count and the card's actions:
 * Play and Delete while closed; max attempts, Add step and Record while open. */
export default function FlowHeader({editor, url, open, bodyId, onToggle, grip, showUrl, canPlay, playing, canRecord, recordLocked, locked, onPlay, onDelete, onAddStep, onRecord}: FlowHeaderProps) {
    const {name, setName, nameToSave, enabled, setEnabled, attempts, setAttempts, attemptsChanged, setAttemptsChanged, origin, rows, touch, flush, warn} = editor
    // The header area itself opens and closes the card; its controls keep their own clicks.
    function onHeaderClick(e: MouseEvent) {
        if (!(e.target as Element).closest("input, button, label, select, a, [data-no-toggle]")) onToggle()
    }
    function setAutorun(on: boolean) {
        setEnabled(on)
        touch(true)
        if (!editor.autoSave) warn(`Auto-run ${on ? "on" : "off"}. Click Save to apply.`)
    }
    // Turning Auto-run on asks Chrome for access to this flow's site first, straight from the click
    // (a user gesture): denied, the switch stays off. The request left in session storage lets the
    // service worker finish the job if the side panel closes while Chrome asks.
    function switchAutorun(on: boolean) {
        if (!on) return setAutorun(false)
        const pattern = sitePattern(url)
        if (!pattern) return warn("Auto-run can't be turned on for this address: its * doesn't name a site.")
        const asked = chrome.permissions.request({origins: [pattern]})
        chrome.storage.session.set({[PENDING_AUTORUN_KEY]: {url, id: editor.flowTarget().id, pattern, at: Date.now()}})
        asked.then(granted => granted ? setAutorun(true) : warn("Auto-run stays off: access to this site wasn't allowed."),
            err => warn("Auto-run stays off: " + (err as Error).message))
            .finally(() => chrome.storage.session.remove(PENDING_AUTORUN_KEY))
    }
    const steps = rows.length
    const narrow = useNarrow() // the actions go on a line of their own
    const actions = {gap: narrow ? 8 : "md", wrap: "nowrap", flex: narrow ? "1 1 100%" : undefined, justify: "flex-end"} as const
    const deleteLocked = <LockedButton label="Delete flow" Icon={IconTrash} color="danger" onClick={onDelete}
                                       size={CARD_ACTION.size} iconSize={ICON.lg}/>
    const stepCount = <Text size="sm" c="dimmed" className="nowrap" flex={narrow ? 1 : undefined}>{steps} {plural(steps, "step")}</Text>
    return (
        <Group className="flow-header" justify="space-between" wrap={narrow ? "wrap" : "nowrap"} gap={narrow ? 8 : 40} onClick={onHeaderClick}>
            <Group gap={8} wrap="nowrap" align="center" flex={narrow ? "1 1 100%" : 1} miw={0}>
                    {grip}
                    {locked &&
                        <Tooltip {...MULTILINE_TOOLTIP} label="Locked: encrypted on another profile. Enter that profile's key to edit or run it.">
                            <Box display="flex" c="orange.7" aria-label="Locked: encrypted on another profile" role="img"><IconLock size={ICON.lg}/></Box>
                        </Tooltip>}
                    {/* The header itself toggles on click; this is the same for the keyboard and screen readers. */}
                    <UnstyledButton className="flow-toggle" aria-expanded={open} aria-controls={bodyId}
                                    aria-label={open ? "Collapse flow" : "Expand flow"} onClick={onToggle}>
                        <IconChevronRight size={ICON.lg} className={"chevron" + (open ? " open" : "")}/>
                    </UnstyledButton>
                    {/* No visible label: the tooltip says what it does, like the icon buttons. */}
                    <Tooltip {...MULTILINE_TOOLTIP} label={enabled
                        ? "Auto-run on: this flow runs by itself when the page loads."
                        : "Auto-run off: this flow only runs with Play. Turning it on asks for access to this site."}>
                        <Box display="flex">
                            <Switch checked={enabled} aria-label="Auto-run" onChange={e => switchAutorun(e.currentTarget.checked)}/>
                        </Box>
                    </Tooltip>
                    <Stack gap={2} flex={1} miw={0}>
                        <Group gap={8} wrap="nowrap">
                            <TextInput size="xs" w={narrow ? undefined : 220} flex={narrow ? 1 : undefined} value={name} aria-label="Flow name" wrapperProps={{"data-no-toggle": true}}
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
                        {showUrl && <SiteTitle url={url}/>}
                    </Stack>
            </Group>
            {!open
                ? <Group {...actions}>
                    {stepCount}
                    {canPlay &&
                        <Tooltip label={playing ? "Playing…" : "Play this flow"}>
                            <ActionIcon {...CARD_ACTION} aria-label={playing ? "Playing…" : "Play this flow"}
                                        loading={playing} onClick={onPlay}>
                                <IconPlayerPlayFilled size={ICON.lg}/>
                            </ActionIcon>
                        </Tooltip>}
                    {locked
                        ? deleteLocked
                        : <Tooltip label="Delete flow">
                            <ActionIcon {...CARD_ACTION} color="danger" aria-label="Delete flow" onClick={onDelete}>
                                <IconTrash size={ICON.lg}/>
                            </ActionIcon>
                        </Tooltip>}
                </Group>
                : <Group {...actions}>
                {stepCount}
                {origin &&
                    <Group gap={8} wrap="nowrap" title="How many times in a row the flow may run in one tab before it stops (e.g. a page that keeps reloading after the flow submits it)">
                        <Text component="label" size="sm" c="dimmed" className="nowrap">Max attempts</Text>
                        <NumberInput w={narrow ? 56 : 70} min={1} step={1} value={attempts} aria-label="Max attempts" wrapperProps={{"data-no-toggle": true}}
                                     hideControls
                                     onChange={value => {
                                         setAttempts(value)
                                         setAttemptsChanged(true)
                                         touch()
                                     }}
                                     onBlur={() => {
                                         const value = Math.max(1, parseInt(String(attempts), 10) || settings.maxAttempts)
                                         if (value === attempts) return flush()
                                         setAttempts(value) // an emptied or bad value becomes a real one, saved at once
                                         if (attemptsChanged) touch(true)
                                     }}/>
                    </Group>}
                <Tooltip label="Add step">
                    <ActionIcon {...CARD_ACTION} aria-label="Add step" onClick={onAddStep}>
                        <IconPlus size={ICON.lg}/>
                    </ActionIcon>
                </Tooltip>
                {canRecord &&
                    <Tooltip label="Record steps">
                        <ActionIcon {...CARD_ACTION} color="record" aria-label="Record steps" onClick={onRecord}>
                            <IconPlayerRecordFilled size={ICON.lg}/>
                        </ActionIcon>
                    </Tooltip>}
                {recordLocked &&
                    <LockedButton label="This profile has no key: enter one to record (recordings save fill values)"
                                  size={CARD_ACTION.size} iconSize={ICON.lg}/>}
                {locked && deleteLocked}
            </Group>}
        </Group>
    )
}
