// The records page's Help page.
import {List, Stack, Text} from "@mantine/core"
import {PageTitle, Section} from "../components/PageLayout.tsx"

/** What flows, Record, Target, URL matching, auto-run, the encryption key, Pause all and Export / Import are. Static copy. */
export default function HelpPage({onBack}: {onBack: () => void}) {
    return (
        <Stack gap="md">
            <PageTitle title="Help" onBack={onBack}/>
            <Section title="Side panel or popup">
                <Text size="sm">
                    The toolbar icon opens Auto Flow in Chrome's side panel, for the tab it was clicked in. Settings can make it
                    open in a popup instead. When the side panel says it has no access to the page, click the icon again.
                </Text>
            </Section>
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
                    <List.Item>A flow made from the toolbar icon is saved for the open page and runs only on that exact page, until you
                        change the address at the top: that moves every flow saved under it.</List.Item>
                    <List.Item>A <code>*</code> in the address is a wildcard. In the path it matches any text, slashes included, so
                        <code>https://example.com/app/*</code> covers every page under <code>/app/</code>. In the site it stays inside the
                        name: <code>https://*.example.com/*</code> covers every page of example.com itself and of its subdomains, and no
                        other site. <code>*://</code> is http and https. Those flows also show on every page they match.</List.Item>
                    <List.Item>Access is asked for a flow's whole site. For a wildcard address that is its site
                        (<code>https://*.example.com/…</code> covers the subdomains, <code>*://</code> both http and https);
                        <code>https://pr-*.example.com/…</code> asks for all of <code>*.example.com</code>, but still runs only on the pages it
                        matches. With no full domain after the <code>*</code>, the flow only runs with Play.</List.Item>
                </List>
            </Section>
            <Section title="Auto-run and Play">
                <Text size="sm">
                    A flow with Auto-run on runs by itself when its page loads (or the site moves to it without a reload), at most the max attempts in a row in one tab
                    (so a page that keeps reloading doesn't loop). Play runs the page's Auto-run flows, or one flow, right now
                    and shows a bar with Pause and Stop.
                </Text>
                <Text size="sm">
                    Auto-run starts off. Turning it on asks Chrome to let Auto Flow access that site; without it, the flow only
                    runs with Play. A notice also offers to allow the sites of your other flows, which doesn't
                    turn their Auto-run on. Auto Flow has no access to any other site: Play, Record and Target work on the
                    open tab when you click the icon. Turning Auto-run off keeps a site's access; it is given back when the
                    site has no flow left.
                </Text>
            </Section>
            <Section title="Encryption key">
                <Text size="sm">
                    Fill values are stored encrypted. Each Chrome profile gets its own key when Auto Flow is installed.<br/>
                    Settings shows it: keep a copy somewhere safe, it can't be recovered.<br/>
                    Flows encrypted on another profile show a lock: they can't run, be edited or auto-run here, only be
                    deleted. Enter that profile's key to unlock them: this profile then uses that key too, so your
                    profiles end up on one key.<br/>
                    Turning on "Share flows between profiles" asks for the shared flows' key when they use another one.<br/>
                    Settings can also generate a new key or lock this profile again.
                </Text>
            </Section>
            <Section title="Pause all">
                <Text size="sm">
                    "Pause all auto-runs" in Auto Flow's ⋮ menu or the extension page's top bar stops every flow from running on page load, on every site, in this
                    Chrome profile. Play still works. Resume from the same place or the yellow notice.
                </Text>
            </Section>
            <Section title="Export and Import">
                <Text size="sm">
                    Export saves every flow to one file encrypted with a passphrase (the values are decrypted first, so the
                    file opens on any profile with that passphrase alone). Without the passphrase the file can't be opened or
                    recovered. Import adds the file's flows to the saved ones and encrypts their values with this profile's
                    key; nothing already saved is changed or removed. A notice asks for access to the imported flows' sites.
                </Text>
            </Section>
        </Stack>
    )
}
