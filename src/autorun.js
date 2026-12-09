// Content script: runs the enabled flows saved for this page as soon as it loads,
// one after another in creation order. The service worker picks them (autorunSteps in
// records-data.js), leaves out the ones this profile can't decrypt and decrypts the rest, so this
// page never sees the stored records or the key. It answers nothing while "Pause all auto-runs"
// is on; Play still works.
chrome.runtime.sendMessage({type: "autorun"}).then(reply => {
    if (reply?.steps?.length) autoFlowRun(reply.steps, {maxAttempts: reply.maxAttempts, settings: reply.settings})
}, () => {})
