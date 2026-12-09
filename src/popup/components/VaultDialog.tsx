// The unlock phrase dialog: sets the first phrase (opened by ensureVault before values are saved,
// or from Settings) or a new one (Settings' Change unlock phrase). Mounted once per page. While this
// profile has no phrase yet it stays open and can't be dismissed: a phrase is required.
import {useEffect, useRef, useState} from "react"
import {Button, Group, Modal, PasswordInput, Stack, Text} from "@mantine/core"
import {IconLock} from "@tabler/icons-react"
import {changePhrase, registerSetup, setUpVault, useVault} from "../lib/vault.ts"
import {ICON} from "../theme.ts"

type Mode = "set" | "change"
let openDialog: ((mode: Mode) => Promise<boolean>) | null = null
/** Opens the dialog; resolves true once the phrase was saved, false when it was closed. */
export const askPhrase = (mode: Mode = "set") => openDialog ? openDialog(mode) : Promise.resolve(false)

export default function VaultDialog() {
    const [mode, setMode] = useState<Mode | null>(null)
    const vault = useVault()
    const required = vault?.status === "none"
    const shown = mode ?? (required ? "set" : null)
    const settle = useRef<((done: boolean) => void) | null>(null)
    useEffect(() => {
        openDialog = next => new Promise(resolve => {
            settle.current?.(false)
            settle.current = resolve
            setMode(next)
        })
        registerSetup(() => askPhrase("set"))
        return () => {
            openDialog = null
            registerSetup(null)
        }
    }, [])
    // The popup is only as tall as its content, and a fixed modal adds none: without room it gets cut
    // off. "tall" (options.css) gives the popup the modal's height, its content stretched to fill it.
    useEffect(() => { document.body.classList.toggle("tall", !!shown) }, [shown])
    const close = (done: boolean) => {
        settle.current?.(done)
        settle.current = null
        setMode(null)
    }
    return (
        <Modal opened={!!shown} onClose={() => close(false)} centered zIndex={300} overlayProps={{backgroundOpacity: 0.3}}
               withCloseButton={!required} closeOnClickOutside={!required} closeOnEscape={!required}
               title={shown === "change" ? "Change unlock phrase" : "Set an unlock phrase"}>
            {shown && <PhraseForm mode={shown} required={required} onDone={close}/>}
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function PhraseForm({mode, required, onDone}: {mode: Mode, required: boolean, onDone: (done: boolean) => void}) {
    const [phrase, setPhrase] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await (mode === "change" ? changePhrase(phrase) : setUpVault(phrase))
            onDone(true)
        } catch (err) {
            setError(`Couldn't save the phrase: ${(err as Error).message}. Nothing was changed.`)
            setBusy(false)
        }
    }
    return (
        <Stack gap="md">
            {required && <Text size="sm" fw={700}>
                Required before using Auto Flow. Flows can fill any field, passwords included, so every value
                they fill is stored encrypted with this phrase.
            </Text>}
            <Text size="sm">
                {mode === "change"
                    ? "Every value is encrypted again with the new phrase. Your other Chrome profiles and computers ask for it once."
                    : "Fill values are encrypted with this phrase. It is needed once on each Chrome profile or computer that has your flows."}
                {" "}It can't be recovered: without it, the values can't be read.
            </Text>
            <PasswordInput label={mode === "change" ? "New unlock phrase" : "Unlock phrase"} value={phrase} data-autofocus
                           onChange={e => setPhrase(e.currentTarget.value)}/>
            <PasswordInput label="Confirm phrase" value={again} onChange={e => setAgain(e.currentTarget.value)}
                           error={again && again !== phrase ? "The phrases don't match" : null}/>
            {error && <Text c="red" size="sm">{error}</Text>}
            <Group justify="flex-end">
                {!required && <Button variant="default" onClick={() => onDone(false)}>Cancel</Button>}
                <Button leftSection={<IconLock size={ICON.md}/>} loading={busy} disabled={!phrase || phrase !== again} onClick={run}>
                    {mode === "change" ? "Change phrase" : "Set phrase"}
                </Button>
            </Group>
        </Stack>
    )
}
