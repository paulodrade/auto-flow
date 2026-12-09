// Content script: runs the enabled flows saved for this page as soon as it loads,
// one after another in creation order (autorunSteps in records-data.js).
// Nothing runs while "Pause all auto-runs" (chrome.storage.local "pausedAll") is on; Play still works.
chrome.storage.local.get("pausedAll").then(({pausedAll}) => pausedAll ? null : store.get()).then(data => {
    if (!data) return
    const steps = autorunSteps(data, document.location.href)
    if (steps.length) autoFlowRun(steps, {maxAttempts: (data.maxAttempts || {})[location.origin]})
})
