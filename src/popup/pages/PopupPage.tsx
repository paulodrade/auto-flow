// The toolbar popup: the flows of the page under it.
import {useEffect, useState} from "react"
import {Box} from "@mantine/core"
import AppHeader from "../components/AppHeader.tsx"
import PausedNotice from "../components/PausedNotice.tsx"
import VaultBar from "../components/VaultBar.tsx"
import SiteAccessNotice from "../components/SiteAccessNotice.tsx"
import EmptyState from "../components/EmptyState.tsx"
import UrlFlows from "../components/flows/UrlFlows.tsx"
import {pageKey} from "../lib/records.ts"
import {OPEN_FLOW_KEY, FIX_STEP_KEY} from "../lib/keys.ts"
import {activeTab, stopPlaying} from "../lib/tab.ts"
import {usePlaying} from "../hooks/usePlaying.ts"

// How long a "reopen with this card open" request from Target / Record stays valid.
const OPEN_FLOW_TTL = 10 * 60 * 1000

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

    if (!state) return null
    return (
        <div className="app">
            <AppHeader isPopup locked={!!playing}/>
            <PausedNotice locked={!!playing}/>
            <VaultBar/>
            <SiteAccessNotice/>
            {state.tabUrl
                ? <UrlFlows url={pageKey(state.tabUrl)} tabUrl={state.tabUrl} openFlow={state.openFlow} fix={state.fix}
                            playing={playing} onStop={() => stopPlaying(state.tabId!)}/>
                : <Box className="flows">
                    <EmptyState title="Not a web page">
                        Open a web page to see and build its flows, or use <strong>Manage all records</strong> in the menu.
                    </EmptyState>
                </Box>}
        </div>
    )
}
