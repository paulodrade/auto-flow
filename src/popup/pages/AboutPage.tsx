// The records page's About page.
import {Anchor, Group, Stack, Text} from "@mantine/core"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import {HOST_REPO_URL, useHostStatus} from "../hooks/useHostStatus.ts"

/** The version, where the records are stored, and links to GitHub and Help. */
export default function AboutPage({onBack, onHelp}: {onBack: () => void, onHelp: () => void}) {
    const {name, version} = chrome.runtime.getManifest()
    const [status] = useHostStatus()
    return (
        <Stack gap="md">
            <PageTitle title="About" onBack={onBack}/>
            <Section title={name}>
                <Text size="sm">Version {version}</Text>
                <Text size="sm">
                    Storage: {status === null ? "checking…" : status === "ok"
                        ? "Shared between profiles (local app active)" : "This profile only (Chrome sync)"}
                </Text>
                <Group gap="md">
                    <Anchor size="sm" href={HOST_REPO_URL} target="_blank">GitHub</Anchor>
                    <Anchor size="sm" component="button" onClick={onHelp}>Help</Anchor>
                </Group>
            </Section>
        </Stack>
    )
}
