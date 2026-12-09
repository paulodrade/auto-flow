import {StrictMode} from "react"
import {createRoot} from "react-dom/client"
import {DEFAULT_THEME, MantineProvider, createTheme, rem} from "@mantine/core"
import "@mantine/core/styles.css"
import "./options.css"
import App from "./App.jsx"
import {loadSettings} from "./lib.js"

// The same page is the toolbar popup (options.html?popup) and the options page.
const isPopup = location.search.includes("popup")
if (isPopup) document.body.classList.add("popup")

// "danger" marks destructive actions (delete, clear) whatever the variant: color="danger".
// The whole scale one step smaller than Mantine's (md 16 -> 14, sm 14 -> 12) so more fits in the popup.
const theme = createTheme({
    primaryColor: "blue",
    colors: {danger: DEFAULT_THEME.colors.red},
    fontSizes: {xs: rem(10), sm: rem(12), md: rem(14), lg: rem(16), xl: rem(18)},
})

// Settings first: the editors read their defaults synchronously.
loadSettings().then(() => createRoot(document.getElementById("root")).render(
    <StrictMode>
        <MantineProvider theme={theme} forceColorScheme="light">
            <App isPopup={isPopup}/>
        </MantineProvider>
    </StrictMode>,
))
