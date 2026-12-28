import { recordFields, verifiedIdentity } from './identityReview.js';
// Message-scoped identity and development data. Rebuilding a shorter timeline
// never consults later names, relationships or director decisions.
import { nameKey, profileKey, savedKey, hashString } from './text.js';
import { LISTS, profileNames, profileFields, SIMULATION } from './profiles.js';

export const STATES = ['unknown', 'suspected', 'claimed', 'false', 'confirmed'];
export const LIFE_STATES = ['alive', 'missing', 'deceased'];
const aliases = kind => kind === 'locations' ? 'keys' : 'aliases';
const split = value => (value || '').split(',').map(s => s.trim()).filter(Boolean);
const same = (a, b) => profileKey(a) === profileKey(b);
const valid = (x, max = 60) => typeof x === 'string' ? x.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const unique = items => [...new Map(items.filter(Boolean).map(v => [profileKey(v), v])).values()];

export function cleanIdentity(raw) {
    const kind = raw?.kind;
    const status = valid(raw?.status).toLowerCase();
    const from = valid(raw?.from);
    const name = valid(raw?.name);
    if (!['npcs', 'locations'].includes(kind) || !STATES.includes(status) || !profileKey(from)
        || (status !== 'unknown' && !profileKey(name))) return null;
    const people = Array.isArray(raw.knownBy) ? raw.knownBy : split(valid(raw.knownBy, 600));
    return { kind, from, name, status, knownBy: unique(people.map(n => valid(n))).slice(0, 16),
        public: raw.public === true, evidence: valid(raw.evidence, 350) };
}

// The first observation provides a reproducible key for legacy records too.
// Swiping back, reloading and revealing a new name retain that first key.
export function stamp(entry, kind, at, seed = '', roster = []) {
    if (!entry.id) {
        // Existing separate/assign decisions point at the original compact
        // ID. Disambiguate additional spellings introduced on the same turn.
        const key = nameKey(entry.name);
        const base = kind + '-' + hashString(seed + '|' + key).toString(36) + '-' + key;
        entry.id = roster.some(n => n.id === base) ? base + '-' + hashString(profileKey(entry.name)).toString(36) : base;
        entry.firstSeen = at;
    }
    return entry;
}

export function remember(entry, at, field, before, after, reason = '') {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const short = v => valid(Array.isArray(v) ? v.join(' · ') : v, 300);
    const event = { at, field, before: short(before), after: short(after), reason: valid(reason, 250) };
    entry.events = [...(entry.events ?? []), event].slice(-60);
}

export function inheritHistory(target, source) {
    if (!source || source === target) return;
    if (!target.id) target.id = source.id;
    target.firstSeen = Math.min(target.firstSeen ?? Infinity, source.firstSeen ?? Infinity);
    if (source.lastSeen != null) target.lastSeen = Math.max(target.lastSeen ?? -1, source.lastSeen);
    if (source.identity && !target.identity) target.identity = source.identity;
    if (source.privateNames) target.privateNames = [...(target.privateNames ?? []), ...source.privateNames];
    if (source.events) target.events = [...(target.events ?? []), ...source.events].sort((a, b) => a.at - b.at).slice(-60);
    if (source.apart) target.apart = [...new Set([...(target.apart ?? []), ...source.apart])];
    if (source.leads) target.leads = unique([...(target.leads ?? []), ...source.leads]);
}

const eventFields = ['role', 'statusWhere', 'statusFeel', 'want', 'condition', 'lifeState', 'tags', 'knows',
    'wrongBelief', 'secrets', 'memories', 'bonds', 'connection', 'look', 'vibe', 'access', 'traffic', 'layout', 'rules', 'people', 'time'];

function bondParts(line) {
    const split = line.match(/^(.+?)(?:\s+[—–-]\s+|:\s+)(.+)$/);
    return split ? [split[1], split[2]] : [line, ''];
}

export function combineBonds(prior, changes, redirects = new Map()) {
    const byTarget = new Map();
    for (const line of [...(prior ?? []), ...changes]) {
        const [name, description] = bondParts(line);
        const target = redirects.get(profileKey(name)) ?? name;
        byTarget.set(profileKey(target), description ? target + ' — ' + description : target);
    }
    return [...byTarget.values()].slice(-64);
}

export function prepareChanges(entry, patch, at, redirects, locks) {
    if (patch.bonds) patch.bonds = combineBonds(entry.bonds, patch.bonds, redirects);
    for (const key of ['memories', 'secrets']) {
        if (patch[key]) patch[key] = [...new Set([...(entry[key] ?? []), ...patch[key]])].slice(-64);
    }
    for (const field of eventFields) {
        if (Object.hasOwn(patch, field) && !Object.hasOwn(locks ?? {}, field)) remember(entry, at, field, entry[field], patch[field], patch.changeReason);
    }
}

export function separated(a, b) {
    return Boolean(a.apart?.includes(b.id) || b.apart?.includes(a.id));
}

export function suggestions(entry, list, kind) {
    const labels = item => [...profileNames(item), ...(kind === 'locations' ? split(item.keys) : [])];
    const names = new Set(labels(entry).map(profileKey));
    return list.flatMap(other => {
        if (other === entry || separated(entry, other)) return [];
        const shared = labels(other).find(name => names.has(profileKey(name)));
        const shorter = kind === 'npcs' && [entry, other].some(person => {
            const alternate = person === entry ? other : entry;
            const word = person.name.split(/\s+/)[0];
            return word.length >= 3 && word !== person.name && same(word, alternate.name);
        });
        const proposed = entry.leads?.some(name => same(name, other.name)) || other.leads?.some(name => same(name, entry.name));
        if (!proposed && !shared && !shorter) return [];
        return [{ other, reason: proposed ? 'Unconfirmed identity link' : shorter ? 'Possible short name' : 'Shared name · ' + shared }];
    });
}

function candidate(entry, name) {
    entry.leads = unique([...(entry.leads ?? []), name]).slice(-12);
}

export function connectNames(state, kind, entry, previous, at) {
    const map = state.redirects[kind];
    for (const [key, to] of map) if (same(to, previous)) map.set(key, entry.name);
    if (!same(previous, entry.name)) map.set(profileKey(previous), entry.name);
    map.delete(profileKey(entry.name));
    if (kind === 'npcs') {
        for (const person of [...state.world.npcs, ...state.world.locations]) {
            if (person.bonds) person.bonds = combineBonds([], person.bonds, map);
            for (const link of [person.identity, ...(person.privateNames ?? [])]) {
                if (link?.knownBy) link.knownBy = unique(link.knownBy.map(n => map.get(profileKey(n)) ?? n));
            }
        }
    }
    remember(entry, at, 'name', previous, entry.name, entry.identity?.evidence);
}

function alignedLocks(state, kind, oldName, name, manual) {
    const edits = state.edits[kind] ?? {};
    const from = savedKey(oldName, edits);
    const target = savedKey(name, edits);
    const a = from && edits[from], b = target && edits[target];
    const pin = kind === 'npcs' && savedKey(oldName, state.pins, state.world.npcs);
    const nextPin = kind === 'npcs' && savedKey(name, state.pins, state.world.npcs);
    if (!manual && a && b && Object.keys(a).some(k => k !== 'name' && Object.hasOwn(b, k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]))) return false;
    if (!manual && pin && nextPin && state.pins[pin] !== state.pins[nextPin]) return false;
    if (a) {
        const legacy = from !== profileKey(oldName) && !Object.hasOwn(edits, nameKey(name));
        const to = target ?? (legacy ? nameKey(name) : profileKey(name));
        if (from !== to && !target && Object.hasOwn(edits, to)) return false;
        edits[to] = { ...a, ...b, name };
        if (from !== to) delete edits[from];
        const dates = state.editDates?.[kind];
        if (dates?.[from] != null) dates[to] = dates[from];
    }
    if (pin) {
        const to = nextPin ?? profileKey(name);
        if (pin !== to) {
            state.pins[to] ??= state.pins[pin];
            delete state.pins[pin];
        }
    }
    return true;
}

function absorb(target, other, kind, at) {
    inheritHistory(target, other);
    for (const key of [...profileFields(kind), ...SIMULATION]) {
        if (key === 'name' || key === aliases(kind) || other[key] == null) continue;
        if (LISTS.has(key)) target[key] = [...new Set([...(target[key] ?? []), ...other[key]])].slice(0, 64);
        else if (key === 'notes') target[key] = [...new Set([target[key], other[key]].filter(Boolean))].join('\n');
        else if (!target[key]) target[key] = other[key];
        else if (other[key] !== target[key] && !SIMULATION.includes(key)) {
            const newer = other.updatedAt > target.updatedAt;
            remember(target, at, key, newer ? target[key] : other[key], newer ? other[key] : target[key], 'Profiles linked');
            if (newer) target[key] = other[key];
        }
    }
    if (other.aiMajor) target.aiMajor = true;
    if (other.goals) target.goals = true;
    if (other.seen) target.seen = [...new Set([...(target.seen ?? []), ...other.seen])].slice(0, 3);
}

// A model-proposed link needs an excerpt from this reply. Claimed,
// suspected and false names never become automatic redirects.
export function applyIdentity(state, link, at, story, manual = false, reviewMerges = false) {
    const { kind, name, evidence } = link;
    const list = state.world[kind];
    const old = state.redirects[kind].get(profileKey(link.from)) ?? link.from;
    const exact = label => list.find(item => same(item.name, label));
    const possible = list.filter(item => profileNames(item).some(n => same(n, old)));
    let entry = exact(old) ?? (possible.length === 1 ? possible[0] : null);
    const edit = !entry && savedKey(old, state.edits[kind]);
    if (edit) {
        entry = stamp({ name: old }, kind, state.editDates?.[kind]?.[edit] ?? -1, '', list);
        list.push(entry);
    }
    if (!entry || (!manual && possible.length > 1 && !exact(old))) return false;
    const other = exact(name);
    if (other && separated(entry, other)) return false;
    const excerpt = valid(story, 100000);
    const verified = manual || verifiedIdentity(excerpt, evidence, link.from, name);
    const status = link.status === 'confirmed' && !verified ? 'suspected' : link.status;
    if (status !== 'confirmed') {
        if (status === 'suspected' || status === 'claimed') candidate(entry, name);
        if (status === 'false') entry.leads = entry.leads?.filter(n => !same(n, name));
        if (entry.identity?.status !== 'confirmed' || manual) entry.identity = { ...link, status, at };
        remember(entry, at, 'identity', link.from, [status, name].filter(Boolean).join(' · '), evidence);
        return false;
    }
    const collision = list.some(item => item !== entry && item !== other && profileNames(item).some(n => same(n, name)));
    const key = aliases(kind);
    const names = unique([entry.name, link.from, ...split(entry[key]), ...split(other?.[key]), other?.fullName])
        .filter(n => !same(n, name));
    if (!manual && other && other !== entry) {
        const privateProfile = [entry, other].some(n => n.privateNames?.length || (n.identity?.status === 'confirmed' && !n.identity.public));
        const overflow = [...LISTS].some(k => new Set([...(entry[k] ?? []), ...(other[k] ?? [])]).size > 64)
            || [entry.notes, other.notes].filter(Boolean).join('\n').length > 32000;
        const lifeConflict = entry.lifeState && other.lifeState && entry.lifeState !== other.lifeState;
        if (reviewMerges || privateProfile || overflow || lifeConflict) {
            candidate(entry, name);
            return false;
        }
    }
    if ((!manual && collision) || names.length > 64 || !alignedLocks(state, kind, entry.name, name, manual)) {
        candidate(entry, name);
        return false;
    }
    if (other && other !== entry) {
        for (const row of list) {
            if (row.apart?.includes(other.id)) row.apart = row.apart.map(id => id === other.id ? entry.id : id);
        }
        absorb(entry, other, kind, at);
        recordFields(entry, entry, at);
        list.splice(list.indexOf(other), 1);
    }
    const previous = entry.name;
    const prior = entry.identity;
    entry.name = name;
    if (names.length) entry[key] = names.join(', ');
    entry.identity = { ...link, at };
    if (prior?.status === 'confirmed' && same(prior.name, name)) {
        entry.identity.at = prior.at;
        entry.identity.from = prior.from;
        if (!manual) {
            entry.identity.knownBy = unique([...prior.knownBy, ...link.knownBy]);
            entry.identity.public ||= prior.public;
        }
    }
    // Each reveal has its own audience. Publicising one name does not
    // authorise disclosure of every earlier cover identity.
    const restricted = (entry.privateNames ?? []).filter(n => !same(n.name, name));
    if (prior?.status === 'confirmed' && !prior.public && !same(prior.name, name)) {
        restricted.push({ name: prior.name, knownBy: prior.knownBy });
        entry.identity.from = prior.from;
    }
    if (restricted.length) entry.privateNames = restricted;
    else delete entry.privateNames;
    entry.updatedAt = at;
    connectNames(state, kind, entry, previous, at);
    if (same(previous, name)) remember(entry, at, 'identity', prior?.status, 'confirmed', evidence);
    return true;
}

export function relevance(entry, present) {
    if (entry.lifeState === 'deceased') return 'Deceased';
    if (entry.lifeState === 'missing') return 'Missing';
    if (present) return 'Active';
    return entry.major ? 'Recurring' : 'Background';
}

export function identityNote(entry) {
    const link = entry.identity;
    if (!link) return '';
    if (link.status !== 'confirmed') return link.status === 'unknown' ? 'Identity unknown'
        : 'Name ' + link.name + ' is ' + link.status + '. Do not treat it as established.'
            + (link.public ? '' : ' Private to ' + (link.knownBy.join(', ') || 'the subject') + '.');
    const audience = 'Known only to ' + (link.knownBy.join(', ') || 'the subject');
    return link.public ? 'Public reveal. Former name ' + link.from + '.' : audience + '. Others still know this as ' + link.from + '.';
}

// Keep the internal relationship target stable while showing each character
// the name they actually learned. A witness in the scene can use both names.
export function storyView(world) {
    const privateLink = link => link?.status === 'confirmed' && !link.public;
    const restricted = item => privateLink(item.identity) || item.privateNames?.length;
    const links = world.npcs.filter(restricted);
    const places = world.locations.filter(restricted);
    if (!links.length && !places.length) return world;
    const cast = world.scene?.npcs ?? [];
    const known = (link, audience) => link.knownBy.some(witness => audience.some(n => same(n, witness)));
    function concealed(list, viewer) {
        const hidden = new Map();
        for (const item of list) {
            const link = item.identity;
            const former = privateLink(link) ? link.from : item.name;
            for (const secret of [...(item.privateNames ?? []), ...(privateLink(link) ? [link] : [])]) {
                if (!known(secret, cast) || (viewer && !known(secret, viewer))) hidden.set(profileKey(secret.name), former);
            }
        }
        return hidden;
    }
    const people = concealed(links);
    const locations = concealed(places);
    function profile(item, hidden, field) {
        let result = item;
        if (restricted(item)) {
            const former = hidden.get(profileKey(item.name));
            result = { ...item };
            if (former) {
                result.name = former;
                result.fullName = undefined;
                result.identity = undefined;
            }
            if (item.privateNames) result.privateNames = item.privateNames.filter(n => !hidden.has(profileKey(n.name)));
            const allowed = n => !hidden.has(profileKey(n)) && !same(n, result.name);
            result[field] = split(item[field]).filter(allowed).join(', ');
            if (result.fullName && hidden.has(profileKey(result.fullName))) result.fullName = undefined;
            if (result.identity && hidden.has(profileKey(result.identity.from))) result.identity = undefined;
        }
        if (item.bonds && links.length) {
            const unseen = concealed(links, profileNames(item));
            result = { ...result, bonds: combineBonds([], item.bonds, unseen) };
        }
        return result;
    }
    const visible = n => people.get(profileKey(n)) ?? n;
    const place = n => locations.get(profileKey(n)) ?? n;
    const view = { ...world, npcs: world.npcs.map(n => profile(n, people, 'aliases')),
        locations: world.locations.map(n => profile(n, locations, 'keys')) };
    if (world.scene) {
        view.scene = { ...world.scene };
        if (world.scene.npcs) view.scene.npcs = world.scene.npcs.map(visible);
        if (world.scene.location) view.scene.location = place(world.scene.location);
    }
    if (world.hud) {
        view.hud = { ...world.hud };
        if (world.hud.location) view.hud.location = place(world.hud.location);
        if (world.hud.health) view.hud.health = world.hud.health.map(row => ({ ...row, name: visible(row.name) }));
        if (world.hud.cast) view.hud.cast = world.hud.cast.map(row => {
            const [name, description] = bondParts(row);
            return description ? visible(name) + ' — ' + description : visible(name);
        });
    }
    return view;
}
