// The records page's Help page.
import {List, Stack, Text} from "@mantine/core"
import {PageTitle, Section} from "../components/PageLayout.tsx"

/** What flows, Record, Target, URL matching, auto-run, Pause all and Export / Import are. Static copy. */
export default function HelpPage({onBack}: {onBack: () => void}) {
    return (
        <Stack gap="md">
            <PageTitle title="Help" onBack={onBack}/>
            <Section title="Flows">
                <Text size="sm">
                    A flow is a list of steps saved for a page: click an element, or fill a field with a value. Each step
                    waits its delay after the previous one (the first counts from page load), then waits for its element and acts.
                    A page can have several flows; they run top to bottom.
                </Text>
            </Section>
            <Section title="Record">
                <Text size="sm">
                    Record replaces the flow's steps with what you do on the page: each click becomes a click step and each
                    edited field a fill step with its final value. Stop with the bar's button or Esc.
                </Text>
            </Section>
            <Section title="Target">
                <Text size="sm">
                    The target icon in a step's CSS selector picks the element by clicking it on the page. The selector must
                    match exactly one element.
                </Text>
            </Section>
            <Section title="URL matching">
                <List size="sm">
                    <List.Item>A flow belongs to one page: its address without the query (<code>?…</code>) or hash (<code>#…</code>).
                        Trailing slashes are ignored.</List.Item>
                    <List.Item>A flow made in the popup is saved for the open page and runs only on that exact page.</List.Item>
                    <List.Item>A saved address with <code>*</code> (e.g. in imported records) is a wildcard: each <code>*</code> matches
                        any text, slashes included, so <code>https://example.com/app/*</code> covers every page under <code>/app/</code>.
                        Those flows also show in the popup of every page they match.</List.Item>
                </List>
            </Section>
            <Section title="Auto-run and Play">
                <Text size="sm">
                    A flow with Auto-run on runs by itself when its page loads, at most the max attempts in a row in one tab
                    (so a page that keeps reloading doesn't loop). Play runs the page's Auto-run flows, or one flow, right now
                    and shows a bar with Pause and Stop.
                </Text>
            </Section>
            <Section title="Pause all">
                <Text size="sm">
                    "Pause all auto-runs" in the ⋮ menu stops every flow from running on page load, on every site, in this
                    Chrome profile. Play still works. Resume from the same menu or the yellow notice.
                </Text>
            </Section>
            <Section title="Export and Import">
                <Text size="sm">
                    Export saves every flow to one file encrypted with a passphrase. Without the passphrase the file can't
                    be opened or recovered. Import adds the file's flows to the saved ones; nothing already saved is changed
                    or removed.
                </Text>
            </Section>
        </Stack>
    )
}
