// Encrypted export files: the whole records object is encrypted with AES-GCM under a key
// derived from a passphrase (PBKDF2-SHA-256); only the envelope below is plaintext.
// WebCrypto only, so it runs in the extension and under node (test/crypto.test.mjs).
const FORMAT = "auto-flow-export"
const VERSION = 1
// What an import agrees to process. Real exports are far smaller and use 600000 rounds; a
// huge file or a file asking for billions of PBKDF2 rounds would only freeze the page.
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_ITERATIONS = 5000000

const toBase64 = bytes => {
    let s = ""
    for (const b of bytes) s += String.fromCharCode(b)
    return btoa(s)
}
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

async function deriveKey(passphrase, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"])
    return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations}, base,
        {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"])
}

export async function encryptExport(data, passphrase, iterations = 600000) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveKey(passphrase, salt, iterations)
    const cipherText = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(JSON.stringify(data)))
    return {
        format: FORMAT,
        version: VERSION,
        kdf: {name: "PBKDF2", hash: "SHA-256", iterations, salt: toBase64(salt)},
        cipher: {name: "AES-GCM", iv: toBase64(iv)},
        data: toBase64(new Uint8Array(cipherText)),
    }
}

export async function decryptExport(file, passphrase) {
    if (file?.format !== FORMAT || file.version !== VERSION || file.kdf?.name !== "PBKDF2" || file.kdf.hash !== "SHA-256"
        || file.cipher?.name !== "AES-GCM" || typeof file.data !== "string") throw new Error("Not an Auto Flow export")
    const {iterations} = file.kdf
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) throw new Error("Unsupported export settings")
    if (file.data.length > MAX_IMPORT_BYTES) throw new Error("The file is too large")
    let plain
    try {
        const key = await deriveKey(passphrase, fromBase64(file.kdf.salt), iterations)
        plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: fromBase64(file.cipher.iv)}, key, fromBase64(file.data))
    } catch {
        throw new Error("Wrong passphrase or damaged file")
    }
    return JSON.parse(new TextDecoder().decode(plain))
}
