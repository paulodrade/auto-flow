// The bar on top of the popup and of the records page.
import {ActionIcon, Box, Button, Group, Image, Menu, Switch, Text, Tooltip} from "@mantine/core"
import {useMediaQuery} from "@mantine/hooks"
import {
    IconDotsVertical, IconDownload, IconHelp, IconInfoCircle, IconListDetails, IconLock,
    IconPlayerPauseFilled, IconPlayerPlayFilled, IconSettings, IconUpload,
} from "@tabler/icons-react"
import {ICON, MULTILINE_TOOLTIP} from "../theme.ts"
import {RECORDS_ACTION_KEY} from "../lib/keys.ts"
import {useAutoSave, usePausedAll} from "../hooks/useChromeStorage.ts"
import {useVault} from "../lib/vault.ts"
import {askKey} from "./VaultDialog.tsx"

/** The records page's pages, each opened from its bar. */
export type RecordsPageName = "records" | "settings" | "help" | "about"
const PAGES = [
    {page: "records", label: "All records", Icon: IconListDetails},
    {page: "settings", label: "Settings", Icon: IconSettings},
    {page: "help", label: "Help", Icon: IconHelp},
    {page: "about", label: "About", Icon: IconInfoCircle},
] as const

// Opens the records page in a tab, or focuses it when it is already open.
// action: the dialog or page the records page then opens (see RECORDS_ACTION_KEY).
export async function openRecords(action: RecordsAction) {
    if (action) await chrome.storage.session.set({[RECORDS_ACTION_KEY]: action})
    chrome.runtime.openOptionsPage()
    window.close() // closes the popup; ignored by the records page's own tab
}

interface AppHeaderProps {
    isPopup?: boolean
    /** A flow is playing on the page under the popup, so the switches and Export / Import are off limits. */
    locked?: boolean
    /** The records page's current page (none in the popup). */
    page?: RecordsPageName
    /** The records page's dialogs and pages ("export", "settings"…); by default (popup) it opens the
     * records page with that dialog or page. */
    onAction?: (action: RecordsAction) => void
}

/** Icon and name, the lock icon while some flows are locked here, the Auto save switch
 * and the menu: every item on the bar of the records page when it fits, else under "more". */
export default function AppHeader({isPopup = false, locked = false, page, onAction = openRecords}: AppHeaderProps) {
    const [autoSave, setAutoSave] = useAutoSave()
    const [paused, setPaused] = usePausedAll()
    const vault = useVault()
    const vaultLocked = !!vault && (vault.lockedFlows > 0 || vault.needsKey)
    // Too narrow for the bar's items: they go under "more".
    const narrow = useMediaQuery("(max-width: 879.98px)", undefined, {getInitialValueInEffect: false})
    const menu = isPopup || narrow
    const PauseIcon = paused ? IconPlayerPlayFilled : IconPlayerPauseFilled
    const pauseLabel = paused ? "Resume auto-runs" : "Pause all auto-runs"
    const barButton = {size: "xs", variant: "subtle", color: "gray", px: 8} as const
    return (
        <Group className={"app-header" + (menu ? "" : " app-header-bar")} justify="space-between" wrap="nowrap">
            <Group gap={8} wrap="nowrap">
                <Image src={chrome.runtime.getURL("images/icon-48.png")} w={24} h={24} alt=""/>
                <Text fw={700}>Auto Flow</Text>
            </Group>
            {!menu &&
                <Group component="nav" aria-label="Pages" gap={4} justify="center">
                    {PAGES.map(({page: name, label, Icon}) =>
                        <Button key={name} {...barButton} {...(name === page && {variant: "light", color: "blue", "aria-current": "page"})}
                                leftSection={<Icon size={ICON.sm}/>} onClick={() => onAction(name)}>{label}</Button>)}
                </Group>}
            <Group className="app-header-end" gap={12} wrap="nowrap">
            {vaultLocked &&
                <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={<>
                    Some flows are locked: they were encrypted on another profile.<br/>
                    Enter that profile's key to unlock them (Settings, on that profile). Click to enter it.
                </>}>
                    <ActionIcon color="orange" variant="light" aria-label="Some flows are locked: enter the encryption key" onClick={askKey}>
                        <IconLock size={ICON.lg}/>
                    </ActionIcon>
                </Tooltip>}
            {!menu &&
                <Group gap={4} wrap="nowrap">
                    {[
                        {label: "Export…", Icon: IconDownload, run: () => onAction("export")},
                        {label: "Import…", Icon: IconUpload, run: () => onAction("import")},
                        {label: pauseLabel, Icon: PauseIcon, run: () => setPaused(!paused), disabled: paused === null},
                    ].map(({label, Icon, run, disabled}) =>
                        <Tooltip key={label} label={label} position="bottom">
                            <ActionIcon color="gray" aria-label={label} disabled={disabled} onClick={run}><Icon size={ICON.lg}/></ActionIcon>
                        </Tooltip>)}
                </Group>}
            <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={autoSave
                ? "Auto save on: every change to a flow is saved as you make it."
                : "Auto save off: changes stay on screen until you click Save or Save all."}>
                <Box display="flex">
                    <Switch size="xs" label="Auto save" checked={!!autoSave} disabled={autoSave === null || locked}
                            onChange={e => setAutoSave(e.currentTarget.checked)}/>
                </Box>
            </Tooltip>
            {/* The popup is too short for the full menu (it got cut off): it keeps three items, and
                Settings opens the records page, where Export, Import, Help and About live. */}
            {menu &&
                <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                        <ActionIcon color="gray" aria-label="More" title="More">
                            <IconDotsVertical size={ICON.lg}/>
                        </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                        {page !== "records" &&
                            <Menu.Item leftSection={<IconListDetails size={ICON.md}/>} onClick={() => onAction("records")}>
                                {isPopup ? "Manage all records" : "All records"}
                            </Menu.Item>}
                        <Menu.Item leftSection={<PauseIcon size={ICON.md}/>} disabled={paused === null || locked}
                                   onClick={() => setPaused(!paused)}>{pauseLabel}</Menu.Item>
                        <Menu.Divider/>
                        {!isPopup && <>
                            <Menu.Item leftSection={<IconDownload size={ICON.md}/>} onClick={() => onAction("export")}>Export…</Menu.Item>
                            <Menu.Item leftSection={<IconUpload size={ICON.md}/>} onClick={() => onAction("import")}>Import…</Menu.Item>
                            <Menu.Divider/>
                        </>}
                        {PAGES.filter(p => isPopup ? p.page === "settings" : p.page !== "records" && p.page !== page).map(({page: name, label, Icon}) =>
                            <Menu.Item key={name} leftSection={<Icon size={ICON.md}/>} onClick={() => onAction(name)}>{label}</Menu.Item>)}
                    </Menu.Dropdown>
                </Menu>}
            </Group>
        </Group>
    )
}
