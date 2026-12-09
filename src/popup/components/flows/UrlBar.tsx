// The URL screen's bar: the page and its page-level actions. Runs in the popup and the URL modal.
import type {ReactNode} from "react"
import {Button, Group, Loader, Stack, Text} from "@mantine/core"
import {IconEraser, IconPlayerPlayFilled, IconPlus} from "@tabler/icons-react"
import SiteTitle from "../SiteTitle.tsx"
import LockedButton from "../LockedButton.tsx"
import {plural} from "../../lib/text.ts"
import {ICON} from "../../theme.ts"

interface UrlBarProps {
    url: PageKey
    /** The page under the popup, or null (records page). */
    tabUrl: string | null
    /** The page's own flows (wildcard flows not counted). */
    count: number
    /** Play All Flows is running. */
    playingAll: boolean
    /** Add flow works once the records were read. */
    canAdd: boolean
    onClearAll: () => void
    /** A flow here can't be removed in this locked profile: Clear all is off. */
    locked?: boolean
    onPlayAll: () => void
    onAdd: () => void
    /** What ends the bar (the modal's close button). */
    extra: ReactNode
}

/** "This page · n flows" over the URL; Clear all, Play All Flows, Add flow. */
export default function UrlBar({url, tabUrl, count, playingAll, canAdd, onClearAll, locked = false, onPlayAll, onAdd, extra}: UrlBarProps) {
    return (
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
                {count > 0 && (locked
                    ? <LockedButton label="Locked: enter the encryption key to delete this page's flows">Clear all</LockedButton>
                    : <Button variant="subtle" color="danger" leftSection={<IconEraser size={ICON.md}/>} onClick={onClearAll}>
                        Clear all
                    </Button>)}
                {tabUrl && count > 1 &&
                    <Button variant="outline" onClick={onPlayAll}
                            leftSection={playingAll ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}
                            title="Run the saved flows of this page that have Auto-run on, in order">
                        {playingAll ? "Playing…" : "Play All Flows"}
                    </Button>}
                <Button leftSection={<IconPlus size={ICON.md}/>} disabled={!canAdd} onClick={onAdd}>
                    Add flow
                </Button>
                {extra}
            </Group>
        </Group>
    )
}
