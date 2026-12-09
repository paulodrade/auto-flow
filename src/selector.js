// Selector helpers for the page: how many elements a selector matches, and building one that
// matches only a given element. Content script (the player counts matches), and injected on demand
// with the picker and the recorder. The popup's checkUnique (hooks/useFlowEditor.ts) keeps its own
// copy of count(): its function is serialized into the page and can't reach this file.
// Kept when already there, unless it is an older copy without count() (a tab opened before the
// extension reloaded): this file holds no state, so replacing that one is safe.
globalThis.autoFlowSelector = globalThis.autoFlowSelector?.count ? globalThis.autoFlowSelector : (() => {
    /** How many elements match selector; -1 when it isn't a valid CSS selector. */
    function count(selector) {
        try { return document.querySelectorAll(selector).length } catch { return -1 }
    }
    const unique = selector => count(selector) === 1

    // Prefer stable hooks (id, test ids, name, aria-label) and fall back to a
    // structural path; nth-of-type paths break when the page layout changes.
    function selectorFor(el) {
        const path = []
        for (let node = el; node && node.nodeType === 1 && node !== document.documentElement; node = node.parentElement) {
            const tag = node.localName
            if (node.id && unique("#" + CSS.escape(node.id))) {
                path.unshift("#" + CSS.escape(node.id))
                return path.join(" > ")
            }
            for (const attr of ["data-testid", "data-test", "data-qa", "name", "aria-label", "title"]) {
                const value = node.getAttribute(attr)
                if (!value) continue
                const candidate = [`${tag}[${attr}="${CSS.escape(value)}"]`, ...path].join(" > ")
                if (unique(candidate)) return candidate
            }
            const classes = [...node.classList].filter(c => !/\d{3,}|^(hover|focus|active)/.test(c))
                .slice(0, 2).map(c => "." + CSS.escape(c)).join("")
            let part = tag + classes
            const sameTag = node.parentElement ? [...node.parentElement.children].filter(c => c.localName === tag) : []
            if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`
            path.unshift(part)
            if (unique(path.join(" > "))) return path.join(" > ")
        }
        return path.join(" > ")
    }

    return {count, unique, selectorFor}
})()
