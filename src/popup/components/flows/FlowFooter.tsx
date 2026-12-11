// A flow card's footer. Runs in the side panel and the URL modal.
import {Box, Button, Group, Loader} from "@mantine/core"
import {IconDeviceFloppy, IconEraser, IconPlayerPlayFilled, IconTrash} from "@tabler/icons-react"
import StatusLine from "../StatusLine.tsx"
import type {Feedback} from "../../hooks/useFlowEditor.ts"
import {useNarrow} from "../../hooks/useNarrow.ts"
import {ICON} from "../../theme.ts"

interface FlowFooterProps {
    /** The card's last message, shown until it fades. */
    feedback: Feedback | null
    steps: number
    /** Save instead of Play: auto save is off and there are changes. */
    showSave: boolean
    canPlay: boolean
    playing: boolean
    onDelete: () => void
    onClearAll: () => void
    onSave: () => void
    onPlay: () => void
}

/** Delete flow | the message | Clear all, then Save or Play. */
export default function FlowFooter({feedback, steps, showSave, canPlay, playing, onDelete, onClearAll, onSave, onPlay}: FlowFooterProps) {
    const narrow = useNarrow()
    const size = narrow ? "xs" : "sm"
    return (
        <Group className="flow-footer" gap={narrow ? 8 : "md"} wrap={narrow ? "wrap" : "nowrap"}>
            <Button size={size} variant="subtle" color="danger" leftSection={<IconTrash size={ICON.md}/>}
                    onClick={onDelete}>Delete flow</Button>
            {/* Narrow: a message takes a line of its own, above the buttons. */}
            <Box flex={narrow && feedback ? "1 1 100%" : 1} miw={0} style={{order: narrow && feedback ? -1 : undefined}}>
                {feedback && <StatusLine key={feedback.at} kind={feedback.kind}>{feedback.text}</StatusLine>}
            </Box>
            {/* Clear all and Play only show when the flow has steps. */}
            {steps > 0 &&
            <Button size={size} variant="subtle" color="danger" onClick={onClearAll} leftSection={<IconEraser size={ICON.md}/>}>
                Clear all
            </Button>}
            {/* Save needs a step to save; a new, empty flow is saved by Add step + Save. */}
            {showSave
                ? <Button size={size} leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!steps} onClick={onSave}
                          title={steps ? undefined : "Add a step to save this flow"}>
                    Save
                </Button>
                : canPlay && <Button size={size} onClick={onPlay}
                                     leftSection={playing ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}>
                    {playing ? "Playing…" : "Play"}
                </Button>}
        </Group>
    )
}
