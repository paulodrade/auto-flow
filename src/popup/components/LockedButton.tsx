// What takes the place of a control that is off only because this profile is locked (Delete, Clear
// all, Record): the orange lock, like the header's, with why in its tooltip; a click opens "Enter the
// encryption key". A span with the button role rather than a <button>: a locked flow card's
// <fieldset disabled> would turn a real button off too.
import type {KeyboardEvent, MouseEvent, ReactNode} from "react"
import {ActionIcon, Button, Tooltip} from "@mantine/core"
import type {MantineSize} from "@mantine/core"
import {IconLock} from "@tabler/icons-react"
import {askKey} from "./VaultDialog.tsx"
import {ICON, MULTILINE_TOOLTIP} from "../theme.ts"

interface LockedButtonProps {
    /** The tooltip and the accessible name. */
    label: string
    /** The ActionIcon size of the control it replaces. */
    size?: MantineSize | number
    iconSize?: number
    /** A text button's text (Clear all); without it, an icon button. */
    children?: ReactNode
}

export default function LockedButton({label, size, iconSize = ICON.md, children}: LockedButtonProps) {
    // The row or card header around it opens on a click: this one only asks for the key.
    const open = (e: MouseEvent | KeyboardEvent) => {
        e.stopPropagation()
        askKey()
    }
    const common = {
        component: "span", role: "button", tabIndex: 0, color: "orange", "aria-label": label, onClick: open,
        onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(e) } },
    } as const
    return (
        <Tooltip {...MULTILINE_TOOLTIP} label={label}>
            {children
                ? <Button {...common} variant="subtle" leftSection={<IconLock size={iconSize}/>}>{children}</Button>
                : <ActionIcon {...common} variant="light" size={size}><IconLock size={iconSize}/></ActionIcon>}
        </Tooltip>
    )
}
