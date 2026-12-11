// "Enter the encryption key": for a profile with flows encrypted with another profile's key. Entering
// it adopts that key (adoptKey). Opens on its own once per profile, then from the header's lock icon
// and the locks that stand for controls off because of it (askKey). Mounted once per page.
// KeyForm is also Settings' "share flows" key prompt.
import {useEffect, useRef, useState} from "react"
import type {ReactNode} from "react"
import {Button, Group, Modal, Stack, PasswordInput, Text} from "@mantine/core"
import {IconLockOpen} from "@tabler/icons-react"
import {adoptKey, dismissKeyPrompt, useVault} from "../lib/vault.ts"
import {ICON} from "../theme.ts"

let openDialog: (() => void) | null = null
/** Opens the key dialog. */
export const askKey = () => openDialog?.()

export default function VaultDialog() {
    const vault = useVault()
    const [asked, setAsked] = useState(false)
    const locked = !!vault && (vault.lockedFlows > 0 || vault.needsKey)
    const shown = locked && asked
    // At most once per page too: a read of the state racing the dismissal can't reopen it.
    const autoOpened = useRef(false)
    useEffect(() => {
        openDialog = () => setAsked(true)
        return () => { openDialog = null }
    }, [])
    // The first time this profile has locked flows, the dialog opens on its own; never again after
    // that (the header's lock icon stays). Nothing locked anymore: closed, ready for the next time.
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
            {/* adopted: the dialog closes as the state changes (nothing locked anymore) */}
            {shown && <KeyForm onSubmit={adoptKey} onCancel={close}>
                <Text size="sm">Some flows are locked: they were encrypted on another profile.</Text>
                <Text size="sm">Enter that profile's key or passphrase (Settings, on that profile) to unlock them. This profile then uses that key too.</Text>
            </KeyForm>}
        </Modal>
    )
}

interface KeyFormProps {
    /** What the dialog says above the field. */
    children: ReactNode
    /** Takes the key as typed; a rejection shows its message under the field. */
    onSubmit: (input: string) => Promise<void>
    onCancel: () => void
    cancelLabel?: string
}

/** The key field with Cancel and Unlock. Inside the modal, so every opening starts empty. */
export function KeyForm({children, onSubmit, onCancel, cancelLabel = "Not now"}: KeyFormProps) {
    const [input, setInput] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await onSubmit(input)
            setInput("") // still open: flows locked by yet another key
        } catch (err) {
            setError((err as Error).message)
        }
        setBusy(false)
    }
    return (
        <form onSubmit={e => { e.preventDefault(); if (input.trim()) run() }}>
            <Stack gap="md">
                <Stack gap={4}>{children}</Stack>
                <PasswordInput label="Key or passphrase" placeholder="XXXX-XXXX or the passphrase" value={input} error={error} data-autofocus
                           autoComplete="off" spellCheck={false} styles={{input: {fontFamily: "monospace"}}}
                           onChange={e => { setInput(e.currentTarget.value); setError(null) }}/>
                <Group justify="flex-end">
                    <Button variant="default" onClick={onCancel}>{cancelLabel}</Button>
                    <Button type="submit" leftSection={<IconLockOpen size={ICON.md}/>} loading={busy} disabled={!input.trim()}>Unlock</Button>
                </Group>
            </Stack>
        </form>
    )
}
