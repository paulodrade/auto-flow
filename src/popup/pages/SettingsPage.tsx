// The records page's Settings page: the defaults, the unlock phrase and sharing flows between profiles.
import {useEffect, useState} from "react"
import {Anchor, Button, Group, NumberInput, Stack, Switch, Text} from "@mantine/core"
import {IconDeviceFloppy, IconKey, IconLock, IconRefresh} from "@tabler/icons-react"
import {DEFAULT_SETTINGS, settings, saveSettings} from "../lib/settings.ts"
import {HOST_REPO_URL, useHostStatus} from "../hooks/useHostStatus.ts"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import HostStatusLine from "../components/HostStatusLine.tsx"
import {askPhrase} from "../components/VaultDialog.tsx"
import {lockProfile, useVault} from "../lib/vault.ts"
import {ICON} from "../theme.ts"

// The defaults' fields: [key, label, description, minimum].
const FIELDS: [keyof Settings, string, string, number][] = [
    ["defaultDelay", "Default delay for new steps (ms)", "The first recorded step and every step added by hand start with it.", 0],
    ["maxAttempts", "Default max attempts", "Runs in a row in one tab before a site's flows stop, unless the site sets its own.", 1],
    ["stepTimeout", "Step timeout (seconds)", "A step whose element never shows up is skipped after this.", 1],
]
// A field while it is edited: "" when empty.
type Values = Record<keyof Settings, number | string>

export default function SettingsPage({onBack}: {onBack: () => void}) {
    const [values, setValues] = useState<Values>(() => ({...settings}))
    const [saved, setSaved] = useState(false)
    const [granted, setGranted] = useState<boolean | null>(null)
    const [status, check] = useHostStatus()
    const vault = useVault()

    useEffect(() => { chrome.permissions.contains({permissions: ["nativeMessaging"]}).then(setGranted) }, [])

    const errors = Object.fromEntries(FIELDS.map(([key, , , min]) => {
        const v = values[key]
        return [key, v === "" || !Number.isInteger(v) ? "Enter a whole number" : (v as number) < min ? `At least ${min}` : null]
    }))
    const valid = Object.values(errors).every(e => !e)
    const set = (key: keyof Settings, value: number | string) => {
        setValues(v => ({...v, [key]: value}))
        setSaved(false)
    }
    const save = async () => {
        await saveSettings(values as Settings) // valid: whole numbers only
        setSaved(true)
    }

    // permissions.request must run straight from the click (a user gesture), before any await.
    const toggleShare = (on: boolean) => {
        const done = (ok: boolean) => {
            // Chrome adds chrome.runtime.sendNativeMessage only to pages opened after the grant, so
            // without a reload this page would keep answering "Local app not found".
            if (on && ok && typeof chrome.runtime.sendNativeMessage !== "function") return location.reload()
            setGranted(on ? ok : !ok)
            check()
        }
        if (on) chrome.permissions.request({permissions: ["nativeMessaging"]}).then(done, () => done(false))
        // Off: the next time it is turned on, this profile's records are merged into the file again
        // (add-only), so flows saved here meanwhile aren't left out.
        else chrome.permissions.remove({permissions: ["nativeMessaging"]})
            .then(ok => chrome.storage.local.remove("migratedToShared").then(() => done(ok)), () => done(false))
    }

    return (
        <Stack gap="md">
            <PageTitle title="Settings" onBack={onBack}/>
            <Section title="Defaults">
                {FIELDS.map(([key, label, description, min]) =>
                    <NumberInput key={key} label={label} description={description} w={360} min={min}
                                 allowDecimal={false} allowNegative={false} placeholder={String(DEFAULT_SETTINGS[key])}
                                 value={values[key]} error={errors[key]} onChange={value => set(key, value)}/>)}
                <Group gap="sm">
                    <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!valid} onClick={save}>Save</Button>
                    {saved && <Text c="green" size="sm" fw={700}>Saved</Text>}
                </Group>
            </Section>
            <Section title="Unlock phrase">
                <Text size="sm">
                    {vault?.status === "none" && "No phrase set yet. Fill values are encrypted once you set one; flows that only click never need it."}
                    {vault?.status === "locked" && "This profile is locked. Enter the phrase in the bar above to edit and run the flows that fill values."}
                    {vault?.status === "unlocked" && "Fill values are encrypted with a key derived from your unlock phrase. The key is kept only in this Chrome profile; your other profiles and computers ask for the phrase once."}
                </Text>
                <Group gap="sm">
                    {vault?.status === "none" &&
                        <Button leftSection={<IconKey size={ICON.md}/>} onClick={() => askPhrase("set")}>Set unlock phrase</Button>}
                    {vault?.status === "unlocked" && <>
                        <Button variant="default" leftSection={<IconKey size={ICON.md}/>} onClick={() => askPhrase("change")}>Change unlock phrase</Button>
                        <Button variant="default" leftSection={<IconLock size={ICON.md}/>} onClick={() => lockProfile()}
                                title="Forget the key in this profile: its values can't be read until the phrase is entered again">
                            Lock this profile
                        </Button>
                    </>}
                </Group>
            </Section>
            <Section title="Share flows between profiles">
                <Text size="sm">
                    With the local app installed, every Chrome profile on this computer reads and saves the same flows.
                    Without it, flows stay in this profile (Chrome sync).
                </Text>
                <Switch label="Share flows between profiles" checked={!!granted} disabled={granted === null}
                        onChange={e => toggleShare(e.currentTarget.checked)}/>
                <Group gap="sm">
                    <HostStatusLine status={status}/>
                    <Button size="xs" variant="default" leftSection={<IconRefresh size={ICON.sm}/>} loading={status === null}
                            onClick={check}>Test again</Button>
                </Group>
                <Text size="sm">
                    The local app is installed separately. See the installation details on <Anchor href={HOST_REPO_URL} target="_blank">GitHub</Anchor>.
                </Text>
                <Text size="xs" c="dimmed">Once an unlock phrase is set, values are stored encrypted in this profile's storage and in the local app's file.</Text>
            </Section>
        </Stack>
    )
}
