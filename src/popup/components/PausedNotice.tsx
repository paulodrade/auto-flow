// Under the header while Pause all is on, in the side panel and on the records page.
import {IconPlayerPlayFilled} from "@tabler/icons-react"
import Notice from "./Notice.tsx"
import {usePausedAll} from "../hooks/useChromeStorage.ts"

/** Says auto-runs are paused, with Resume. locked: a flow plays on the tab, so Resume is off. */
export default function PausedNotice({locked = false}: {locked?: boolean}) {
    const [paused, setPaused] = usePausedAll()
    if (!paused) return null
    return (
        <Notice className="paused-notice" color="yellow" disabled={locked}
                actionLabel="Resume" actionIcon={IconPlayerPlayFilled} onAction={() => setPaused(false)}>
            Auto-runs are paused on every site. Play still works.
        </Notice>
    )
}
