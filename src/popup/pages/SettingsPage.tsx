// The records page's Settings page: the defaults, the encryption key and sharing flows between profiles.
import {useEffect, useState} from "react"
import {Anchor, Button, Code, CopyButton, Group, Modal, NativeSelect, NumberInput, PasswordInput, Stack, Switch, Text} from "@mantine/core"
import {IconCheck, IconCopy, IconDeviceFloppy, IconEye, IconEyeOff, IconKey, IconLock, IconLockOpen, IconPencil, IconRefresh} from "@tabler/icons-react"
import {DEFAULT_SETTINGS, settings, saveSettings} from "../lib/settings.ts"
import {useOpenIn} from "../hooks/useChromeStorage.ts"
import {HOST_REPO_URL, useHostStatus} from "../hooks/useHostStatus.ts"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import Toast from "../components/Toast.tsx"
import {useTimedMessage} from "../hooks/useTimedMessage.ts"
import HostStatusLine from "../components/HostStatusLine.tsx"
import {askKey, KeyForm} from "../components/VaultDialog.tsx"
import {useConfirm} from "../components/ConfirmDialog.tsx"
import {adoptSharedKey, createKeyNow, formatKey, lockProfile, newKey, setPassphrase, useVault} from "../lib/vault.ts"
import {store} from "../lib/records.ts"
import {plural} from "../lib/text.ts"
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
    const [saved, setSaved] = useTimedMessage<boolean>(2000)
    const [granted, setGranted] = useState<boolean | null>(null)
    const [status, check] = useHostStatus()
    const vault = useVault()
    const [openIn, setOpenIn] = useOpenIn()
    const [showKey, setShowKey] = useState(false)
    const [keyError, setKeyError] = useState<string | null>(null)
    const [ask, confirmDialog] = useConfirm()
    const [askPassphrase, setAskPassphrase] = useState(false)
    const askNewKey = () => ask({
        title: "Generate a new key?",
        text: "Every value this profile can read is encrypted again with the new key. Your other profiles will need the new key to use those flows.",
        label: "Generate", Icon: IconKey,
        run: () => { setKeyError(null); newKey().catch(err => setKeyError("Couldn't generate a new key: " + (err as Error).message)) },
    })

    useEffect(() => { chrome.permissions.contains({permissions: ["nativeMessaging"]}).then(setGranted) }, [])
    // Why this profile's flows couldn't join the shared ones (store.js), read again after each check;
    // a read first, which does the merge once sharing was just turned on. needsKey: the shared file
    // uses another key, asked for in a modal; until it is entered the switch shows off.
    const [shareError, setShareError] = useState<string | null>(null)
    const [shareNeedsKey, setShareNeedsKey] = useState(false)
    const readShareState = async () => {
        if (granted) await store.get().catch(() => {})
        const local = await chrome.storage.local.get<LocalStorage>(["sharingError", "sharingNeedsKey"])
        setShareNeedsKey(!!granted && !!local.sharingNeedsKey)
        setShareError(granted && !local.sharingNeedsKey ? local.sharingError ?? null : null)
    }
    useEffect(() => { readShareState() }, [granted, status, vault?.code])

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
            .then(ok => chrome.storage.local.remove(["migratedToShared", "sharingError", "sharingNeedsKey"]).then(() => done(ok)), () => done(false))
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
                    {saved && <Toast kind="saved">Saved</Toast>}
                </Group>
            </Section>
            <Section title="Window">
                <NativeSelect label="Open Auto Flow in" w={360} disabled={openIn === null} value={openIn ?? "panel"}
                              description="What a click on the toolbar icon opens. The side panel stays open next to the page; the popup shows over it."
                              data={[{value: "panel", label: "Side panel"}, {value: "popup", label: "Popup"}]}
                              onChange={e => setOpenIn(e.currentTarget.value as "panel" | "popup")}/>
            </Section>
            <Section title="Encryption key">
                {vault?.code && <>
                    <Group gap="sm">
                        <Code fz="md" aria-label={vault.passphrase ? "Passphrase" : "Encryption key"}>
                            {showKey ? shown(vault.code, vault.passphrase) : vault.passphrase ? "••••••••" : "••••-••••"}
                        </Code>
                        <Button size="xs" variant="default" leftSection={showKey ? <IconEyeOff size={ICON.sm}/> : <IconEye size={ICON.sm}/>}
                                onClick={() => setShowKey(v => !v)}>{showKey ? "Hide" : "Show"}</Button>
                        <CopyButton value={shown(vault.code, vault.passphrase)}>
                            {({copied, copy}) =>
                                <Button size="xs" variant="default" leftSection={copied ? <IconCheck size={ICON.sm}/> : <IconCopy size={ICON.sm}/>}
                                        onClick={copy}>{copied ? "Copied" : "Copy"}</Button>}
                        </CopyButton>
                    </Group>
                    <Text size="sm" c="dimmed">
                        This profile's {vault.passphrase ? "passphrase" : "key"}. Keep it somewhere safe: another profile needs it to use
                        the flows encrypted here.
                    </Text>
                </>}
                {vault && !vault.code &&
                    <Text size="sm">
                        {vault.needsKey
                            ? "This profile has no key of its own: flows encrypted on other profiles are locked. Enter one of their keys to use it here too, or create a key for this profile."
                            : "This profile has no key yet. One is created the first time a flow saves a value."}
                    </Text>}
                {vault && vault.lockedFlows > 0 &&
                    <Text size="sm">
                        {vault.lockedFlows} {plural(vault.lockedFlows, "flow is", "flows are")} locked: encrypted on another profile.
                        Entering that profile's key makes it this profile's key and unlocks them.
                    </Text>}
                {vault &&
                    <Group gap="sm">
                        {(vault.lockedFlows > 0 || vault.needsKey) &&
                            <Button leftSection={<IconLockOpen size={ICON.md}/>} onClick={askKey}>Enter another profile's key</Button>}
                        {!vault.code &&
                            <Button variant="default" leftSection={<IconKey size={ICON.md}/>} onClick={() => {
                                setKeyError(null)
                                createKeyNow().catch(err => setKeyError("Couldn't create the key: " + (err as Error).message))
                            }}>Create a key for this profile</Button>}
                        {vault.code && <>
                            <Button variant="default" leftSection={<IconKey size={ICON.md}/>} onClick={askNewKey}>Generate a new key</Button>
                            <Button variant="default" leftSection={<IconPencil size={ICON.md}/>} onClick={() => setAskPassphrase(true)}>
                                Set my own passphrase
                            </Button>
                            <Button variant="default" leftSection={<IconLock size={ICON.md}/>} onClick={() => lockProfile()}
                                    title="Forget the keys in this profile: its values can't be read until a key is entered again">
                                Lock this profile
                            </Button>
                        </>}
                    </Group>}
                {keyError && <Text c="red" size="sm">{keyError}</Text>}
                {confirmDialog}
                <Modal opened={askPassphrase} onClose={() => setAskPassphrase(false)} centered title="Set my own passphrase">
                    {askPassphrase && <PassphraseForm onClose={() => setAskPassphrase(false)}/>}
                </Modal>
            </Section>
            <Section title="Share flows between profiles">
                <Text size="sm">
                    With the local app installed, every Chrome profile on this computer reads and saves the same flows.
                    Without it, flows stay in this profile (Chrome sync).
                </Text>
                <Switch label="Share flows between profiles" checked={!!granted && !shareNeedsKey} disabled={granted === null}
                        onChange={e => toggleShare(e.currentTarget.checked)}/>
                {/* Sharing waits for the shared file's key: entered, this profile adopts it and its flows
                    join the shared ones; cancelled, sharing is turned off again. */}
                <Modal opened={shareNeedsKey} onClose={() => toggleShare(false)} centered title="Enter the shared flows' key">
                    {shareNeedsKey &&
                        <KeyForm cancelLabel="Don't share" onCancel={() => toggleShare(false)}
                                 onSubmit={async input => { await adoptSharedKey(input); await readShareState() }}>
                            <Text size="sm">The shared flows use another key. Enter it to share this profile's flows.</Text>
                            <Text size="sm" c="dimmed">It is in Settings on a profile that already shares. This profile then uses that key too.</Text>
                        </KeyForm>}
                </Modal>
                <Group gap="sm">
                    <HostStatusLine status={status}/>
                    <Button size="xs" variant="default" leftSection={<IconRefresh size={ICON.sm}/>} loading={status === null}
                            onClick={check}>Test again</Button>
                </Group>
                {shareError && <Text c="red" size="sm">{shareError}</Text>}
                <Text size="sm">
                    The local app is installed separately. See the installation details on <Anchor href={HOST_REPO_URL} target="_blank">GitHub</Anchor>.
                </Text>
                <Text size="xs" c="dimmed">Fill values are stored encrypted in this profile's storage and in the local app's file.</Text>
            </Section>
        </Stack>
    )
}

/** The key as Settings shows and copies it: a generated key as XXXX-XXXX, a passphrase as it is. */
const shown = (code: string, passphrase: boolean) => passphrase ? code : formatKey(code)

const PASSPHRASE_MIN = 8

/** "Set my own passphrase": typed twice, used exactly as typed. Inside the modal, so every opening starts empty. */
function PassphraseForm({onClose}: {onClose: () => void}) {
    const [passphrase, setValue] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const short = passphrase.length < PASSPHRASE_MIN
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await setPassphrase(passphrase)
            onClose()
        } catch (err) {
            setError("Couldn't set the passphrase: " + (err as Error).message)
            setBusy(false)
        }
    }
    return (
        <form onSubmit={e => { e.preventDefault(); if (!short && passphrase === again) run() }}>
            <Stack gap="md">
                <Text size="sm">
                    It replaces this profile's key: every value this profile can read is encrypted again with the passphrase.
                    Your other profiles will need the new passphrase to use those flows.
                </Text>
                <PasswordInput label="Passphrase" description={`At least ${PASSPHRASE_MIN} characters. Upper and lower case count.`}
                               value={passphrase} data-autofocus autoComplete="new-password"
                               error={passphrase && short ? `At least ${PASSPHRASE_MIN} characters` : null}
                               onChange={e => { setValue(e.currentTarget.value); setError(null) }}/>
                <PasswordInput label="Confirm passphrase" value={again} autoComplete="new-password"
                               error={again && again !== passphrase ? "The passphrases don't match" : null}
                               onChange={e => { setAgain(e.currentTarget.value); setError(null) }}/>
                {error && <Text c="red" size="sm">{error}</Text>}
                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>Cancel</Button>
                    <Button type="submit" color="danger" leftSection={<IconKey size={ICON.md}/>} loading={busy}
                            disabled={short || passphrase !== again}>Set passphrase</Button>
                </Group>
            </Stack>
        </form>
    )
}
