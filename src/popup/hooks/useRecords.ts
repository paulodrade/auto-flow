// The records an extension page shows, read on mount. Runs in the popup and the records page.
import {useCallback, useEffect, useRef, useState} from "react"
import {deleteRecords, store} from "../lib/records.ts"

/** null while loading; {data} once read; {error} when the read failed. */
export type RecordsState = {data: Records, error?: string} | {data?: undefined, error: string} | null

/** The records, read on mount and by load(). loads counts the reads done. onLoad runs right before a
 * successful read's records show (in the same render). remove(change, report) deletes through
 * deleteRecords and reads the records again when it worked. */
export function useRecords(onLoad?: () => void) {
    const [records, setRecords] = useState<RecordsState>(null)
    const [loads, setLoads] = useState(0)
    const loaded = useRef(onLoad)
    loaded.current = onLoad
    const load = useCallback(async () => {
        try {
            const data = await store.get()
            loaded.current?.()
            setRecords({data})
        } catch (err) {
            setRecords({error: (err as Error).message})
        }
        setLoads(n => n + 1)
    }, [])
    useEffect(() => { load() }, [load])
    const remove = useCallback(async (change: (fresh: Records) => RecordsPatch, report: (text: string) => void) => {
        if (await deleteRecords(change, report)) load()
    }, [load])
    return {records, setRecords, load, loads, remove}
}
