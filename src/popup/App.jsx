import {useCallback, useEffect, useState} from "react"
import {ActionIcon, Alert, Box, Button, Container, FileInput, Group, Image, Menu, Modal, Paper, PasswordInput, Stack, Switch, Text, Tooltip} from "@mantine/core"
import {
    IconChevronRight, IconCircleX, IconDotsVertical, IconDownload, IconHelp, IconInfoCircle, IconListDetails,
    IconPlayerPauseFilled, IconPlayerPlayFilled, IconSettings, IconTrash, IconUpload, IconX,
} from "@tabler/icons-react"
import UrlFlows from "./UrlFlows.jsx"
import {SiteTitle, ConfirmDialog} from "./FlowPanel.jsx"
import {SettingsPage, HelpPage, AboutPage} from "./Pages.jsx"
import {store, pageKey, listFlows, deleteUrl, importRecords, isRecords, updateRecords, useAutoSave, usePausedAll, usePlaying, stopPlaying, OPEN_FLOW_KEY, FIX_STEP_KEY, RECORDS_ACTION_KEY} from "./lib.js"
import {encryptExport, decryptExport, MAX_IMPORT_BYTES} from "./crypto.js"
import {plural} from "./lib/text.ts"

// How long a "reopen with this card open" request from Target / Record stays valid.
const OPEN_FLOW_TTL = 10 * 60 * 1000

// Opens the records page in a tab, or focuses it when it is already open.
// action: the dialog or page the records page then opens (see RECORDS_ACTION_KEY).
async function openRecords(action) {
    if (action) await chrome.storage.session.set({[RECORDS_ACTION_KEY]: action})
    chrome.runtime.openOptionsPage()
    window.close() // closes the popup; ignored by the records page's own tab
}

// The records page's own pages besides "records" (All records), each opened from the menu.
const PAGES = [
    {page: "settings", label: "Settings", Icon: IconSettings},
    {page: "help", label: "Help", Icon: IconHelp},
    {page: "about", label: "About", Icon: IconInfoCircle},
]

// The bar on top of every page: icon and name, the Auto save switch and the "more" menu.
// locked: a flow is playing on the page under the popup, so the switches and Export / Import are off limits.
// onAction: the records page's dialogs and pages ("export", "settings"…); by default (popup) it opens
// the records page with that dialog or page. page: the records page's current page (none in the popup).
function AppHeader({isPopup, locked = false, page, onAction = openRecords}) {
    const [autoSave, setAutoSave] = useAutoSave()
    const [paused, setPaused] = usePausedAll()
    return (
        <Group className="app-header" justify="space-between" wrap="nowrap">
            <Group gap={8} wrap="nowrap">
                <Image src={chrome.runtime.getURL("images/icon-48.png")} w={24} h={24} alt=""/>
                <Text fw={700}>Auto Flow</Text>
            </Group>
            <Group gap={12} wrap="nowrap">
            <Tooltip multiline w={260} position="bottom-end" label={autoSave
                ? "Auto save on: every change to a flow is saved as you make it."
                : "Auto save off: changes stay on screen until you click Save or Save all."}>
                <Box style={{display: "flex"}}>
                    <Switch size="xs" label="Auto save" checked={!!autoSave} disabled={autoSave === null || locked}
                            onChange={e => setAutoSave(e.currentTarget.checked)}/>
                </Box>
            </Tooltip>
            <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" size={32} aria-label="More" title="More">
                        <IconDotsVertical size={18}/>
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    {page !== "records" && <>
                        <Menu.Item leftSection={<IconListDetails size={16}/>} onClick={() => onAction("records")}>
                            {isPopup ? "Manage all records" : "All records"}
                        </Menu.Item>
                        <Menu.Divider/>
                    </>}
                    <Menu.Item leftSection={paused ? <IconPlayerPlayFilled size={16}/> : <IconPlayerPauseFilled size={16}/>}
                               disabled={paused === null || locked} onClick={() => setPaused(!paused)}>
                        {paused ? "Resume auto-runs" : "Pause all auto-runs"}
                    </Menu.Item>
                    <Menu.Divider/>
                    <Menu.Item leftSection={<IconDownload size={16}/>} disabled={locked} onClick={() => onAction("export")}>Export…</Menu.Item>
                    <Menu.Item leftSection={<IconUpload size={16}/>} disabled={locked} onClick={() => onAction("import")}>Import…</Menu.Item>
                    <Menu.Divider/>
                    {PAGES.filter(p => p.page !== page).map(({page, label, Icon}) =>
                        <Menu.Item key={page} leftSection={<Icon size={16}/>} onClick={() => onAction(page)}>{label}</Menu.Item>)}
                </Menu.Dropdown>
            </Menu>
            </Group>
        </Group>
    )
}

// Under the header while Pause all is on, in the popup and on the records page.
function PausedNotice({locked = false}) {
    const [paused, setPaused] = usePausedAll()
    if (!paused) return null
    return (
        <Alert className="paused-notice" color="yellow" radius={0} p="xs" px={20}>
            <Group justify="space-between" wrap="nowrap" gap={16}>
                <Text size="sm">Auto-runs are paused on every site. Play still works.</Text>
                <Button size="xs" color="yellow" disabled={locked} leftSection={<IconPlayerPlayFilled size={14}/>}
                        onClick={() => setPaused(false)}>
                    Resume
                </Button>
            </Group>
        </Alert>
    )
}

// The toolbar popup: the automations of the page under it.
function Popup() {
    const [state, setState] = useState(null) // {tabId, tabUrl, openFlow, fix}
    // A flow played from this popup still running on the tab: everything is locked until it ends.
    const playing = usePlaying(state?.tabId)

    useEffect(() => {
        (async () => {
            const [active] = await chrome.tabs.query({active: true, currentWindow: true})
            const tabUrl = active?.url && /^https?:/.test(active.url) ? active.url : null
            // Left by Target / Record so the popup comes back with that flow's card open.
            const {[OPEN_FLOW_KEY]: request} = await chrome.storage.session.get(OPEN_FLOW_KEY).catch(() => ({}))
            if (request) chrome.storage.session.remove(OPEN_FLOW_KEY)
            // Left by a played step that failed: open its flow with the failing field marked.
            const {[FIX_STEP_KEY]: fixRequest} = await chrome.storage.local.get(FIX_STEP_KEY).catch(() => ({}))
            if (fixRequest) chrome.storage.local.remove(FIX_STEP_KEY)
            const fix = fixRequest && Date.now() - fixRequest.at < OPEN_FLOW_TTL ? fixRequest : null
            const openFlow = fix || (request && Date.now() - request.at < OPEN_FLOW_TTL ? request : null)
            setState({tabId: active?.id, tabUrl, openFlow, fix})
        })()
    }, [])

    if (!state) return null
    return (
        <div className="app">
            <AppHeader isPopup locked={!!playing}/>
            <PausedNotice locked={!!playing}/>
            {state.tabUrl
                ? <UrlFlows url={pageKey(state.tabUrl)} tabUrl={state.tabUrl} openFlow={state.openFlow} fix={state.fix}
                            playing={playing} onStop={() => stopPlaying(state.tabId)}/>
                : <Box className="flows">
                    <div className="empty">
                        <Text fw={700}>Not a web page</Text>
                        <Text size="sm" c="dimmed">Open a web page to see and build its flows, or use <strong>Manage all records</strong> in the menu.</Text>
                    </div>
                </Box>}
        </div>
    )
}

// The extension's tab (options page): All records, plus the Settings, Help and About pages, switched
// with page (no router). All records has one row per URL; a click opens that URL's automations
// screen in a modal, without Target / Record / Play (no page under it).
function RecordsPage() {
    const [page, setPage] = useState("records") // "records" | "settings" | "help" | "about"
    const [records, setRecords] = useState(null)
    const [openUrl, setOpenUrl] = useState(null)
    const [confirm, setConfirm] = useState(null)
    const [dialog, setDialog] = useState(null) // "export" | "import"
    const [notice, setNotice] = useState(null) // the last import's result line

    const load = useCallback(async () => {
        try {
            setRecords({data: await store.get()})
        } catch (err) {
            setRecords({error: err.message})
        }
    }, [])

    useEffect(() => { load() }, [load])

    // A menu item picked in the popup: open that dialog or page, on load or when this tab was already open.
    const act = useCallback(action => {
        if (action === "export" || action === "import") return setDialog(action)
        setPage(action)
        if (action === "records") load() // may have changed while another page showed
    }, [load])
    useEffect(() => {
        const take = async () => {
            const {[RECORDS_ACTION_KEY]: action} = await chrome.storage.session.get(RECORDS_ACTION_KEY).catch(() => ({}))
            if (!action) return
            chrome.storage.session.remove(RECORDS_ACTION_KEY)
            act(action)
        }
        take()
        const listen = (changes, area) => { if (area === "session" && changes[RECORDS_ACTION_KEY]?.newValue) take() }
        chrome.storage.onChanged.addListener(listen)
        return () => chrome.storage.onChanged.removeListener(listen)
    }, [act])

    const counts = {}
    for (const flow of records?.data ? listFlows(records.data) : []) counts[flow.url] = (counts[flow.url] || 0) + 1
    const urls = Object.keys(counts) // listFlows is already sorted by URL
    // Same as the URL screen's Clear all: every flow saved under that URL, in every profile.
    const askDeleteUrl = url => setConfirm({
        title: "Delete this URL?",
        text: <>All {counts[url]} {plural(counts[url], "flow")} for <strong>{url}</strong> will be deleted from every profile. Do you want to continue?</>,
        label: "Delete", Icon: IconTrash,
        run: async () => {
            try {
                await updateRecords(fresh => deleteUrl(fresh, url))
            } catch (err) {
                setRecords(r => ({...r, error: "Couldn't delete, nothing was changed: " + err.message}))
                return
            }
            load()
        },
    })
    const close = () => {
        setOpenUrl(null)
        load() // the modal may have added, deleted or cleared flows
    }

    return (
        <div className="app">
            <AppHeader page={page} onAction={act}/>
            <PausedNotice/>
            <Container size="md" w="100%" py={24}>
                {page === "settings" && <SettingsPage onBack={() => act("records")}/>}
                {page === "help" && <HelpPage onBack={() => act("records")}/>}
                {page === "about" && <AboutPage onBack={() => act("records")} onHelp={() => act("help")}/>}
                {page === "records" &&
                <Stack gap={12}>
                    <Text fw={700} size="lg">All records</Text>
                    {notice && <Text c="green" fw={700} size="sm">{notice}</Text>}
                    {records?.error &&
                        <Text c="red" fw={700} size="sm" style={{display: "flex", alignItems: "center", gap: 8}}>
                            <IconCircleX size={18}/>
                            Couldn't read the saved records. Reload the page to try again. ({records.error})
                        </Text>}
                    {records?.data && !urls.length &&
                        <div className="empty">
                            <Text fw={700}>No records yet</Text>
                            <Text size="sm" c="dimmed">Open the popup on a page and add steps to build its flow.</Text>
                        </div>}
                    {urls.map(url => (
                        <Paper key={url} withBorder radius="md" p={15} bg="white" className="url-row" role="button" tabIndex={0}
                               onClick={e => { if (!e.target.closest("button, a")) setOpenUrl(url) }}
                               onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) setOpenUrl(url) }}>
                            <Group justify="space-between" wrap="nowrap" gap={16}>
                                <Box style={{flex: 1, minWidth: 0}}><SiteTitle url={url}/></Box>
                                <Group gap={8} wrap="nowrap">
                                    <Text size="sm" c="dimmed" style={{whiteSpace: "nowrap"}}>
                                        {counts[url]} {plural(counts[url], "flow")}
                                    </Text>
                                    <ActionIcon variant="subtle" color="danger" size={32} aria-label="Delete URL" title="Delete URL"
                                                onClick={() => askDeleteUrl(url)}>
                                        <IconTrash size={16}/>
                                    </ActionIcon>
                                    <IconChevronRight size={18} className="chevron"/>
                                </Group>
                            </Group>
                        </Paper>
                    ))}
                </Stack>}
            </Container>

            <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)}/>
            <Modal opened={dialog === "export"} onClose={() => setDialog(null)} title="Export records" centered>
                <ExportForm onClose={() => setDialog(null)}/>
            </Modal>
            <Modal opened={dialog === "import"} onClose={() => setDialog(null)} title="Import records" centered>
                <ImportForm onClose={() => setDialog(null)} onImported={text => {
                    setDialog(null)
                    setNotice(text)
                    act("records")
                }}/>
            </Modal>
            <Modal opened={!!openUrl} onClose={close} size="xl" padding={0} withCloseButton={false} centered
                   classNames={{content: "url-modal", body: "url-modal-body"}}>
                {openUrl &&
                    <UrlFlows url={openUrl} extra={
                        <ActionIcon variant="subtle" color="gray" size={32} title="Close" aria-label="Close" onClick={close}>
                            <IconX size={18}/>
                        </ActionIcon>}/>}
            </Modal>
        </div>
    )
}

// Export dialog: every record, encrypted with the passphrase, downloaded as one .json file.
function ExportForm({onClose}) {
    const [passphrase, setPassphrase] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(null)
    const [saved, setSaved] = useState(null) // the downloaded file's name

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            const file = await encryptExport(await store.get(), passphrase)
            const name = `auto-flow-${new Date().toLocaleDateString("en-CA")}.json` // en-CA: YYYY-MM-DD, local date
            const link = document.createElement("a")
            link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], {type: "application/json"}))
            link.download = name
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 60000)
            setSaved(name)
        } catch (err) {
            setError("Couldn't export: " + err.message)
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
                <Button leftSection={<IconDownload size={16}/>} loading={busy} disabled={!passphrase || passphrase !== again}
                        onClick={run}>Export</Button>
            </Group>
        </Stack>
    )
}

// Import dialog: decrypts an export and adds the flows the saved records lack (importRecords):
// a flow already saved is kept as it is, so nothing saved is changed or removed. The result
// counts the flows actually added and the ones skipped because they already existed.
function ImportForm({onClose, onImported}) {
    const [file, setFile] = useState(null)
    const [passphrase, setPassphrase] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(null)

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            if (file.size > MAX_IMPORT_BYTES) throw new Error("The file is too large")
            let envelope
            try { envelope = JSON.parse(await file.text()) } catch { throw new Error("Not an Auto Flow export") }
            const imported = await decryptExport(envelope, passphrase)
            if (!isRecords(imported)) throw new Error("The file holds no Auto Flow records")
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
            setError(`${err.message}. Nothing was changed.`)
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
                <Button leftSection={<IconUpload size={16}/>} loading={busy} disabled={!file || !passphrase} onClick={run}>Import</Button>
            </Group>
        </Stack>
    )
}

export default function App({isPopup}) {
    return isPopup ? <Popup/> : <RecordsPage/>
}
