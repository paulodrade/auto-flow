// The URL bar's address: the page key of the flows under it, maybe with "*". Editing it moves them all
// (UrlFlows). Runs in the side panel and the URL modal.
import {useEffect, useRef, useState} from "react"
import {TextInput, Tooltip} from "@mantine/core"
import {parseAddress} from "../../lib/address.ts"
import {MULTILINE_TOOLTIP} from "../../theme.ts"

interface AddressFieldProps {
    address: PageKey
    /** The page under the side panel, which the address must match, or null (records page). */
    tabUrl: string | null
    /** One of the address's flows is locked: read-only. */
    locked: boolean
    /** A new, valid address, on Enter or blur. Resolves to whether it was taken. */
    onChange: (address: PageKey) => Promise<boolean>
}

export default function AddressField({address, tabUrl, locked, onChange}: AddressFieldProps) {
    const [text, setText] = useState(address)
    const [error, setError] = useState<string | null>(null)
    const saving = useRef(false) // the blur after Enter must not commit again
    const edited = text !== address
    function restore() {
        setText(address)
        setError(null)
    }
    useEffect(restore, [address])
    async function commit() {
        if (saving.current) return
        // Untouched: not checked, so an older address the checks would refuse stays as it is.
        if (text.trim() === address) return restore()
        const {key, error} = parseAddress(text, tabUrl)
        if (key === undefined) return setError(error)
        setText(key)
        if (key === address) return
        saving.current = true
        if (!await onChange(key)) restore()
        saving.current = false
    }
    return (
        <Tooltip {...MULTILINE_TOOLTIP} events={{hover: true, focus: true, touch: false}} label={locked
            ? "This address can't be changed here: one of its flows is locked (encrypted on another profile)."
            : "The pages these flows run on. * matches anything, e.g. https://*.example.com/*. Changing it moves all the flows of this address."}>
            <TextInput size="xs" flex={1} miw={0} aria-label="Address" value={text} error={error} readOnly={locked}
                       spellCheck={false} autoComplete="off"
                       // Escape restores the address; the modal and the side panel must not take it as "close".
                       data-mantine-stop-propagation={edited || undefined}
                       onChange={e => {
                           setText(e.currentTarget.value)
                           setError(null)
                       }}
                       onKeyDown={e => {
                           if (e.key === "Enter") commit()
                           if (e.key === "Escape" && edited) {
                               e.preventDefault()
                               restore()
                           }
                       }}
                       onBlur={commit}/>
        </Tooltip>
    )
}
