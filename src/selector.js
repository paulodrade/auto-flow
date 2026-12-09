// Builds a CSS selector that matches only the given element. Shared by the picker and
// the recorder, which the popup injects together with this file.
globalThis.autoFlowSelector = globalThis.autoFlowSelector || (() => {
    function unique(selector) {
        try { return document.querySelectorAll(selector).length === 1 } catch { return false }
    }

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

    return {unique, selectorFor}
})()
