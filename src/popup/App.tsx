// The extension page's root: the same page is the toolbar popup and the records page (options page).
import PopupPage from "./pages/PopupPage.tsx"
import RecordsPage from "./pages/RecordsPage.tsx"
import VaultDialog from "./components/VaultDialog.tsx"

export default function App({isPopup}: {isPopup: boolean}) {
    return <>
        {isPopup ? <PopupPage/> : <RecordsPage/>}
        <VaultDialog/>
    </>
}
