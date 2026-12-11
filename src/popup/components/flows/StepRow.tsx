// One step of a flow card. Runs in the popup and the URL modal.
import type {HTMLAttributes} from "react"
import {ActionIcon, Group, NativeSelect, NumberInput, TextInput} from "@mantine/core"
import {IconFocus2, IconGripVertical, IconTrash} from "@tabler/icons-react"
import type {StepRow as Row} from "../../lib/steps.ts"
import {isSealed} from "../../lib/vault.ts"
import {highlightOnTab} from "../../lib/tab.ts"
import {CARD_ACTION, ICON, SPACE} from "../../theme.ts"

interface StepRowProps {
    row: Row
    /** The props that make it a drag item (useDragReorder), and its grip's, when it can move. */
    dragProps: HTMLAttributes<HTMLElement> & Record<`data-${string}`, unknown>
    gripProps: HTMLAttributes<HTMLElement> | null
    /** Target is offered: it needs the page under the popup. */
    canPick: boolean
    /** Fill can be picked: off while this profile has no key, since its value couldn't be saved. */
    canFill: boolean
    /** A field changed; now: saved at once (no typing delay). */
    onChange: (patch: Partial<Row>, now?: boolean) => void
    /** The selector field lost focus. */
    onSelectorBlur: () => void
    /** Another field lost focus. */
    onBlur: () => void
    onPick: () => void
    onRemove: () => void
}

/** [grip] Action | CSS selector (with Target) | Value (fill only) | Delay | Remove. */
export default function StepRow({row, dragProps, gripProps, canPick, canFill, onChange, onSelectorBlur, onBlur, onPick, onRemove}: StepRowProps) {
    const fill = row.action === "fill"
    // A value this profile can't decrypt (its card is locked): never shown as the ciphertext.
    const sealed = isSealed(row.value)
    return (
        <Group {...dragProps} data-step-row gap={SPACE.cardP} align="flex-start" wrap="nowrap">
            {/* Rows align at the top, so a field's error text grows it downwards;
                the handle and the delete button sit in a bottom-aligned group with the field next to them
                (Action and Delay never show an error), so they stay level with its input. */}
            <Group gap={SPACE.cardP} align="flex-end" wrap="nowrap">
                {gripProps &&
                    <div className="drag" title="Drag to reorder" {...gripProps} aria-label="Move step (Alt+Arrow Up or Down)">
                        <IconGripVertical size={ICON.lg}/>
                    </div>}
            {/* A native option can't hold the lock icon or open the key dialog: its text and the select's tooltip say why. */}
            <NativeSelect label="Action" w={90} value={row.action}
                          title={!canFill && !fill ? "This profile has no key: enter one to fill values" : undefined}
                          data={[{value: "click", label: "Click"}, {value: "fill", label: !canFill && !fill ? "Fill (locked)" : "Fill", disabled: !canFill && !fill}]}
                          onChange={e => onChange({action: e.currentTarget.value as StepAction}, true)}/>
            </Group>
            <TextInput data-field="selector" label="CSS selector" flex={1} miw={0}
                       placeholder="e.g. #submit-button" spellCheck={false}
                       value={row.selector} error={row.invalid.selector || false}
                       onChange={e => onChange({selector: e.currentTarget.value})}
                       onBlur={onSelectorBlur}
                       leftSectionPointerEvents="all"
                       leftSection={canPick &&
                           // md (28): fits inside the input.
                           <ActionIcon color="gray" size="md"
                                       title="Pick the element by clicking it on the page" aria-label="Pick element"
                                       onMouseEnter={() => highlightOnTab(row.selector)} onMouseLeave={() => highlightOnTab(null)}
                                       onClick={onPick}>
                               <IconFocus2 size={ICON.lg}/>
                           </ActionIcon>}/>
            {fill &&
                <TextInput data-field="value" label="Value" flex={1} miw={0}
                            placeholder={sealed ? "Locked" : "Text to type in"} spellCheck={false} autoComplete="off"
                            value={sealed ? "" : row.value} error={row.invalid.value || false}
                            onChange={e => onChange({value: e.currentTarget.value})}
                            onBlur={onBlur}/>}
            <Group gap={SPACE.cardP} align="flex-end" wrap="nowrap">
            <NumberInput label="Delay (ms)" w={110} min={0} step={100} placeholder="0"
                         value={row.delay} hideControls
                         title="Milliseconds to wait after the previous action (the first one counts from page load)"
                         onChange={value => onChange({delay: value})}
                         onBlur={onBlur}/>
            <ActionIcon {...CARD_ACTION} color="danger" title="Remove step" aria-label="Remove step"
                        tabIndex={-1} onClick={onRemove}>
                <IconTrash size={ICON.lg}/>
            </ActionIcon>
            </Group>
        </Group>
    )
}
