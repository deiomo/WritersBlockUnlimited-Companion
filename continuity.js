// Plans for explicit user actions. History is derived from replay, never a
// second, unsynchronised copy of the world in extension settings.
import { ALIFE_FIELDS, SCENE_FIELDS, overrideKey, normalizeProfile, MANUAL_LIST_LIMIT, MANUAL_NOTES_LIMIT } from './core.js';
import { fieldsFor } from './prompt.js';
import { hudKeys } from './hudData.js';
import { LISTS, SIMULATION, profileNames, formText } from './profiles.js';
import { profileKey } from './text.js';

const profiles = ['npcs', 'locations'];
const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const unique = values => [...new Set(values.filter(Boolean))];

export function locksFor(kind, entry, options) {
    const items = options.edits?.[kind];
    const key = entry && overrideKey(entry, items);
    const saved = key && items[key];
    if (!saved) return {};
    const locks = normalizeProfile(kind, saved) ?? {};
    for (const [field, value] of Object.entries(saved)) if (value === null) locks[field] = null;
    delete locks.name;
    return locks;
}

export function editProfile(kind, entry, clean, fields, locked, options) {
    const key = (entry && overrideKey(entry, options.edits?.[kind])) || profileKey(clean.name);
    const previous = locksFor(kind, entry, options);
    const locks = { ...previous };
    const changes = [];
    for (const field of fields) {
        if (field === 'name') continue;
        if (locked.has(field)) locks[field] = clean[field] ?? null;
        else {
            delete locks[field];
            // An unlocked edit is a one-time correction. Keep it until
            // the next observation, even when the old field was locked.
            if (Object.hasOwn(previous, field) || !equal(clean[field], entry?.[field])) {
                changes.push({ kind, name: clean.name, field, value: clean[field] ?? null });
            }
        }
    }
    const original = options.edits?.[kind]?.[key];
    const keep = !entry || Object.keys(locks).length || (original && Object.keys(original).length === 1);
    const row = keep ? { name: clean.name, ...locks } : null;
    return { edits: { [kind]: { [key]: row } }, changes };
}

export function mergePlan(kind, target, source, options, take = new Set()) {
    if (!profiles.includes(kind) || !source || !target || profileKey(source.name) === profileKey(target.name)) {
        throw new Error('Choose two different profiles.');
    }
    const first = locksFor(kind, target, options);
    const second = locksFor(kind, source, options);
    const alias = kind === 'npcs' ? 'aliases' : 'keys';
    const names = unique([source.name, source.fullName, ...(target[alias] || '').split(', '), ...(source[alias] || '').split(', ')])
        .filter(n => profileKey(n) !== profileKey(target.name));
    // Setting custom location keys replaces normal name matching. Keep the
    // canonical name searchable after introducing a duplicate name.
    if (kind === 'locations') names.push(target.name);
    const combined = { name: target.name, [alias]: names.join(', ') };
    const conflicts = [];
    const locks = { name: target.name };
    if (Object.hasOwn(first, alias) || Object.hasOwn(second, alias)) locks[alias] = combined[alias];
    for (const field of fieldsFor(kind, options)) {
        if (field === 'name' || field === alias) continue;
        const a = target[field], b = source[field];
        const locked = Object.hasOwn(first, field);
        const otherLocked = Object.hasOwn(second, field);
        let value = a ?? b;
        if (LISTS.has(field) && !locked && !otherLocked) {
            const union = unique([...(a ?? []), ...(b ?? [])]);
            if (union.length) value = union;
        } else if (field === 'notes' && !locked && !otherLocked) {
            value = unique([a, b]).join('\n');
        } else if ((a || locked) && (b || otherLocked) && !equal(a, b)) {
            conflicts.push({ field, a: formText(a), b: formText(b), locked, otherLocked });
            value = take.has(field) ? b : a;
        }
        if (value != null && value !== '') combined[field] = value;
        if (locked || otherLocked) locks[field] = value ?? null;
    }
    for (const field of SIMULATION) {
        if (options[field]) continue;
        if (Object.hasOwn(first, field)) locks[field] = first[field];
        else if (Object.hasOwn(second, field)) locks[field] = second[field];
    }
    const overflow = names.length > MANUAL_LIST_LIMIT || (combined.notes?.length ?? 0) > MANUAL_NOTES_LIMIT
        || Object.values(combined).some(value => Array.isArray(value) && value.length > MANUAL_LIST_LIMIT);
    const keep = profileKey(target.name);
    const edits = {}, pins = {};
    for (const item of [source, target]) {
        const key = overrideKey(item, options.edits?.[kind]);
        if (key) edits[key] = null;
        const pin = kind === 'npcs' && overrideKey(item, options.pins, [source, target]);
        if (pin) pins[pin] = null;
    }
    const pin = kind === 'npcs' && (overrideKey(target, options.pins, [source, target]) || overrideKey(source, options.pins, [source, target]));
    if (pin) pins[keep] = options.pins[pin];
    if (Object.keys(locks).length > 1) edits[keep] = locks;
    const overrides = { edits: { [kind]: edits }, pins };
    const changes = [{ kind, name: target.name, from: source.name, combined,
        sourceId: source.id, targetId: target.id, overrides }];
    const block = [target, source].some(e => e.privateNames?.length || (e.identity?.status === 'confirmed' && !e.identity.public))
        ? 'Resolve private identities before merging profiles.' : '';
    return { conflicts, combined, overflow, block, patch: { changes, ...overrides } };
}

export function differences(before, after, options) {
    const changes = [];
    function compare(kind, fields, a, b) {
        const name = b?.name ?? a?.name;
        if (name && !a) changes.push({ kind, name, field: '$entry', before: null, after: name });
        if (name && !b) {
            changes.push({ kind, name, field: '$entry', before: a, after: null });
            return;
        }
        for (const field of fields) {
            if (field === 'name' && !a) continue;
            if (!equal(a?.[field], b?.[field])) {
                changes.push({ kind, name, field, before: a?.[field] ?? null, after: b?.[field] ?? null });
            }
        }
    }
    compare('scene', SCENE_FIELDS, before.scene, after.scene);
    compare('hud', hudKeys(options), before.hud, after.hud);
    if (options.alife) compare('alife', ALIFE_FIELDS, before.alife, after.alife);
    for (const kind of [...profiles, ...(options.news ? ['news'] : [])]) {
        const left = new Map(before[kind].map(item => [profileKey(item.name), item]));
        for (const item of after[kind]) {
            const original = item.id && before[kind].find(row => row.id === item.id);
            const key = original ? profileKey(original.name) : profileNames(item).map(profileKey).find(k => left.has(k));
            const fields = fieldsFor(kind, options);
            if (kind === 'npcs') fields.push('tier');
            compare(kind, fields, left.get(key), item);
            left.delete(key);
        }
        for (const item of left.values()) compare(kind, [], item, null);
    }
    return changes;
}

// A batch uses the same field decisions as single-profile review. Recheck
// every pair against the current replay before writing one director record.
export function mergeBatch(world, pairs, options) {
    const patch = { changes: [], edits: { npcs: {}, locations: {} }, pins: {} };
    const used = new Set();
    for (const { kind, target, source, take } of pairs) {
        for (const entry of [target, source]) {
            if (!entry?.id) throw new Error('Choose two current profiles.');
            const current = world[kind].find(row => row.id === entry.id);
            if (!equal(entry, current)) throw new Error('Profiles changed. Review the latest records.');
            if (used.has(entry.id)) throw new Error('Select each profile only once per batch.');
            used.add(entry.id);
        }
        const plan = mergePlan(kind, target, source, options, take);
        if (plan.block || plan.overflow) throw new Error(plan.block || 'Shorten oversized lists or notes before merging.');
        const edits = patch.edits[kind];
        const changes = plan.patch.edits[kind];
        if (Object.keys(changes).some(k => Object.hasOwn(edits, k))
            || Object.keys(plan.patch.pins).some(k => Object.hasOwn(patch.pins, k))) {
            throw new Error('These pairs share an override. Review them separately.');
        }
        Object.assign(edits, changes);
        Object.assign(patch.pins, plan.patch.pins);
        patch.changes.push(...plan.patch.changes);
    }
    return patch;
}
