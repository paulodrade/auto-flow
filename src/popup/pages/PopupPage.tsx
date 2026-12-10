// The toolbar popup: the flows of the page under it, then the other pages of its site that have flows.
import {useEffect, useMemo, useState} from "react"
import {Anchor, Box, Stack, Text} from "@mantine/core"
import AppHeader, {openRecords} from "../components/AppHeader.tsx"
import PausedNotice from "../components/PausedNotice.tsx"
import SiteAccessNotice from "../components/SiteAccessNotice.tsx"
import EmptyState from "../components/EmptyState.tsx"
import UrlFlows from "../components/flows/UrlFlows.tsx"
import UrlRow from "../components/UrlRow.tsx"
import UrlModal from "../components/UrlModal.tsx"
import {listFlows, pageKey} from "../lib/records.ts"
import {otherPages} from "../lib/site.ts"
import {plural} from "../lib/text.ts"
import {useRecords} from "../hooks/useRecords.ts"
import {OPEN_FLOW_KEY, FIX_STEP_KEY} from "../lib/keys.ts"
import {activeTab, stopPlaying} from "../lib/tab.ts"
import {usePlaying} from "../hooks/usePlaying.ts"

// How long a "reopen with this card open" request from Target / Record stays valid.
const OPEN_FLOW_TTL = 10 * 60 * 1000
// Rows of the other pages of the site; past that, "See all on this site" opens All records filtered to it.
const MAX_OTHER_PAGES = 5

interface PopupState {
    tabId?: number
    /** The tab's URL when it is a web page. */
    tabUrl: string | null
    /** The card to show open. */
    openFlow: {url: PageKey, id: FlowId} | null
    /** A step that failed in a run, to mark in its card. */
    fix: FixRequest | null
}

export default function PopupPage() {
    const [state, setState] = useState<PopupState | null>(null)
    // A flow played from this popup still running on the tab: everything is locked until it ends.
    const playing = usePlaying(state?.tabId)
    // Read here (and handed to the page's flows) for the other pages of the site; read again after
    // the modal of one of them wrote. Those pages never include a flow listed for this tab.
    const {records, load} = useRecords()
    const [openUrl, setOpenUrl] = useState<PageKey | null>(null)
    const others = useMemo(() => records?.data && state?.tabUrl ? otherPages(listFlows(records.data), state.tabUrl) : [],
        [records?.data, state?.tabUrl])
    const othersCount = others.reduce((n, page) => n + page.count, 0)

    useEffect(() => {
        (async () => {
            // The three reads at once: the tab; the request Target / Record left so the popup comes
            // back with that flow's card open; and a played step that failed, whose flow opens with
            // the failing field marked.
            const [active, {[OPEN_FLOW_KEY]: request}, {[FIX_STEP_KEY]: fixRequest}] = await Promise.all([
                activeTab(),
                chrome.storage.session.get<SessionStorage>(OPEN_FLOW_KEY).catch((): SessionStorage => ({})),
                chrome.storage.local.get<LocalStorage>(FIX_STEP_KEY).catch((): LocalStorage => ({})),
            ])
            const tabUrl = active?.url && /^https?:/.test(active.url) ? active.url : null
            if (request) chrome.storage.session.remove(OPEN_FLOW_KEY)
            if (fixRequest) chrome.storage.local.remove(FIX_STEP_KEY)
            const fix = fixRequest && Date.now() - fixRequest.at < OPEN_FLOW_TTL ? fixRequest : null
            const openFlow = fix || (request && Date.now() - request.at < OPEN_FLOW_TTL ? request : null)
            setState({tabId: active?.id, tabUrl, openFlow, fix})
        })()
    }, [])

    if (!state || !records) return null
    const site = state.tabUrl && new URL(state.tabUrl)
    return (
        <div className="app">
            <AppHeader isPopup locked={!!playing}/>
            <PausedNotice locked={!!playing}/>
            <SiteAccessNotice tabUrl={state.tabUrl}/>
            {state.tabUrl
                ? <UrlFlows url={pageKey(state.tabUrl)} tabUrl={state.tabUrl} openFlow={state.openFlow} fix={state.fix}
                            playing={playing} onStop={() => stopPlaying(state.tabId!)} initialData={records.data}
                            emptyText={othersCount > 0 ? `${othersCount} ${plural(othersCount, "flow")} on other pages of this site below.` : undefined}
                            below={site && others.length > 0 &&
                                <Stack gap="xs">
                                    <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                                        Other pages on <Text span inherit tt="none">{site.host}</Text>
                                    </Text>
                                    {others.slice(0, MAX_OTHER_PAGES).map(({url, count}) =>
                                        <UrlRow key={url} url={url} label={url.slice(site.origin.length) || "/"} count={count}
                                                onOpen={() => setOpenUrl(url)}/>)}
                                    {others.length > MAX_OTHER_PAGES &&
                                        <Anchor component="button" size="sm" onClick={() => openRecords({site: site.origin})}>
                                            See all on this site
                                        </Anchor>}
                                </Stack>}/>
                : <Box className="flows">
                    <EmptyState title="Not a web page">
                        Open a web page to see and build its flows, or use <strong>Manage all records</strong> in the menu.
                    </EmptyState>
                </Box>}
            <UrlModal url={openUrl} data={records.data} onClose={wrote => {
                setOpenUrl(null)
                if (wrote) load()
            }}/>
        </div>
    )
}
