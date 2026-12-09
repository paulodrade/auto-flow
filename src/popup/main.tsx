// The extension page's entry (ui/options.html): the toolbar popup and the records page.
import {StrictMode} from "react"
import {createRoot} from "react-dom/client"
import {MantineProvider} from "@mantine/core"
// Mantine's base styles, then only the styles of the components the UI uses (the full styles.css
// is about 200 KB). A component used without its file renders unstyled: add its file here (and
// the files of the components it is built from, e.g. Modal needs ModalBase, Overlay and CloseButton).
// The order matters and is the one styles.css uses: a base component's rules (UnstyledButton's reset)
// must come before the components built on it (ActionIcon, Button, Menu items), or they win.
import "@mantine/core/styles/baseline.css"
import "@mantine/core/styles/default-css-variables.css"
import "@mantine/core/styles/global.css"
import "@mantine/core/styles/ScrollArea.css"
import "@mantine/core/styles/UnstyledButton.css"
import "@mantine/core/styles/VisuallyHidden.css"
import "@mantine/core/styles/Paper.css"
import "@mantine/core/styles/Overlay.css"
import "@mantine/core/styles/Popover.css"
import "@mantine/core/styles/Loader.css"
import "@mantine/core/styles/ActionIcon.css"
import "@mantine/core/styles/CloseButton.css"
import "@mantine/core/styles/Group.css"
import "@mantine/core/styles/ModalBase.css"
import "@mantine/core/styles/Input.css"
import "@mantine/core/styles/Alert.css"
import "@mantine/core/styles/Text.css"
import "@mantine/core/styles/Code.css"
import "@mantine/core/styles/Anchor.css"
import "@mantine/core/styles/Combobox.css"
import "@mantine/core/styles/InlineInput.css"
import "@mantine/core/styles/Button.css"
import "@mantine/core/styles/Container.css"
import "@mantine/core/styles/Image.css"
import "@mantine/core/styles/List.css"
import "@mantine/core/styles/Menu.css"
import "@mantine/core/styles/Modal.css"
import "@mantine/core/styles/NumberInput.css"
import "@mantine/core/styles/PasswordInput.css"
import "@mantine/core/styles/Tooltip.css"
import "@mantine/core/styles/Stack.css"
import "@mantine/core/styles/Switch.css"
import "@mantine/core/styles/Title.css"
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
