import { recentText } from './core.js';

export const SOURCE_DEFAULTS = {
    updateHistory: 6, draftHistory: 0, updateLore: 'off', draftLore: 'off', books: [],
};

// Keep permissions local to the user's settings. Imported chat metadata
// cannot grant access to a local book or select a different connection.
export function sourceKey(ctx) {
    // SillyTavern changes characterId for every speaker in a group.
    if (ctx.groupId != null && ctx.groupId !== '') return JSON.stringify([ctx.groupId, null, ctx.getCurrentChatId()]);
    const avatar = ctx.characters?.[ctx.characterId]?.avatar;
    const character = avatar ?? (ctx.characterId == null ? null : { id: ctx.characterId });
    return JSON.stringify([null, character, ctx.getCurrentChatId()]);
}

export function renamedKeys({ avatarId, groupId, oldFileName, newFileName }) {
    if (!oldFileName || !newFileName || (!avatarId && groupId == null)) return [];
    return [oldFileName, newFileName].map(file => sourceKey({
        groupId, characterId: 0, characters: [{ avatar: avatarId }],
        getCurrentChatId: () => file.replace(/\.jsonl$/i, ''),
    }));
}

export function connectionFor(task, settings, profiles) {
    const override = task === 'npcs' ? settings.characterProfile : task === 'locations' ? settings.locationProfile : undefined;
    const id = override ?? settings.profile ?? '';
    if (id && !profiles.some(profile => profile.id === id)) {
        throw new Error('The selected connection profile is unavailable. Choose another in Extensions.');
    }
    return id;
}

// Keep a contiguous window of the newest eligible excerpts in chronological order.
export function historyFor(chat, end, count, draft = false, mode) {
    const fallback = draft ? 0 : 6;
    const limit = Number.isInteger(count) ? Math.min(100, Math.max(draft ? 0 : 1, count)) : fallback;
    const recent = recentText(chat, end, limit, mode);
    let remaining = 60000;
    for (let i = recent.length - 1; i >= 0; i--) {
        if (recent[i].text.length > remaining) {
            if (remaining < 240) return recent.slice(i + 1);
            const marker = '\n[… excerpt shortened …]\n';
            const left = Math.floor((remaining - marker.length) / 2);
            recent[i].text = recent[i].text.slice(0, left) + marker + recent[i].text.slice(left + marker.length - remaining);
            return recent.slice(i);
        }
        remaining -= recent[i].text.length;
    }
    return recent;
}

// Match literal World Info keys locally. No macro expansion, recursive
// activation, regex execution, or changes to SillyTavern's story prompt.
function matches(entry, text, lower) {
    if (entry.constant) return true;
    const source = entry.caseSensitive ? text : lower;
    const test = key => {
        if (typeof key !== 'string' || !key.trim()) return false;
        const word = entry.caseSensitive ? key.trim() : key.trim().toLowerCase();
        if (!source.includes(word)) return false;
        if (!entry.matchWholeWords) return true;
        const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp('(?:^|[^\\p{L}\\p{N}_])' + literal + '(?=$|[^\\p{L}\\p{N}_])', 'u').test(source);
    };
    const keys = entry.key ?? entry.keys;
    if (!Array.isArray(keys) || !keys.some(test)) return false;
    const secondary = entry.keysecondary ?? entry.secondary_keys;
    if (!entry.selective || !Array.isArray(secondary) || !secondary.length) return true;
    switch (Number(entry.selectiveLogic)) {
        case 1: return !secondary.every(test); // NOT_ALL
        case 2: return !secondary.some(test); // NOT_ANY
        case 3: return secondary.every(test); // AND_ALL
        default: return secondary.some(test); // AND_ANY
    }
}

export async function loreFor(mode, books, excerpts, brief, loadBook) {
    if (!['matched', 'enabled'].includes(mode)) return undefined;
    const names = Array.isArray(books) ? [...new Set(books.filter(n => typeof n === 'string' && n.trim()))] : [];
    if (!names.length) throw new Error('Select a lorebook or turn lorebook access off.');
    const text = [brief, ...excerpts.map(m => m.text)].join('\n');
    const lower = text.toLowerCase();
    const candidates = [];
    for (const book of names) {
        const data = await loadBook(book);
        if (!data?.entries) throw new Error('Could not load “' + book + '”. Check your lorebook selection.');
        for (const entry of Object.values(data.entries)) {
            if (!entry || entry.disable || entry.enabled === false || typeof entry.content !== 'string' || !entry.content.trim()) continue;
            const match = matches(entry, text, lower);
            if (!match && mode === 'matched') continue;
            candidates.push({ book, entry, rank: entry.constant ? 1 : match ? 2 : 0 });
        }
    }
    candidates.sort((a, b) => b.rank - a.rank || (Number(b.entry.order) || 0) - (Number(a.entry.order) || 0));
    const result = [];
    let remaining = 12000;
    for (const { book, entry } of candidates) {
        if (remaining < 100 || result.length >= 24) break;
        const value = entry.content.trim();
        const limit = Math.min(remaining, 3000);
        const content = value.length > limit ? value.slice(0, limit - 1) + '…' : value;
        result.push({ book: book.slice(0, 100), title: String(entry.comment ?? entry.name ?? '').slice(0, 100), content });
        remaining -= content.length;
    }
    return result;
}
