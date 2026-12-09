// The extension tab's Settings, Help and About pages (RecordsPage in App.jsx switches between them).
import {useCallback, useEffect, useState} from "react"
import {ActionIcon, Anchor, Button, Group, List, NumberInput, Paper, Stack, Switch, Text, Title} from "@mantine/core"
import {IconArrowLeft, IconCircleCheck, IconCircleX, IconDeviceFloppy, IconRefresh} from "@tabler/icons-react"
import {DEFAULT_SETTINGS, HOST_REPO_URL, settings, saveSettings, hostStatus} from "./lib.js"

// A page's title with the way back to All records above it.
function PageTitle({title, onBack}) {
    return (
        <Group gap={8} wrap="nowrap">
            <ActionIcon variant="subtle" size={36} onClick={onBack} aria-label="Back to all records" title="Back to all records">
                <IconArrowLeft size={22}/>
            </ActionIcon>
            <Title order={2} size="h3">{title}</Title>
        </Group>
    )
}

const Section = ({title, children}) => (
    <Paper withBorder radius="md" p={20} bg="white">
        <Stack gap={12}>
            <Title order={3} size="h4">{title}</Title>
            {children}
        </Stack>
    </Paper>
)

// The local app's state (see hostStatus): null while checking. check() asks again.
function useHostStatus() {
    const [status, setStatus] = useState(null)
    const check = useCallback(() => {
        setStatus(null)
        hostStatus().then(setStatus)
    }, [])
    useEffect(() => { check() }, [check])
    return [status, check]
}

// The defaults' fields: [key, label, unit hint, minimum].
const FIELDS = [
    ["defaultDelay", "Default delay for new steps (ms)", "The first recorded step and every step added by hand start with it.", 0],
    ["maxAttempts", "Default max attempts", "Runs in a row in one tab before a site's flows stop, unless the site sets its own.", 1],
    ["stepTimeout", "Step timeout (seconds)", "A step whose element never shows up is skipped after this.", 1],
]

export function SettingsPage({onBack}) {
    const [values, setValues] = useState(() => ({...settings}))
    const [saved, setSaved] = useState(false)
    const [granted, setGranted] = useState(null)
    const [status, check] = useHostStatus()

    useEffect(() => { chrome.permissions.contains({permissions: ["nativeMessaging"]}).then(setGranted) }, [])

    const errors = Object.fromEntries(FIELDS.map(([key, , , min]) => {
        const v = values[key]
        return [key, v === "" || !Number.isInteger(v) ? "Enter a whole number" : v < min ? `At least ${min}` : null]
    }))
    const valid = Object.values(errors).every(e => !e)
    const set = (key, value) => {
        setValues(v => ({...v, [key]: value}))
        setSaved(false)
    }
    const save = async () => {
        await saveSettings(values)
        setSaved(true)
    }

    // permissions.request must run straight from the click (a user gesture), before any await.
    const toggleShare = on => {
        const done = ok => {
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
        <Stack gap={16}>
            <PageTitle title="Settings" onBack={onBack}/>
            <Section title="Defaults">
                {FIELDS.map(([key, label, description, min]) =>
                    <NumberInput key={key} label={label} description={description} w={360} min={min}
                                 allowDecimal={false} allowNegative={false} placeholder={String(DEFAULT_SETTINGS[key])}
                                 value={values[key]} error={errors[key]} onChange={value => set(key, value)}/>)}
                <Group gap={12}>
                    <Button leftSection={<IconDeviceFloppy size={16}/>} disabled={!valid} onClick={save}>Save</Button>
                    {saved && <Text c="green" size="sm" fw={700}>Saved</Text>}
                </Group>
            </Section>
            <Section title="Share flows between profiles">
                <Text size="sm">
                    With the local app installed, every Chrome profile on this computer reads and saves the same flows.
                    Without it, flows stay in this profile (Chrome sync).
                </Text>
                <Switch label="Share flows between profiles" checked={!!granted} disabled={granted === null}
                        onChange={e => toggleShare(e.currentTarget.checked)}/>
                <Group gap={12}>
                    <HostStatusLine status={status}/>
                    <Button size="xs" variant="default" leftSection={<IconRefresh size={14}/>} loading={status === null}
                            onClick={check}>Test again</Button>
                </Group>
                <Text size="sm">
                    The local app is installed separately. See the installation details on <Anchor href={HOST_REPO_URL} target="_blank">GitHub</Anchor>.
                </Text>
                <Text size="xs" c="dimmed">Values are stored unencrypted in this profile's storage / the local app's file.</Text>
            </Section>
        </Stack>
    )
}

function HostStatusLine({status}) {
    if (status === null) return <Text size="sm" c="dimmed">Checking the local app…</Text>
    const [ok, text] = {
        ok: [true, "Local app installed"],
        missing: [false, "Local app not found"],
        denied: [false, "Permission not granted"],
    }[status]
    return (
        <Text size="sm" fw={700} c={ok ? "green" : "dimmed"} style={{display: "flex", alignItems: "center", gap: 6}}>
            {ok ? <IconCircleCheck size={16}/> : <IconCircleX size={16}/>} {text}
        </Text>
    )
}

export function HelpPage({onBack}) {
    return (
        <Stack gap={16}>
            <PageTitle title="Help" onBack={onBack}/>
            <Section title="Flows">
                <Text size="sm">
                    A flow is a list of steps saved for a page: click an element, or fill a field with a value. Each step
                    waits its delay after the previous one (the first counts from page load), then waits for its element and acts.
                    A page can have several flows; they run top to bottom.
                </Text>
            </Section>
            <Section title="Record">
                <Text size="sm">
                    Record replaces the flow's steps with what you do on the page: each click becomes a click step and each
                    edited field a fill step with its final value. Stop with the bar's button or Esc.
                </Text>
            </Section>
            <Section title="Target">
                <Text size="sm">
                    The target icon in a step's CSS selector picks the element by clicking it on the page. The selector must
                    match exactly one element.
                </Text>
            </Section>
            <Section title="URL matching">
                <List size="sm">
                    <List.Item>A flow belongs to one page: its address without the query (<code>?…</code>) or hash (<code>#…</code>).
                        Trailing slashes are ignored.</List.Item>
                    <List.Item>A flow made in the popup is saved for the open page and runs only on that exact page.</List.Item>
                    <List.Item>A saved address with <code>*</code> (e.g. in imported records) is a wildcard: each <code>*</code> matches
                        any text, slashes included, so <code>https://example.com/app/*</code> covers every page under <code>/app/</code>.
                        Those flows also show in the popup of every page they match.</List.Item>
                </List>
            </Section>
            <Section title="Auto-run and Play">
                <Text size="sm">
                    A flow with Auto-run on runs by itself when its page loads, at most the max attempts in a row in one tab
                    (so a login that keeps failing doesn't loop). Play runs the page's Auto-run flows, or one flow, right now
                    and shows a bar with Pause and Stop.
                </Text>
            </Section>
            <Section title="Pause all">
                <Text size="sm">
                    "Pause all auto-runs" in the ⋮ menu stops every flow from running on page load, on every site, in this
                    Chrome profile. Play still works. Resume from the same menu or the yellow notice.
                </Text>
            </Section>
            <Section title="Export and Import">
                <Text size="sm">
                    Export saves every flow to one file encrypted with a passphrase. Without the passphrase the file can't
                    be opened or recovered. Import adds the file's flows to the saved ones; nothing already saved is changed
                    or removed.
                </Text>
            </Section>
        </Stack>
    )
}

export function AboutPage({onBack, onHelp}) {
    const {name, version} = chrome.runtime.getManifest()
    const [status] = useHostStatus()
    return (
        <Stack gap={16}>
            <PageTitle title="About" onBack={onBack}/>
            <Section title={name}>
                <Text size="sm">Version {version}</Text>
                <Text size="sm">
                    Storage: {status === null ? "checking…" : status === "ok"
                        ? "Shared between profiles (local app active)" : "This profile only (Chrome sync)"}
                </Text>
                <Group gap={16}>
                    <Anchor size="sm" href={HOST_REPO_URL} target="_blank">GitHub</Anchor>
                    <Anchor size="sm" component="button" onClick={onHelp}>Help</Anchor>
                </Group>
            </Section>
        </Stack>
    )
}
