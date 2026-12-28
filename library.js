import { ignored, normalizeProfile, triggers } from './core.js';
import { profileText } from './profiles.js';
import { profileKey } from './text.js';

const kinds = ['npcs', 'locations'];
const format = 'wbu-profiles-1';

// Export the visible Workbench fields only. Never transfer permissions,
// director locks, suggested simulation moves or message metadata.
export function profileFile(world) {
    const data = { format };
    for (const kind of kinds) data[kind] = world[kind].map(item => normalizeProfile(kind, item, {})).filter(Boolean);
    return data;
}

export function worldInfoFile(world) {
    const data = profileFile(world);
    const entries = {};
    let uid = 0;
    for (const kind of kinds) {
        for (const profile of data[kind]) {
            entries[uid] = {
                uid, key: triggers(profile), keysecondary: [], comment: profile.name,
                content: profileText(kind, profile), constant: false, disable: false,
                selective: true, selectiveLogic: 0, order: 100, position: 0,
                probability: 100, useProbability: true, displayIndex: uid, excludeRecursion: true,
            };
            uid++;
        }
    }
    return { entries };
}

export function importPlan(data, world, options) {
    if (data?.format !== format || !kinds.every(k => Array.isArray(data[k]))) {
        throw new Error('Choose a WBU profiles JSON file. Import World Info files in SillyTavern.');
    }
    const changes = [];
    let skipped = 0;
    for (const kind of kinds) {
        if (data[kind].length > 1000) throw new Error('Import up to 1,000 profiles per category at a time.');
        const used = new Set(world[kind].flatMap(triggers).map(profileKey));
        for (const raw of data[kind]) {
            const value = normalizeProfile(kind, raw, {});
            if (!value || ignored(kind, value, options) || triggers(value).some(n => used.has(profileKey(n)))) {
                skipped++;
                continue;
            }
            triggers(value).forEach(n => used.add(profileKey(n)));
            changes.push({ kind, name: value.name, field: '$entry', value });
        }
    }
    return { changes, skipped };
}

export function download(name, data) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}
