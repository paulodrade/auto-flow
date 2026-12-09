// One URL of the records page's All records list, and of the popup's other pages of its site.
import {ActionIcon, Box, Group, Paper, Text} from "@mantine/core"
import {IconChevronRight, IconTrash} from "@tabler/icons-react"
import SiteTitle from "./SiteTitle.tsx"
import LockedButton from "./LockedButton.tsx"
import {ICON, SPACE} from "../theme.ts"
import {plural} from "../lib/text.ts"

interface UrlRowProps {
    url: PageKey
    /** The text shown instead of the whole URL (see SiteTitle). */
    label?: string
    /** How many flows it has. */
    count: number
    /** A click (or Enter) anywhere but its buttons. */
    onOpen: () => void
    /** Without it there is no Delete button (the popup). */
    onDelete?: () => void
    /** It holds a flow this locked profile can't remove (see isLockedFlow). */
    locked?: boolean
}

/** The URL, its flow count and Delete; it opens that URL's flows. */
export default function UrlRow({url, label, count, onOpen, onDelete, locked = false}: UrlRowProps) {
    return (
        <Paper withBorder radius="md" p={SPACE.cardP} bg="white" className="url-row" role="button" tabIndex={0}
               onClick={e => { if (!(e.target as Element).closest("button, a")) onOpen() }}
               onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen() }}>
            <Group justify="space-between" wrap="nowrap" gap="md">
                <Box flex={1} miw={0}><SiteTitle url={url} label={label}/></Box>
                <Group gap={8} wrap="nowrap">
                    <Text size="sm" c="dimmed" className="nowrap">
                        {count} {plural(count, "flow")}
                    </Text>
                    {onDelete && (locked
                        ? <LockedButton label="Locked: enter the encryption key to delete this page's flows"/>
                        : <ActionIcon color="danger" aria-label="Delete URL" title="Delete URL" onClick={onDelete}>
                            <IconTrash size={ICON.md}/>
                        </ActionIcon>)}
                    <IconChevronRight size={ICON.lg} className="chevron"/>
                </Group>
            </Group>
        </Paper>
    )
}
