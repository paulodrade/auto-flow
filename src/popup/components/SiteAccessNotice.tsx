// Under the header, in the popup and on the records page: sites whose flows have Auto-run on but that
// Auto Flow has no access to yet (flows saved before access was per site, imported, or synced from
// another computer). One click asks for all of them; "Not now" hides it for those sites until the next update.
import {useCallback, useEffect, useState} from "react"
import {Alert, Button, Group, Text} from "@mantine/core"
import {IconWorld} from "@tabler/icons-react"
import {autorunSites, store} from "../lib/records.ts"
import {useChromeStorage} from "../hooks/useChromeStorage.ts"
import {plural} from "../lib/text.ts"
import {ICON, SPACE} from "../theme.ts"

// "https://example.com/*" -> "example.com"
const siteName = (pattern: string) => pattern.replace(/^[^:]+:\/\//, "").replace(/\/\*$/, "")

export default function SiteAccessNotice() {
    const [missing, setMissing] = useState<string[]>([])
    const [dismissed, setDismissed] = useChromeStorage("local", "autorunDismissed", v => (v ?? []) as string[])
    const check = useCallback(async () => {
        const sites = autorunSites(await store.get())
        const granted = await Promise.all(sites.map(p => chrome.permissions.contains({origins: [p]})))
        setMissing(sites.filter((_, i) => !granted[i]))
    }, [])
    useEffect(() => {
        const recheck = () => { check().catch(() => {}) }
        recheck()
        // The popup opening also has the worker put back a missing auto-run registration.
        chrome.runtime.sendMessage({type: "autorun-changed"}).catch(() => {})
        // Access granted or removed anywhere, and the worker's sync after a save (its autorunSites).
        const onStorage = (changes: Record<string, unknown>, area: string) => {
            if (area === "local" && "autorunSites" in changes || area === "sync" && "flows" in changes) recheck()
        }
        chrome.permissions.onAdded.addListener(recheck)
        chrome.permissions.onRemoved.addListener(recheck)
        chrome.storage.onChanged.addListener(onStorage)
        return () => {
            chrome.permissions.onAdded.removeListener(recheck)
            chrome.permissions.onRemoved.removeListener(recheck)
            chrome.storage.onChanged.removeListener(onStorage)
        }
    }, [check])
    const shown = missing.filter(p => !dismissed?.includes(p))
    if (!dismissed || !shown.length) return null
    // Straight from the click: permissions.request needs the user gesture.
    const allow = () => chrome.permissions.request({origins: shown}).then(check, check)
    const names = shown.map(siteName)
    return (
        <Alert className="site-notice" color="blue" radius={0} p="xs" px={SPACE.pagePx}>
            <Group justify="space-between" wrap="nowrap" gap="md">
                <Text size="sm">
                    Auto-run is on for flows on {shown.length} {plural(shown.length, "site")} Auto Flow can't access
                    yet: <strong>{names.slice(0, 3).join(", ")}{names.length > 3 ? ` and ${names.length - 3} more` : ""}</strong>.
                    They only run with Play until you allow them.
                </Text>
                <Group gap={8} wrap="nowrap">
                    <Button size="xs" variant="default" onClick={() => setDismissed([...dismissed, ...shown])}>Not now</Button>
                    <Button size="xs" leftSection={<IconWorld size={ICON.sm}/>} onClick={allow}>
                        Allow auto-run on {plural(shown.length, "this site", "these sites")}
                    </Button>
                </Group>
            </Group>
        </Alert>
    )
}
