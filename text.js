/**
 * What an AI meant by a value that should be text: a string or number as is, an object by its
 * name ({"name": "Mossie"}), a list joined with commas. Anything else is empty.
 */
export function textOf(value) {
    if (value === null || value === undefined || typeof value === 'boolean') return '';
    if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(', ');
    if (typeof value === 'object') return textOf(value.name ?? value.text ?? value.label ?? '');
    if (typeof value === 'number' && !Number.isFinite(value)) return '';
    return String(value);
}

/**
 * A key for comparing names: any case, Latin accents ignored ("Zoë" = "zoe"), spaces and
 * punctuation dropped. Letters of every script count, so "Слизь" and "アリ" have keys too.
 */
export function nameKey(value) {
    return textOf(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '');
}

// A profile label keeps accents, punctuation and word boundaries. The
// looser nameKey is for tracker field names and legacy storage only.
export function profileKey(value) {
    const text = textOf(value).normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ');
    return /[\p{L}\p{N}]/u.test(text) && text !== '__proto__' ? text : '';
}

// Older chats compacted director keys. An edit retains its owner's original
// spelling. Pins have no such metadata, so prefer an exact profile match.
export function savedKey(name, rows = {}, roster = []) {
    const exact = profileKey(name);
    if (!exact) return;
    for (const key of new Set([exact, nameKey(name)])) {
        if (!key || !Object.hasOwn(rows, key)) continue;
        const row = rows[key];
        if (row?.name) {
            if (profileKey(row.name) === exact) return key;
        } else if (key === exact || !roster.some(n => profileKey(n.name) === key)) return key;
    }
}

/** Scripts written without spaces between words, where names can't be found by word edges. */
export const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

export function hashString(value) {
    let hash = 2166136261 >>> 0;
    const text = String(value);
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

export function isSystemMessage(message) {
    return Boolean(message?.is_system || message?.extra?.tool_invocations);
}
