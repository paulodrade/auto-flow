// The extension page's entry (ui/options.html): the toolbar popup and the records page.
import {StrictMode} from "react"
import {createRoot} from "react-dom/client"
import {MantineProvider} from "@mantine/core"
import "@mantine/core/styles.css"
import "./options.css"
import App from "./App.tsx"
import {theme, cssVariablesResolver} from "./theme.ts"
import {loadSettings} from "./lib/settings.ts"

// The same page is the toolbar popup (options.html?popup) and the options page.
const isPopup = location.search.includes("popup")
if (isPopup) document.body.classList.add("popup")

// Settings first: the editors read their defaults synchronously.
loadSettings().then(() => createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} forceColorScheme="light">
            <App isPopup={isPopup}/>
        </MantineProvider>
    </StrictMode>,
))
