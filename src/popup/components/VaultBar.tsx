// Under the header, in the popup and on the records page: the unlock field while this profile is
// locked, or a reminder to set a phrase while plain values are still stored.
import {useState} from "react"
import {Alert, Button, Group, PasswordInput, Text} from "@mantine/core"
import {IconLock, IconLockOpen} from "@tabler/icons-react"
import {unlock, useVault} from "../lib/vault.ts"
import {askPhrase} from "./VaultDialog.tsx"
import {ICON, SPACE} from "../theme.ts"

export default function VaultBar() {
    const vault = useVault()
    const [phrase, setPhrase] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    if (!vault) return null
    if (vault.status === "none" && (vault.plain || vault.declined)) return (
        <Alert className="vault-notice" color="gray" radius={0} p="xs" px={SPACE.pagePx}>
            <Group justify="space-between" wrap="nowrap" gap="md">
                <Text size="sm">Fill values aren't encrypted yet. Set an unlock phrase to encrypt them.</Text>
                <Button size="xs" leftSection={<IconLock size={ICON.sm}/>} onClick={() => askPhrase("set")}>Set unlock phrase</Button>
            </Group>
        </Alert>
    )
    if (vault.status !== "locked") return null
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await unlock(phrase)
            setPhrase("")
        } catch (err) {
            setError((err as Error).message)
        } finally {
            setBusy(false)
        }
    }
    return (
        <Alert className="vault-notice" color="orange" radius={0} p="xs" px={SPACE.pagePx}>
            <form onSubmit={e => { e.preventDefault(); if (phrase) run() }}>
                <Group justify="space-between" wrap="nowrap" gap="md" align="flex-start">
                    <Group gap={8} wrap="nowrap" mih={30}>
                        <IconLock size={ICON.lg}/>
                        <Text size="sm">Locked in this profile: flows that fill values can't be edited or run until you enter the unlock phrase.</Text>
                    </Group>
                    <Group gap={8} wrap="nowrap" align="flex-start">
                        <PasswordInput size="xs" w={200} placeholder="Unlock phrase" aria-label="Unlock phrase" value={phrase}
                                       error={error} onChange={e => { setPhrase(e.currentTarget.value); setError(null) }}/>
                        <Button size="xs" type="submit" loading={busy} disabled={!phrase} leftSection={<IconLockOpen size={ICON.sm}/>}>
                            Unlock
                        </Button>
                    </Group>
                </Group>
            </form>
        </Alert>
    )
}
