// The Settings page's line about the local app.
import {Text} from "@mantine/core"
import StatusLine from "./StatusLine.tsx"
import type {StatusKind} from "./StatusLine.tsx"

const LINES: Record<HostStatus, [StatusKind, string]> = {
    ok: ["success", "Local app installed"],
    missing: ["off", "Local app not found"],
    denied: ["off", "Permission not granted"],
}

/** Whether the local app answers; status null while it is being checked. */
export default function HostStatusLine({status}: {status: HostStatus | null}) {
    if (status === null) return <Text size="sm" c="dimmed">Checking the local app…</Text>
    const [kind, text] = LINES[status]
    return <StatusLine kind={kind}>{text}</StatusLine>
}
