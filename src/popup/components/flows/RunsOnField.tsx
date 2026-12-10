// A flow card's "Runs on" field: the flow's address, maybe with "*". Runs in the popup and the URL modal.
import {useState} from "react"
import {TextInput} from "@mantine/core"
import {parseAddress} from "../../lib/address.ts"

interface RunsOnFieldProps {
    address: PageKey
    /** The page under the popup, which the address must match, or null (records page). */
    tabUrl: string | null
    /** A new, valid address, on Enter or blur. */
    onChange: (address: PageKey) => void
}

export default function RunsOnField({address, tabUrl, onChange}: RunsOnFieldProps) {
    const [text, setText] = useState(address)
    const [error, setError] = useState<string | null>(null)
    const edited = text !== address
    function commit() {
        // Untouched: not checked, so an older address the checks would refuse stays as it is.
        const result = text.trim() === address ? {key: address} : parseAddress(text, tabUrl)
        setError(result.error ?? null)
        if (result.key === undefined) return
        setText(result.key)
        if (result.key !== address) onChange(result.key)
    }
    return (
        <TextInput size="xs" label="Runs on" value={text} error={error} spellCheck={false} autoComplete="off"
                   description="* matches anything, e.g. https://*.example.com/*"
                   inputWrapperOrder={["label", "input", "error", "description"]}
                   // Escape restores the address; the modal and the popup must not take it as "close".
                   data-mantine-stop-propagation={edited || undefined}
                   onChange={e => {
                       setText(e.currentTarget.value)
                       setError(null)
                   }}
                   onKeyDown={e => {
                       if (e.key === "Enter") commit()
                       if (e.key === "Escape" && edited) {
                           e.preventDefault()
                           setText(address)
                           setError(null)
                       }
                   }}
                   onBlur={commit}/>
    )
}
