// The UI's wording helpers. Runs in the extension pages.

// The word for n of something: plural(1, "flow") is "flow", plural(2, "flow") is "flows".
// many: an irregular plural (plural(n, "was", "were")).
export const plural = (n: number, word: string, many = word + "s") => n === 1 ? word : many
