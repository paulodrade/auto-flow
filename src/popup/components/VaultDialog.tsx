// "Enter the encryption key": for a profile that got flows encrypted with a key it doesn't have (a
// vault from another profile). Opens on its own once per profile, then from the header's lock icon
// (askKey). Mounted once per page.
import {useEffect, useRef, useState} from "react"
import {Button, Group, Modal, Stack, Text, TextInput} from "@mantine/core"
import {IconLockOpen} from "@tabler/icons-react"
import {dismissKeyPrompt, unlock, useVault} from "../lib/vault.ts"
import {ICON} from "../theme.ts"

let openDialog: (() => void) | null = null
/** Opens the key dialog. */
export const askKey = () => openDialog?.()

export default function VaultDialog() {
    const vault = useVault()
    const [asked, setAsked] = useState(false)
    const locked = vault?.status === "locked"
    const shown = locked && asked
    // At most once per page too: a read of the state racing the dismissal can't reopen it.
    const autoOpened = useRef(false)
    useEffect(() => {
        openDialog = () => setAsked(true)
        return () => { openDialog = null }
    }, [])
    // The first time this profile reads as locked, the dialog opens on its own; never again after
    // that (the header's lock icon stays). Unlocked: closed, ready for the next lock.
    useEffect(() => {
        if (!locked) return setAsked(false)
        if (!vault.prompted && !autoOpened.current) {
            autoOpened.current = true
            setAsked(true)
            dismissKeyPrompt()
        }
    }, [locked, vault?.prompted])
    // The popup is only as tall as its content, and a fixed modal adds none: without room it gets cut
    // off. "tall" (options.css) gives the popup the modal's height, its content stretched to fill it.
    useEffect(() => { document.body.classList.toggle("tall", shown) }, [shown])
    const close = () => setAsked(false)
    return (
        <Modal opened={shown} onClose={close} centered zIndex={300} overlayProps={{backgroundOpacity: 0.3}}
               title="Enter the encryption key">
            {shown && <KeyForm onCancel={close}/>}
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function KeyForm({onCancel}: {onCancel: () => void}) {
    const [input, setInput] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await unlock(input) // unlocked: the dialog closes as the state changes
        } catch (err) {
            setError((err as Error).message)
            setBusy(false)
        }
    }
    return (
        <form onSubmit={e => { e.preventDefault(); if (input.trim()) run() }}>
            <Stack gap="md">
                <Stack gap={4}>
                    <Text size="sm">Your flows' fill values are encrypted.</Text>
                    <Text size="sm">Enter the key shown in Settings on a profile that already has it.</Text>
                </Stack>
                <TextInput label="Encryption key" placeholder="XXXX-XXXX" value={input} error={error} data-autofocus
                           autoComplete="off" spellCheck={false} styles={{input: {fontFamily: "monospace", textTransform: "uppercase"}}}
                           onChange={e => { setInput(e.currentTarget.value); setError(null) }}/>
                <Group justify="flex-end">
                    <Button variant="default" onClick={onCancel}>Not now</Button>
                    <Button type="submit" leftSection={<IconLockOpen size={ICON.md}/>} loading={busy} disabled={!input.trim()}>Unlock</Button>
                </Group>
            </Stack>
        </form>
    )
}
