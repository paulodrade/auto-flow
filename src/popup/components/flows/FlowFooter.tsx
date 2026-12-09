// A flow card's footer. Runs in the popup and the URL modal.
import {Box, Button, Group, Loader} from "@mantine/core"
import {IconDeviceFloppy, IconEraser, IconPlayerPlayFilled, IconTrash} from "@tabler/icons-react"
import StatusLine from "../StatusLine.tsx"
import type {Feedback} from "../../hooks/useFlowEditor.ts"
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
    return (
        <Group className="flow-footer" gap="md" wrap="nowrap">
            <Button variant="subtle" color="danger" leftSection={<IconTrash size={ICON.md}/>}
                    onClick={onDelete}>Delete flow</Button>
            <Box flex={1} miw={0}>
                {feedback && <StatusLine key={feedback.at} kind={feedback.kind}>{feedback.text}</StatusLine>}
            </Box>
            {/* Clear all and Play only show when the flow has steps. */}
            {steps > 0 &&
            <Button variant="subtle" color="danger" onClick={onClearAll} leftSection={<IconEraser size={ICON.md}/>}>
                Clear all
            </Button>}
            {/* Save needs a step to save; a new, empty flow is saved by Add step + Save. */}
            {showSave
                ? <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!steps} onClick={onSave}
                          title={steps ? undefined : "Add a step to save this flow"}>
                    Save
                </Button>
                : canPlay && <Button onClick={onPlay}
                                     leftSection={playing ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}>
                    {playing ? "Playing…" : "Play"}
                </Button>}
        </Group>
    )
}
