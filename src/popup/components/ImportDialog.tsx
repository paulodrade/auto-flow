// The records page's Import dialog: decrypts an export and adds the flows the saved records lack
// (importRecords). A flow already saved is kept as it is, so nothing saved is changed or removed.
import {useState} from "react"
import {Button, FileInput, Group, Modal, PasswordInput, Stack, Text} from "@mantine/core"
import {IconUpload} from "@tabler/icons-react"
import {ICON} from "../theme.ts"
import {importRecords, isRecords, listFlows, updateRecords} from "../lib/records.ts"
import {decryptExport, MAX_IMPORT_BYTES} from "../lib/crypto.ts"
import {ensureVault, hasPlainValues, refreshVault} from "../lib/vault.ts"
import {plural} from "../lib/text.ts"

interface ImportDialogProps {
    opened: boolean
    onClose: () => void
    /** After a successful import, with the result line: the flows actually added, and the ones
     * skipped because they already existed. */
    onImported: (text: string) => void
}

export default function ImportDialog({opened, onClose, onImported}: ImportDialogProps) {
    return (
        <Modal opened={opened} onClose={onClose} title="Import records" centered>
            <ImportForm onClose={onClose} onImported={onImported}/>
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function ImportForm({onClose, onImported}: Omit<ImportDialogProps, "opened">) {
    const [file, setFile] = useState<File | null>(null)
    const [passphrase, setPassphrase] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            if (file!.size > MAX_IMPORT_BYTES) throw new Error("The file is too large")
            let envelope
            try { envelope = JSON.parse(await file!.text()) } catch { throw new Error("Not an Auto Flow export") }
            const imported = await decryptExport(envelope, passphrase)
            if (!isRecords(imported)) throw new Error("The file holds no Auto Flow records")
            // The file's values are stored encrypted with this profile's key (the write does it, see
            // sealForWrite); with no phrase yet, one is set first.
            if (hasPlainValues(imported)) {
                await refreshVault()
                if (!await ensureVault()) throw new Error("Set an unlock phrase to import values")
            }
            let added = 0
            await updateRecords(fresh => {
                const patch = importRecords(fresh, imported)
                added = listFlows(patch).length - listFlows(fresh).length
                return patch
            })
            const kept = listFlows(imported).length - added
            onImported(`Imported ${added} new ${plural(added, "flow")}`
                + (kept ? `; ${kept} already existed and ${plural(kept, "was", "were")} kept.` : "."))
        } catch (err) {
            setError(`${(err as Error).message}. Nothing was changed.`)
            setBusy(false)
        }
    }

    return (
        <Stack gap="md">
            <FileInput label="Export file" placeholder="Choose a .json file" accept=".json,application/json" clearable
                       value={file} onChange={f => { setFile(f); setError(null) }}/>
            <PasswordInput label="Passphrase" value={passphrase} onChange={e => { setPassphrase(e.currentTarget.value); setError(null) }}/>
            {error && <Text c="red" size="sm">{error}</Text>}
            <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>Cancel</Button>
                <Button leftSection={<IconUpload size={ICON.md}/>} loading={busy} disabled={!file || !passphrase} onClick={run}>Import</Button>
            </Group>
        </Stack>
    )
}
