// What the classic scripts publish on globalThis / window and nothing declares where TypeScript
// can see it. The functions of records-data.js and match.js need no entry: they are script-level
// declarations, global to the type checker already.

interface AutoFlowStore {
    get(keys?: string | string[] | null): Promise<Records>
    set(obj: RecordsPatch): Promise<void>
    /** Extension pages only: the local app answers. */
    ping?(): Promise<unknown>
    /** Content scripts only: one queued edit of a flow's steps in the service worker. */
    editSteps?(target: FlowTarget, edit: StepEdit): Promise<{ count: number }>
}

/** The on-page bar shared by the player and the recorder (script.js). */
interface AutoFlowBar {
    bar: HTMLElement
    set(text: string): void
    setTip(text: string): void
    /** locked: the pause button stays as it is (the run is waiting on the user). */
    setPaused(paused: boolean, locked?: boolean): void
    close(): void
    done(text: string): void
}

declare var store: AutoFlowStore
declare var autoFlowSelector: { unique(selector: string): boolean; selectorFor(el: Element): string }
declare var autoFlowBar: (text: string, onStop: () => void, onPause?: () => void) => AutoFlowBar
declare var autoFlowRun: (rules: RunStep[], options?: { maxAttempts?: number; manual?: boolean; which?: PlayWhich }) => Promise<"done" | "stopped" | "fix">
declare var autoFlowStop: (() => void) | undefined

interface Window {
    __autoFlowPlaying?: boolean
    __autoFlowRecording?: boolean
    __autoFlowPicking?: boolean
    __autoFlowPickTarget?: PickTarget
    __autoFlowRecordTarget?: RecordTarget
}

/** The service worker's script loader (WebWorker lib, which can't be mixed with DOM here). */
declare function importScripts(...urls: string[]): void

/** Stylesheets the UI imports for Vite to bundle. */
declare module "*.css"
