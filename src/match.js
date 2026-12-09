// @ts-check
// Which page a flow belongs to. Shared by the popup UI (src/popup) and the content scripts.
// Flows are keyed by a full page URL (origin + path, no query or hash) and only run
// on that exact page, so they can't click buttons on unrelated pages of the same site.
// A "*" in the key still works as a wildcard for anyone who wants a broader match.

/** @param {string} url @returns {PageKey} */
function pageKey(url) {
    const u = new URL(url)
    return (u.origin + u.pathname).replace(/\/+$/, "")
}

/** @param {string} url @param {string} filter a page key, maybe with "*" */
function urlMatches(url, filter) {
    const page = pageKey(url)
    filter = filter.replace(/\/+$/, "")
    if (!filter.includes("*")) return page === filter
    const pattern = filter.split("*").map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")
    return new RegExp("^" + pattern + "$").test(page)
}

// Also loaded as a module by the bundled popup UI, where declarations aren't global.
Object.assign(globalThis, {pageKey, urlMatches})
