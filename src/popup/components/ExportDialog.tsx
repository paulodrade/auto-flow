// The records page's Export dialog: every record, encrypted with a passphrase, downloaded as one .json file.
// Values are decrypted with this profile's key first, so the file opens on any profile with only the
// export passphrase (the keys' verifiers stay out of it).
import {useState} from "react"
import {Button, Group, Modal, PasswordInput, Stack, Text} from "@mantine/core"
import {IconDownload} from "@tabler/icons-react"
import {ICON} from "../theme.ts"
import {store} from "../lib/records.ts"
import {encryptExport} from "../lib/crypto.ts"
import {openRecords, readKeyring} from "../lib/vault.ts"

// The records as the file holds them: values decrypted (all of them, or an error), no keys.
async function exportable() {
    const {vault, keys, ...data} = await store.get()
    try {
        return await openRecords(data, (await readKeyring()).keys, true)
    } catch {
        throw new Error("some flows are locked: enter their key first, or delete them, so every value can be exported")
    }
}

export default function ExportDialog({opened, onClose}: {opened: boolean, onClose: () => void}) {
    return (
        <Modal opened={opened} onClose={onClose} title="Export records" centered>
            <ExportForm onClose={onClose}/>
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function ExportForm({onClose}: {onClose: () => void}) {
    const [passphrase, setPassphrase] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saved, setSaved] = useState<string | null>(null) // the downloaded file's name

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            const file = await encryptExport(await exportable(), passphrase)
            const name = `auto-flow-${new Date().toLocaleDateString("en-CA")}.json` // en-CA: YYYY-MM-DD, local date
            const link = document.createElement("a")
            link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], {type: "application/json"}))
            link.download = name
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 60000)
            setSaved(name)
        } catch (err) {
            setError("Couldn't export: " + (err as Error).message)
        } finally {
            setBusy(false)
        }
    }

    if (saved) return (
        <Stack gap="lg">
            <Text size="sm">Saved <strong>{saved}</strong>. Keep the passphrase: the file can't be opened without it.</Text>
            <Group justify="flex-end"><Button onClick={onClose}>Close</Button></Group>
        </Stack>
    )
    return (
        <Stack gap="md">
            <Text size="sm">The whole file is encrypted. Without this passphrase it can't be opened or recovered.</Text>
            <PasswordInput label="Passphrase" value={passphrase} onChange={e => setPassphrase(e.currentTarget.value)} data-autofocus/>
            <PasswordInput label="Confirm passphrase" value={again} onChange={e => setAgain(e.currentTarget.value)}
                           error={again && again !== passphrase ? "The passphrases don't match" : null}/>
            {error && <Text c="red" size="sm">{error}</Text>}
            <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>Cancel</Button>
                <Button leftSection={<IconDownload size={ICON.md}/>} loading={busy} disabled={!passphrase || passphrase !== again}
                        onClick={run}>Export</Button>
            </Group>
        </Stack>
    )
}
