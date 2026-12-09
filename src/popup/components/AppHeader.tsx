// The bar on top of the popup and of the records page.
import {ActionIcon, Box, Group, Image, Menu, Switch, Text, Tooltip} from "@mantine/core"
import {
    IconDotsVertical, IconDownload, IconHelp, IconInfoCircle, IconListDetails, IconLock,
    IconPlayerPauseFilled, IconPlayerPlayFilled, IconSettings, IconUpload,
} from "@tabler/icons-react"
import {ICON, MULTILINE_TOOLTIP} from "../theme.ts"
import {RECORDS_ACTION_KEY} from "../lib/keys.ts"
import {useAutoSave, usePausedAll} from "../hooks/useChromeStorage.ts"
import {useVault} from "../lib/vault.ts"
import {askKey} from "./VaultDialog.tsx"

/** The records page's pages besides "records" (All records), each opened from the menu. */
export type RecordsPageName = "records" | "settings" | "help" | "about"
const PAGES = [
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
 * and the "more" menu (a short one in the popup). */
export default function AppHeader({isPopup = false, locked = false, page, onAction = openRecords}: AppHeaderProps) {
    const [autoSave, setAutoSave] = useAutoSave()
    const [paused, setPaused] = usePausedAll()
    const vault = useVault()
    const vaultLocked = !!vault && (vault.lockedFlows > 0 || vault.needsKey)
    return (
        <Group className="app-header" justify="space-between" wrap="nowrap">
            <Group gap={8} wrap="nowrap">
                <Image src={chrome.runtime.getURL("images/icon-48.png")} w={24} h={24} alt=""/>
                <Text fw={700}>Auto Flow</Text>
            </Group>
            <Group gap={12} wrap="nowrap">
            {vaultLocked &&
                <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={<>
                    Some flows are locked: they were encrypted on another profile.<br/>
                    Enter that profile's key to unlock them (Settings, on that profile). Click to enter it.
                </>}>
                    <ActionIcon color="orange" variant="light" aria-label="Some flows are locked: enter the encryption key" onClick={askKey}>
                        <IconLock size={ICON.lg}/>
                    </ActionIcon>
                </Tooltip>}
            <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={autoSave
                ? "Auto save on: every change to a flow is saved as you make it."
                : "Auto save off: changes stay on screen until you click Save or Save all."}>
                <Box display="flex">
                    <Switch size="xs" label="Auto save" checked={!!autoSave} disabled={autoSave === null || locked}
                            onChange={e => setAutoSave(e.currentTarget.checked)}/>
                </Box>
            </Tooltip>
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
                    <Menu.Item leftSection={paused ? <IconPlayerPlayFilled size={ICON.md}/> : <IconPlayerPauseFilled size={ICON.md}/>}
                               disabled={paused === null || locked} onClick={() => setPaused(!paused)}>
                        {paused ? "Resume auto-runs" : "Pause all auto-runs"}
                    </Menu.Item>
                    {/* The popup is too short for the full menu (it got cut off): it keeps three items,
                        and Settings opens the records page, where Export, Import, Help and About live. */}
                    {isPopup
                        ? <>
                            <Menu.Divider/>
                            <Menu.Item leftSection={<IconSettings size={ICON.md}/>} onClick={() => onAction("settings")}>Settings</Menu.Item>
                        </>
                        : <>
                            <Menu.Divider/>
                            <Menu.Item leftSection={<IconDownload size={ICON.md}/>} disabled={locked} onClick={() => onAction("export")}>Export…</Menu.Item>
                            <Menu.Item leftSection={<IconUpload size={ICON.md}/>} disabled={locked} onClick={() => onAction("import")}>Import…</Menu.Item>
                            <Menu.Divider/>
                            {PAGES.filter(p => p.page !== page).map(({page, label, Icon}) =>
                                <Menu.Item key={page} leftSection={<Icon size={ICON.md}/>} onClick={() => onAction(page)}>{label}</Menu.Item>)}
                        </>}
                </Menu.Dropdown>
            </Menu>
            </Group>
        </Group>
    )
}
