import { reviewNames, resolveObservation, bindObservations, finishObservations, recordFields } from './identityReview.js';
// Adapted from VOHAD and Momentum Companion world trackers.
import { nameKey, profileKey, savedKey, hashString, isSystemMessage } from './text.js';
import { LISTS, SCALES, SIMULATION, profileFields, profileNames } from './profiles.js';
import { cleanHud, clockTime, hudKeys } from './hudData.js';
import { readVisuals, VISUALS } from './visuals.js';
import { stamp, cleanIdentity, applyIdentity, LIFE_STATES, inheritHistory, connectNames,
    prepareChanges, remember, relevance, combineBonds } from './identity.js';
import { replayMessages } from './replay.js';

export const SCENE_FIELDS = ['chapter', 'region', 'location', 'date', 'time', 'weather', 'npcs'];
const SCENE_LISTS = ['npcs'];
export const ALIFE_FIELDS = ['online', 'offline', 'goals', 'relations', 'factions', 'developments'];
export const NPC_FIELDS = [...profileFields('npcs'), ...SIMULATION];
export const LOCATION_FIELDS = [...profileFields('locations'), ...SIMULATION];
export const NEWS_FIELDS = ['name', 'date', 'type', 'origin', 'involved', 'event', 'effect', 'backstory'];

const MAX_ENTRIES = { npcs: 300, locations: 200, news: 150 };
const FIELD_LENGTH = 600;
const LIST_LENGTH = 8;

const norm = profileKey;

function cleanText(value, max = FIELD_LENGTH) {
    if (value === null || value === undefined || typeof value === 'boolean') return '';
    if (typeof value === 'number' && !Number.isFinite(value)) return '';
    if (Array.isArray(value)) return cleanText(value.map((item) => cleanText(item, max)).filter(Boolean).join('; '), max);
    if (typeof value === 'object') return cleanText(value.name ?? value.text ?? '', max);
    return String(value).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

const EMPTY = /^(none|n\/a|na|nothing|-|—|null|unknown|blank|empty)$/i;

function cleanList(value, commas = false, limit = LIST_LENGTH) {
    const items = Array.isArray(value) ? value
        : value && typeof value === 'object' ? [value]
            : String(value ?? '').split(commas ? /\r?\n|[;,]\s*/ : /\r?\n|;\s*/);
    return items.map((item) => cleanText(cleanText(item, 200).replace(/^\s*[-*•]\s*/, ''), 200))
        .filter((item) => item && !EMPTY.test(item))
        .slice(0, limit);
}

/** Field names as AIs write them, e.g. "A-Life", "color", "NPCs present". */
function fieldKey(raw) {
    const key = nameKey(raw);
    const aliases = {
        alifestatus: 'alife', npcspresent: 'npcs', presentnpcs: 'npcs', npc: 'npcs',
        place: 'location', cast: 'npcs', characters: 'npcs', appearance: 'look',
        nick: 'nickname', title: 'name', kind: 'type', development: 'developments', faction: 'factions',
        relation: 'relations', goal: 'goals',
    };
    return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

/** "major" or "minor" from what an AI or a chat file says, else ''. */
export function cleanTier(value) {
    const text = String(value ?? '').trim().toLowerCase();
    if (/^(major|main|important|recurring|key)/.test(text)) return 'major';
    if (/^(minor|side|background|passing|one[- ]?off)/.test(text)) return 'minor';
    return '';
}

export function createWorld() {
    return { scene: null, alife: null, npcs: [], locations: [], news: [] };
}

// Translate 0.1 records on read. Replaying never rewrites a saved message.
const legacyFields = {
    nickname: 'aliases', physiology: 'look', sociology: 'role', traits: 'tags',
    voice: 'tone', relationships: 'connection', atmosphere: 'vibe', region: 'partOf', landmarks: 'objects',
};
const fieldNames = new Map([...NPC_FIELDS, ...LOCATION_FIELDS, ...NEWS_FIELDS].map(key => [nameKey(key), key]));
const oldNotes = new Set(['psychology', 'irrationality', 'strengths', 'weaknesses', 'backstory']);

// Explicitly combined profiles can hold multiple lists. Keep the smaller
// per-update limit for model output, and retain the union across later edits.
export const MANUAL_LIST_LIMIT = 64;
export const MANUAL_NOTES_LIMIT = 32000;
export function normalizeProfile(kind, raw, options) {
    const item = cleanEntity(raw, kind === 'npcs' ? NPC_FIELDS : LOCATION_FIELDS, false, true);
    if (item && options) {
        for (const field of SIMULATION) if (!options[field]) delete item[field];
    }
    return item;
}

function cleanEntity(raw, fields, replay = false, manual = false) {
    const limit = manual ? MANUAL_LIST_LIMIT : LIST_LENGTH;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const entity = {};
    const notes = [];
    const data = { ...raw.fields, ...raw.lists, ...raw };
    for (const [rawKey, value] of Object.entries(data)) {
        const normalized = fieldKey(rawKey);
        if (fields !== NEWS_FIELDS && oldNotes.has(normalized)) {
            const text = cleanText(value);
            if (text && !EMPTY.test(text)) {
                // Old chats can update each of these fields on separate turns.
                if (replay) entity[normalized] = text;
                else notes.push(normalized + ': ' + text);
            }
            continue;
        }
        let key = fieldNames.get(normalized) || legacyFields[normalized];
        if (fields === LOCATION_FIELDS && key === 'aliases') key = 'keys';
        if (!fields.includes(key)) continue;
        if (LISTS.has(key)) {
            const list = Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/);
            const items = list.map(item => cleanText(item).replace(/^[-*•]\s+/, ''))
                .filter(item => item && !EMPTY.test(item)).slice(0, limit);
            if (items.length) entity[key] = items;
        } else if (key === 'aliases' || key === 'keys') {
            const words = cleanList(value, true, limit);
            if (words.length) entity[key] = words.join(', ');
        } else if (SIMULATION.includes(key) && value === null) {
            entity[key] = null; // Explicitly resolved, unlike an omitted field.
        } else if (key === 'lifeState') {
            const state = cleanText(value).toLowerCase();
            if (LIFE_STATES.includes(state)) entity.lifeState = state;
        } else if (key === 'scale') {
            const scale = cleanText(value).toLowerCase();
            if (SCALES.includes(scale)) entity.scale = scale;
        } else {
            const text = cleanText(value, key === 'name' ? 60 : key === 'notes' ? (manual ? MANUAL_NOTES_LIMIT : 4000) : FIELD_LENGTH);
            if (text && !EMPTY.test(text)) entity[key] = text;
        }
    }
    if (notes.length) entity.notes = [entity.notes, ...notes].filter(Boolean).join(' · ');
    if (!manual && fields !== NEWS_FIELDS && raw.changeReason) entity.changeReason = cleanText(raw.changeReason, 250);
    if (fields === NPC_FIELDS) {
        // The tracker AI's word on how much the NPC matters (see rankNpcs).
        const word = Object.entries(raw).find(([key]) => ['tier', 'importance', 'rank'].includes(nameKey(key)))?.[1];
        const tier = cleanTier(word);
        if (tier) entity.tier = tier;
    }
    return norm(entity.name) ? entity : null;
}

export function cleanScene(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const scene = {};
    for (const [rawKey, value] of Object.entries(raw)) {
        const key = fieldKey(rawKey);
        if (!SCENE_FIELDS.includes(key)) continue;
        if (SCENE_LISTS.includes(key)) {
            scene[key] = cleanList(value, key === 'npcs');
        } else {
            const text = cleanText(value, 120);
            if (text && !EMPTY.test(text)) scene[key] = text;
        }
    }
    return Object.keys(scene).length ? scene : null;
}

function cleanAlife(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const alife = {};
    for (const [rawKey, value] of Object.entries(raw)) {
        const key = fieldKey(rawKey);
        if (ALIFE_FIELDS.includes(key)) alife[key] = cleanList(value);
    }
    return Object.keys(alife).length ? alife : null;
}

function asArray(value) {
    if (Array.isArray(value)) return value;
    return value && typeof value === 'object' ? [value] : [];
}

export function triggers(entry) {
    return [...new Set([...profileNames(entry), ...(entry.keys ?? '').split(',').map(key => key.trim()).filter(Boolean)])];
}

export function ignored(kind, entry, options) {
    const names = options.ignored?.[kind];
    return Array.isArray(names) && names.length && triggers(entry).some(name => names.some(item => norm(item) === norm(name)));
}

/** Turns any AI-shaped update into the one shape the trackers use. */
export function normalizeUpdate(raw, options = {}, replay = false) {
    if (!raw || typeof raw !== 'object') return null;
    const pick = (...keys) => raw[Object.keys(raw).find((k) => keys.includes(nameKey(k)))];
    if (options.hudOnly) {
        const hud = cleanHud(pick('hud'), options);
        return hud ? { hud } : null;
    }
    const update = {
        scene: cleanScene(pick('scene')),
        alife: options.alife ? cleanAlife(pick('alife', 'world', 'alifesheet')) : null,
        npcs: asArray(pick('npcs', 'npc', 'characters', 'side', 'sidecharacters')).map((e) => cleanEntity(e, NPC_FIELDS, replay)).filter(Boolean),
        locations: asArray(pick('locations', 'location', 'places')).map((e) => cleanEntity(e, LOCATION_FIELDS, replay)).filter(Boolean),
        news: options.news ? asArray(pick('news', 'rumours', 'rumors')).map((e) => cleanEntity(e, NEWS_FIELDS)).filter(Boolean) : [],
    };
    for (const kind of ['npcs', 'locations']) {
        update[kind] = update[kind].filter(entry => {
            if (!replay && ignored(kind, entry, options)) return false;
            const hadSimulation = SIMULATION.some(key => Object.hasOwn(entry, key));
            for (const key of SIMULATION) if (!options[key]) delete entry[key];
            return !hadSimulation || Object.keys(entry).length > 1;
        });
    }
    const links = asArray(pick('identities')).slice(0, 12).map(cleanIdentity).filter(link => link &&
        !ignored(link.kind, { name: link.from }, options) && !ignored(link.kind, { name: link.name }, options));
    if (links.length) update.identities = links;
    if (replay && raw.identityVersion === 1) {
        update.identityVersion = 1;
        if (raw.reviewMerges === true) update.reviewMerges = true;
    }
    const snapshot = pick('hud');
    const time = clockTime(snapshot?.time) || clockTime(update.scene?.time);
    if (time && update.scene?.time) update.scene.time = time;
    // A scene clock can fill a missing time field, but must not disguise
    // the complete omission of a requested multi-tool report.
    const useTime = time && (snapshot || hudKeys(options).length === 1);
    const hud = cleanHud(useTime ? { ...snapshot, time } : snapshot, options);
    if (hud) update.hud = hud;
    const empty = !links.length && !hud && !update.scene && !update.alife && !update.npcs.length && !update.locations.length && !update.news.length;
    return empty ? null : update;
}

// Titles that start many names: "Lady" alone must never stand for "Lady Lunchroom".
export const NAME_TITLES = new Set(['the', 'a', 'an', 'old', 'big', 'little', 'young', 'lady', 'lord', 'sir', 'dame', 'mr', 'mrs', 'ms', 'miss', 'mister', 'madam', 'dr', 'doctor', 'professor', 'prof', 'king', 'queen', 'prince', 'princess', 'captain', 'general', 'officer', 'guard', 'saint', 'st', 'uncle', 'aunt', 'grandma', 'grandpa',
    // Words that start sentences, so a name beginning with one is never matched on it alone.
    'you', 'and', 'but', 'her', 'his', 'its', 'not', 'now', 'yes', 'why', 'how', 'who', 'all', 'one', 'two', 'our', 'new', 'red', 'mad', 'sad', 'shy']);

/** "Jimble" for "Jimble Pebblesworth": the first word of a longer name, when it can stand alone. */
export function shortName(name) {
    const words = String(name ?? '').trim().split(/\s+/);
    if (words.length < 2 || /^#?\d+$/.test(words.at(-1))) return '';
    const first = words[0].replace(/[^\p{L}\p{N}'-]/gu, '');
    return first.length >= 3 && !NAME_TITLES.has(first.toLowerCase()) ? first : '';
}

const isOneWord = (name) => !/\s/.test(String(name ?? '').trim());

// Name keys per entity, worked out again only when its name or nickname changes (replays are hot).
const keyCache = new WeakMap();

function entityKeys(entity) {
    const cached = keyCache.get(entity);
    if (cached && cached.name === entity.name && cached.aliases === entity.aliases && cached.fullName === entity.fullName) return cached;
    const keys = { name: entity.name, aliases: entity.aliases, fullName: entity.fullName, full: norm(entity.name), other: profileNames(entity).slice(1).map(norm).filter(Boolean), short: norm(shortName(entity.name)) };
    keyCache.set(entity, keys);
    return keys;
}

function findEntity(list, entity) {
    // The same name first, so a nickname that matches another entry never renames it into a duplicate.
    const name = norm(entity.name);
    const exact = name && list.find((item) => entityKeys(item).full === name);
    if (exact) return exact;
    const other = entityKeys(entity).other;
    const matches = list.filter((item) => {
        const keys = entityKeys(item);
        return keys.other.includes(name) || other.includes(keys.full);
    });
    return matches.length === 1 ? matches[0] : null;
}

/**
 * The same NPC under a shorter or longer name: "Jimble" and "Jimble Pebblesworth". Only when
 * exactly one NPC fits, so two Jimbles are never merged.
 */
function findByShortName(list, entity) {
    if (isOneWord(entity.name)) {
        const key = norm(entity.name);
        const matches = list.filter((item) => entityKeys(item).short === key);
        return matches.length === 1 ? { found: matches[0], keepName: true } : null;
    }
    const short = norm(shortName(entity.name));
    if (!short) return null;
    const matches = list.filter((item) => entityKeys(item).full === short && isOneWord(item.name));
    const longer = list.filter((item) => entityKeys(item).short === short);
    return matches.length === 1 && !longer.length ? { found: matches[0], keepName: false } : null;
}

/** Drops the oldest entries over `max`, but never a protected one (major NPCs). */
function prune(list, max, protect) {
    let over = list.length - max;
    for (let i = 0; i < list.length && over > 0;) {
        if (protect?.(list[i])) {
            i++;
            continue;
        }
        list.splice(i, 1);
        over--;
    }
    // Everything left is protected: the oldest go after all.
    if (list.length > max) list.splice(0, list.length - max);
}

function mergeEntities(list, entries, max, at, { shortNames = false, protect = null, kind, seed, redirects, strict, edits, editDates, inactiveSince } = {}) {
    for (const data of entries) {
        const entry = { ...data };
        const label = norm(entry.name);
        const exact = list.find(item => entityKeys(item).full === label);
        const matches = shortNames && !exact ? list.filter(item => entityKeys(item).other.includes(label)) : [];
        // A bare shared nickname must neither choose a person nor create a third.
        if (matches.length > 1) continue;
        const found = exact ?? (strict ? matches[0] : findEntity(list, entry));
        if (found) {
            recordFields(found, entry, at);
            if (kind) prepareChanges(found, entry, at, redirects, edits?.[overrideKey(found, edits)]);
            delete entry.changeReason;
            if (kind === 'locations' && found.identity?.status === 'confirmed' && entry.keys) {
                entry.keys = [...new Set([...(found.keys ?? '').split(', '), ...entry.keys.split(', ')])].filter(Boolean).slice(0, 64).join(', ');
            }
            const aliases = [found.aliases, entry.aliases].filter(Boolean).flatMap(value => value.split(', '));
            // A reply using only an alias must not replace the canonical name.
            const name = entityKeys(found).other.includes(norm(entry.name)) ? found.name : entry.name;
            Object.assign(found, entry, { name, updatedAt: at });
            if (aliases.length) found.aliases = [...new Set(aliases)].slice(0, MANUAL_LIST_LIMIT).join(', ');
            continue;
        }
        const alias = shortNames && !strict ? findByShortName(list, entry) : null;
        if (alias) {
            const { found: known, keepName } = alias;
            const oldName = known.name;
            recordFields(known, entry, at);
            prepareChanges(known, entry, at, redirects, edits?.[overrideKey(known, edits)]);
            delete entry.changeReason;
            const { name, ...rest } = entry;
            Object.assign(known, rest, { updatedAt: at });
            if (keepName) {
                // "Jimble" arrived for "Jimble Pebblesworth": keep the full name.
                known.aliases = [...new Set([name, ...(known.aliases?.split(', ') ?? [])])].join(', ');
            } else {
                // "Jimble Pebblesworth" arrived for "Jimble": take the full name.
                known.name = name;
                known.aliases = [...new Set([oldName, ...(known.aliases?.split(', ') ?? [])])].join(', ');
            }
            continue;
        }
        if (kind) {
            const edit = savedKey(entry.name, edits);
            const manualDate = edit ? (editDates?.[edit] ?? -1) : at;
            if (manualDate < at) stamp(entry, kind, manualDate, '', list);
            else stamp(entry, kind, at, seed, list);
            if (entry.bonds) entry.bonds = combineBonds([], entry.bonds, redirects);
        }
        delete entry.changeReason;
        list.push({ ...entry, updatedAt: at });
    }
    // Keep archived profiles searchable. The active profile cap still applies.
    if (list.length > max) {
        if (kind === 'npcs' && inactiveSince != null) {
            for (const item of list) {
                if (item.archiveOverride == null && !protect(item) && Math.max(item.updatedAt ?? -1, item.lastSeen ?? -1) < inactiveSince) {
                    item.archived = true;
                }
            }
        }
        const archived = list.filter(item => item.archived);
        if (archived.length) {
            const live = list.filter(item => !item.archived);
            prune(live, max, protect);
            list.splice(0, list.length, ...live, ...archived);
        } else prune(list, max, protect);
    }
}

// ---------- NPC tiers: major (recurring, story-relevant) and minor (met in passing) ----------

const MAJOR_SCENES = 3;
const MAX_PENDING = 300;

/** How many NPCs share each first word, so a shared one ("Jimble" for two Jimbles) is never a label. */
function shortCounts(list) {
    const counts = new Map();
    for (const npc of list) {
        const { short } = entityKeys(npc);
        if (short) counts.set(short, (counts.get(short) ?? 0) + 1);
    }
    return counts;
}

/** The keys an NPC answers to: name, nickname and, when no other NPC shares it, the first word. */
function npcLabels(npc, counts) {
    const { full, other, short } = entityKeys(npc);
    const labels = [full, ...other];
    if (short && !labels.includes(short) && counts.get(short) === 1) labels.push(short);
    return labels;
}

/** label → NPC for the whole list. Full names win over nicknames and first words. */
export function labelIndex(list) {
    const counts = shortCounts(list);
    const index = new Map();
    for (const npc of list) {
        const { full } = entityKeys(npc);
        if (full && !index.has(full)) index.set(full, npc);
    }
    const canonical = new Set(index.keys());
    for (const npc of list) {
        for (const label of npcLabels(npc, counts)) {
            if (canonical.has(label)) continue;
            if (index.has(label) && index.get(label) !== npc) index.set(label, null);
            else index.set(label, npc);
        }
    }
    return { index, counts };
}

/** "Jimble & Bram — rivals now" → ["Jimble", "Bram"]: who an A-Life goal or relation is about. */
export function alifeSubjects(entry) {
    const head = String(entry ?? '').split(/\s+[—–-]\s+|:\s/)[0];
    return head.split(/\s*(?:,|&|\/|\+|\band\b|\bwith\b|\bvs\.?)\s*/i).map((name) => name.trim()).filter((name) => name.length >= 2 && name.length <= 60);
}

/** Evidence kept while replaying, for names that have no NPC sheet yet. */
function pendingFor(world) {
    world.pending ??= new Map();
    return world.pending;
}

function notePending(world, label, mark) {
    const pending = pendingFor(world);
    const entry = pending.get(label) ?? { seen: [], goals: false };
    pending.delete(label);
    if (mark.seen && !entry.seen.includes(mark.seen) && entry.seen.length < MAJOR_SCENES) entry.seen.push(mark.seen);
    if (mark.goals) entry.goals = true;
    pending.set(label, entry);
    if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value);
}

function addSeen(npc, key) {
    npc.seen ??= [];
    if (!npc.seen.includes(key) && npc.seen.length < MAJOR_SCENES) npc.seen.push(key);
}

/** Records the evidence an update gives: scenes an NPC was in, A-Life threads, the AI's word. */
function noteEvidence(world, update) {
    const threads = [...(update.alife?.goals ?? []), ...(update.alife?.relations ?? [])];
    if (!update.npcs?.length && !update.scene?.npcs?.length && !threads.length) return;
    const { index, counts } = labelIndex(world.npcs);
    for (const entry of update.npcs ?? []) {
        const npc = profileNames(entry).map(name => index.get(norm(name))).find(Boolean);
        if (!npc) continue;
        // The AI's "major" sticks: a later "minor" never demotes the NPC.
        if (entry.tier === 'major') npc.aiMajor = true;
        const pending = world.pending;
        if (!pending?.size) continue;
        for (const label of npcLabels(npc, counts)) {
            const found = pending.get(label);
            if (!found) continue;
            for (const key of found.seen) addSeen(npc, key);
            if (found.goals) npc.goals = true;
            pending.delete(label);
        }
    }
    const scene = world.scene;
    const where = scene?.location || scene?.region;
    if (update.scene?.npcs?.length && (where || scene?.date || scene?.chapter)) {
        const key = norm(`${where ?? ''}|${scene.date ?? ''}|${scene.chapter ?? ''}`);
        for (const name of update.scene.npcs) {
            const label = norm(name);
            const npc = label && index.get(label);
            if (npc) addSeen(npc, key);
            else if (label) notePending(world, label, { seen: key });
        }
    }
    for (const name of threads.flatMap(alifeSubjects)) {
        const label = norm(name);
        const npc = label && index.get(label);
        if (npc) npc.goals = true;
        else if (label) notePending(world, label, { goals: true });
    }
}

// Pins and edits can predate the first use of a character's full name.
export function overrideKey(entry, rows = {}, roster) {
    for (const name of profileNames(entry)) {
        const key = savedKey(name, rows, roster);
        if (key) return key;
    }
}

function observationLocks(edits) {
    return target => {
        const key = overrideKey(target, edits);
        return key ? Object.keys(edits[key]).filter(k => k !== 'name') : [];
    };
}

function majorWhy(npc, { pins = {} } = {}, roster) {
    const pin = overrideKey(npc, pins, roster);
    if (pin) return pins[pin] === 'major' ? 'pinned' : '';
    if ((npc.seen?.length ?? 0) >= MAJOR_SCENES) return 'recurring';
    if (npc.goals) return 'story thread';
    if (npc.aiMajor || npc.tier === 'major') return 'story AI';
    return '';
}

/** Sets `major` and `majorWhy` on every NPC (mutates them). */
export function rankNpcs(world, names = {}) {
    for (const npc of world.npcs) {
        const why = majorWhy(npc, names, world.npcs);
        npc.major = Boolean(why);
        npc.majorWhy = why;
    }
    return world;
}

/** Applies one update to the world (mutates it). Given fields replace old ones; NPCs, places and news merge by name. */
export function applyUpdate(world, update, at = 0, names = null) {
    if (!update) return world;
    if (update.identityVersion === 1 && update.npcs?.length) {
        update = { ...update, npcs: reviewNames(world, update.npcs, at, {
            shortName, aliases: n => profileNames(n).slice(1), hash: hashString, origin: names?.seed,
            source: names?.source,
        }) };
    }
    if (update.hud) world.hud = update.hud;
    if (update.scene) world.scene = update.scene;
    if (update.alife) world.alife = update.alife;
    // At the cap, minor NPCs go first: a major one is never dropped for a newcomer.
    const protect = (npc) => Boolean(majorWhy(npc, names ?? {}, world.npcs));
    const common = { seed: names?.seed, strict: update.identityVersion === 1 };
    mergeEntities(world.npcs, update.npcs ?? [], MAX_ENTRIES.npcs, at,
        { ...common, kind: 'npcs', shortNames: true, protect, redirects: names?.redirects?.npcs,
            edits: names?.edits?.npcs, editDates: names?.editDates?.npcs, inactiveSince: names?.inactiveSince });
    noteEvidence(world, update);
    mergeEntities(world.locations, update.locations ?? [], MAX_ENTRIES.locations, at, { ...common, kind: 'locations',
        edits: names?.edits?.locations, editDates: names?.editDates?.locations });
    if (update.scene?.npcs?.length) {
        const { index } = labelIndex(world.npcs);
        for (const name of update.scene.npcs) {
            const npc = index.get(norm(name));
            if (npc) npc.lastSeen = at;
        }
    }
    if (update.scene?.location) {
        const place = world.locations.find(loc => norm(loc.name) === norm(update.scene.location));
        if (place) place.lastSeen = at;
    }
    mergeEntities(world.news, update.news ?? [], MAX_ENTRIES.news, at);
    return world;
}

// ---------- reading what AIs write ----------

/**
 * Reads one JSON object starting at `start`, repairing what models get wrong: raw line breaks
 * inside strings, // comments, and replies cut off by the token limit (the unfinished part is
 * dropped and the brackets are closed).
 * @returns {{text: string, complete: boolean}[]} candidates to try, best first
 */
function scanJson(source, start) {
    let out = '';
    const stack = [];
    const cuts = [];
    let inString = false;
    let escaped = false;
    const closers = (list) => list.slice().reverse().join('');
    for (let i = start; i < source.length; i++) {
        const c = source[i];
        if (inString) {
            if (escaped) { out += c; escaped = false; continue; }
            if (c === '\\') { out += c; escaped = true; continue; }
            if (c === '"') { inString = false; out += c; continue; }
            if (c === '\n') { out += '\\n'; continue; }
            if (c === '\r') continue;
            if (c === '\t') { out += '\\t'; continue; }
            out += c;
            continue;
        }
        if (c === '"' || c === '“' || c === '”') { inString = true; out += '"'; continue; }
        if (c === '/' && source[i + 1] === '/') {
            while (i < source.length && source[i] !== '\n') i++;
            continue;
        }
        if (c === '{' || c === '[') { stack.push(c === '{' ? '}' : ']'); out += c; continue; }
        if (c === '}' || c === ']') {
            if (stack[stack.length - 1] !== c) return [];
            stack.pop();
            out += c;
            if (!stack.length) return [{ text: out, complete: true, end: i + 1 }];
            continue;
        }
        if (c === ',') cuts.push({ at: out.length, stack: stack.slice() });
        out += c;
    }
    // Cut off: close everything as it stands, then try again from each earlier comma.
    const candidates = [{ text: out + (inString ? '"' : '') + closers(stack), complete: false }];
    for (let n = cuts.length - 1; n >= 0 && candidates.length < 40; n--) {
        candidates.push({ text: out.slice(0, cuts[n].at) + closers(cuts[n].stack), complete: false });
    }
    return candidates;
}

function tryParse(text) {
    const fixed = text.replace(/[‘’]/g, '\'').replace(/,\s*([}\]])/g, '$1');
    for (const attempt of [text, fixed]) {
        try {
            const value = JSON.parse(attempt);
            if (value && typeof value === 'object' && !Array.isArray(value)) return value;
        } catch { /* try the next form */ }
    }
    return null;
}

/**
 * Pulls the tracker update out of an AI reply (thinking, code fences, chatter, broken or
 * cut-off JSON allowed).
 * @returns {{update: object|null, truncated: boolean, hadJson: boolean}}
 */
export function readTrackerReply(text, options) {
    const body = String(text ?? '')
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/^[\s\S]*<\/think(?:ing)?>/i, '')
        .replace(/<think(?:ing)?>[\s\S]*$/i, '')
        .replace(/```(?:json)?/gi, '');
    const keys = hudKeys(options);
    const visual = keys.some(key => VISUALS.includes(key));
    if (visual && options.hudOnly && keys.every(key => VISUALS.includes(key)) && /^\s*<div\b/i.test(body)) {
        const update = normalizeUpdate({ hud: readVisuals(body, keys) }, options);
        return { update, truncated: !body.trim().endsWith('</div>'), hadJson: false };
    }
    let hadJson = false;
    let from = body.indexOf('{');
    for (let tries = 0; from >= 0 && tries < 20; tries++) {
        for (const candidate of scanJson(body, from)) {
            hadJson = true;
            const parsed = tryParse(candidate.text);
            let unfinished = false;
            if (parsed && visual && candidate.complete) {
                const tail = body.slice(candidate.end).trim();
                const extra = readVisuals(tail, keys);
                if (Object.keys(extra).length) parsed.hud = { ...parsed.hud, ...extra };
                // A cut-off drawing must not replace a complete earlier observation.
                unfinished = /<div\b/i.test(tail) && !/<\/div>\s*$/i.test(tail);
            }
            const update = parsed && normalizeUpdate(parsed, options);
            if (!options?.hudOnly && candidate.complete && !unfinished && !update && Array.isArray(parsed?.npcs) && !parsed.npcs.length
                && Array.isArray(parsed.locations) && !parsed.locations.length) {
                return { update: createWorld(), truncated: false, hadJson };
            }
            if (update) return { update, truncated: !candidate.complete || unfinished, hadJson };
        }
        from = body.indexOf('{', from + 1);
    }
    return { update: null, truncated: false, hadJson };
}

// A swipe's own extras are authoritative, including after deleting an earlier
// swipe. Older messages may only have the live extra. Never borrow another
// swipe's record just because its text happens to be identical.
export function activeRecord(message, key) {
    const id = message?.swipe_id;
    const own = message?.swipe_info?.[id]?.extra?.[key];
    if (own) return own;
    const live = message?.extra?.[key];
    return live?.swipe == null || live.swipe === id ? live : undefined;
}

// Keep standalone reports separate. A manual HUD refresh on an existing
// message must never overwrite its character, location or simulation record.
function savedHud(message, options) {
    const report = activeRecord(message, 'wbu_hud');
    const full = activeRecord(message, 'wbu_codex');
    if (!report && !full?.update?.hud) return undefined;
    const hash = hashString(message.mes ?? '');
    const regular = full?.hash === hash ? full.update?.hud : undefined;
    const standalone = report?.hash === hash ? report.update?.hud : undefined;
    const latest = standalone && (!regular || report.at >= (full.at ?? 0)) ? standalone : regular;
    return cleanHud(latest, options);
}

export function storedUpdate(message, options = {}) {
    if (options.hudOnly) {
        const hud = savedHud(message, options);
        return hud ? { hud } : null;
    }
    const saved = activeRecord(message, 'wbu_codex');
    if (!saved || saved.hash !== hashString(message.mes ?? '')) return null;
    return saved.update ?? null;
}

export function makeStored(message, update) {
    return { hash: hashString(message?.mes ?? ''), update, at: Date.now(), swipe: message?.swipe_id };
}

// Director changes are per-entry replacements. A null value explicitly
// releases an earlier pin or override, including a pre-0.6 chat-wide one.
export function applyDirector(state, changes, index) {
    if (!changes) return;
    function apply(rows, patch) {
        for (const [key, value] of Object.entries(patch ?? {})) {
            if (!key || profileKey(key) !== key) continue;
            if (value === null) delete rows[key];
            else rows[key] = value;
        }
    }
    apply(state.pins, changes.pins);
    for (const kind of ['npcs', 'locations']) {
        if (!changes.edits?.[kind]) continue;
        state.edits[kind] ??= {};
        apply(state.edits[kind], changes.edits[kind]);
        if (index == null) continue;
        for (const [key, row] of Object.entries(changes.edits[kind])) {
            if (!key || profileKey(key) !== key) continue;
            if (row) state.editDates[kind][key] ??= index;
            else delete state.editDates[kind][key];
        }
    }
}

// Replay one-time corrections *after* the AI observation on this message.
// Persistent field locks are applied separately in finish(), so they always win.
function applyChanges(state, changes, options, index) {
    if (!Array.isArray(changes)) return;
    const { world } = state;
    for (const change of changes) {
        if (!change) continue;
        const { kind, name, field, value, from, combined } = change;
        if (options.hudOnly && kind !== 'hud') continue;
        if (field === '$overrides') {
            applyDirector(state, change.overrides, index);
            continue;
        }
        const section = { scene: SCENE_FIELDS, alife: ALIFE_FIELDS, hud: null };
        if (Object.hasOwn(section, kind)) {
            if (kind !== 'hud' && !section[kind].includes(field)) continue;
            const data = { ...world[kind], [field]: value };
            if (value == null) delete data[field];
            const clean = normalizeUpdate({ [kind]: data }, options)?.[kind];
            if (clean) world[kind] = clean;
            else if (kind === 'hud') delete world.hud;
            else world[kind] = null;
            continue;
        }
        if (!['npcs', 'locations', 'news'].includes(kind) || !norm(name)) continue;
        if (kind === 'news' && !options.news) continue;
        const list = world[kind];
        let entry = findEntity(list, { name });
        if (field === '$observation' && kind === 'npcs' && value) {
            resolveObservation(world, value, (row, create) => {
                if (create) list.push(stamp({ ...row, updatedAt: index }, kind, index, '', list));
                else applyUpdate(world, { npcs: [row], identityVersion: 1 }, index, state);
            }, observationLocks(state.edits.npcs));
            continue;
        }
        if (entry && typeof field === 'string' && !field.startsWith('$')) recordFields(entry, { [field]: value }, index);
        if (field === '$identity' && kind !== 'news') {
            const link = cleanIdentity({ ...value, kind, from: name });
            if (link) applyIdentity(state, link, index, '', true);
            canonicalScene(world.scene, state.redirects);
            continue;
        }
        if (['$archive', '$separate'].includes(field) && kind !== 'news') {
            const edit = !entry && savedKey(name, state.edits[kind]);
            if (edit) {
                entry = stamp({ name }, kind, state.editDates[kind][edit] ?? -1, '', list);
                list.push(entry);
            }
            if (!entry) continue;
            if (field === '$archive') {
                entry.archiveOverride = value === true;
                entry.archived = value === true;
            } else if (typeof value === 'string' && value.length < 160) {
                entry.apart = [...new Set([...(entry.apart ?? []), value])];
            }
            continue;
        }
        if (from && combined && kind !== 'news') {
            const fields = normalizeProfile(kind, combined, options);
            if (!fields) continue;
            const source = list.find(item => norm(item.name) === norm(from));
            // Legacy and pre-chat merges are complete snapshots. New timeline
            // merges must still have both original profiles, including ones
            // that only exist as director edits until finish().
            if (index >= 0 && change.sourceId && change.targetId) {
                const current = (label, item) => {
                    if (item) return norm(item.name) === norm(label) ? item : null;
                    const key = savedKey(label, state.edits[kind]);
                    if (key) return stamp({ name: label }, kind, state.editDates[kind][key] ?? -1, '', list);
                };
                const original = current(name, entry);
                if (original?.id !== change.targetId || current(from, source)?.id !== change.sourceId) {
                    (world.suspendedMerges ??= []).push({ at: index, from, name });
                    continue;
                }
                if (!entry) list.push(entry = original);
                applyDirector(state, change.overrides, index);
            }
            if (source) {
                for (const row of list) {
                    if (entry && row.apart?.includes(source.id)) row.apart = row.apart.map(id => id === source.id ? entry.id : id);
                }
                list.splice(list.indexOf(source), 1);
            }
            if (!entry || entry === source) list.push(entry = {});
            inheritHistory(entry, source);
            const seen = [...new Set([...(entry.seen ?? []), ...(source?.seen ?? [])])];
            if (seen.length) entry.seen = seen.slice(0, MAJOR_SCENES);
            if (source?.aiMajor) entry.aiMajor = true;
            if (source?.goals) entry.goals = true;
            // A system may have been hidden when this merge was confirmed.
            for (const key of SIMULATION) {
                if (options[key] && !entry[key] && source?.[key]) entry[key] = source[key];
            }
            recordFields(entry, fields, index);
            Object.assign(entry, fields, { updatedAt: index });
            stamp(entry, kind, index, '', list);
            connectNames(state, kind, entry, from, index);
            const aliases = kind === 'npcs' ? 'aliases' : 'keys';
            const redirects = state.redirects[kind];
            for (const [key, target] of redirects) if (norm(target) === norm(from)) redirects.set(key, fields.name);
            for (const key of [from, ...(fields[aliases] ?? '').split(', ')]) {
                if (norm(key) && !list.some(item => norm(item.name) === norm(key))) redirects.set(norm(key), fields.name);
            }
            canonicalScene(world.scene, state.redirects);
            continue;
        }
        if (field === '$entry') {
            if (value == null) {
                if (entry) list.splice(list.indexOf(entry), 1);
            } else {
                const item = kind === 'news' ? cleanEntity(value, NEWS_FIELDS) : normalizeProfile(kind, value, options);
                if (item && !entry) {
                    if (kind !== 'news') stamp(item, kind, index, '', list);
                    list.push({ ...item, updatedAt: index });
                }
            }
            continue;
        }
        if (kind === 'npcs' && field === 'tier' && entry) {
            const tier = cleanTier(value);
            if (tier) entry.tier = tier;
            else delete entry.tier;
            entry.aiMajor = tier === 'major';
            continue;
        }
        const allowed = kind === 'npcs' ? NPC_FIELDS : kind === 'locations' ? LOCATION_FIELDS : NEWS_FIELDS;
        if (!allowed.includes(field) || (SIMULATION.includes(field) && !options[field])) continue;
        if (value == null) {
            if (entry && field !== 'name') {
                if (kind !== 'news') remember(entry, index, field, entry[field], null, 'Director correction');
                delete entry[field];
            }
        } else {
            const data = { name, [field]: value };
            const item = kind === 'news' ? cleanEntity(data, NEWS_FIELDS) : normalizeProfile(kind, data, options);
            if (!item?.[field]) continue;
            if (!entry) list.push(entry = { name: item.name, updatedAt: index });
            if (kind !== 'news') {
                stamp(entry, kind, index, '', list);
                remember(entry, index, field, entry[field], item[field], 'Director correction');
            }
            entry[field] = item[field];
        }
    }
}

function canonicalScene(scene, redirects) {
    if (scene?.npcs) scene.npcs = [...new Set(scene.npcs.map(name => redirects.npcs.get(norm(name)) ?? name))];
    if (scene?.location) scene.location = redirects.locations.get(norm(scene.location)) ?? scene.location;
}

function redirect(update, redirects) {
    if (!update) return;
    canonicalScene(update.scene, redirects);
    for (const kind of ['npcs', 'locations']) {
        for (const item of update[kind]) item.name = redirects[kind].get(norm(item.name)) ?? item.name;
    }
}

function resolveIdentities(state, update, at, story, seed) {
    for (const report of update.identities) {
        // Never resolve two competing confirmations by array order.
        const disputed = report.status === 'confirmed' && update.identities.some(other => {
            if (other.kind !== report.kind || other === report) return false;
            const labels = [norm(report.from), norm(report.name)];
            const a = norm(other.from), b = norm(other.name);
            if (a === labels[0] && b === labels[1]) return other.status !== 'confirmed';
            return other.status === 'confirmed' && (labels.includes(a) || labels.includes(b));
        });
        const link = disputed ? { ...report, status: 'suspected' } : report;
        const { kind, from, name } = link;
        const list = state.world[kind];
        const incoming = update[kind];
        const matches = item => norm(item.name) === norm(from);
        // First introduction and reveal can share one message.
        const shortOwners = kind === 'npcs' && [...list, ...incoming].some(row => norm(shortName(row.name)) === norm(from));
        if (!shortOwners && incoming.some(matches) && !list.some(matches) && !savedKey(from, state.edits[kind])
            && !state.redirects[kind].has(norm(from)) && !list.some(item => entityKeys(item).other.includes(norm(from)))) {
            list.push(stamp({ name: from }, kind, at, seed, list));
        }
        if (applyIdentity(state, link, at, story, false, update.reviewMerges) || !name) continue;
        // Inconsistent model output can contain the proposed name twice.
        // Do not let a second field silently turn a claim into an alias.
        const existing = list.some(row => norm(row.name) === norm(name));
        if (!existing && norm(from) !== norm(name) && list.some(matches)) {
            update[kind] = incoming.filter(row => norm(row.name) !== norm(name));
        }
        for (const row of update[kind]) {
            if (!matches(row)) continue;
            if (norm(row.fullName) === norm(name)) delete row.fullName;
            const key = kind === 'npcs' ? 'aliases' : 'keys';
            if (row[key]) {
                row[key] = row[key].split(', ').filter(n => norm(n) !== norm(name)).join(', ');
                if (!row[key]) delete row[key];
            }
        }
    }
}

export function replayWorld(chat, { end = chat.length - 1, cache, options = {}, pins = {}, edits = {}, skipStoredAt = -1, skipDirectorAt = -1 } = {}) {
    return replayMessages(chat, Math.min(end, chat.length - 1), {
        cache,
        settings: { options, pins, edits },
        metadata(message, index, prior) {
            const hud = index === skipStoredAt ? null : activeRecord(message, 'wbu_hud');
            const codex = index === skipStoredAt ? null : activeRecord(message, 'wbu_codex');
            const manual = index === skipDirectorAt ? null : activeRecord(message, 'wbu_director');
            // Tracker writes replace entire records. Avoid serializing every
            // profile in the chat again on each render or generation.
            const origin = JSON.stringify([message?.send_date, message?.swipe_id ?? 0]);
            if (!cache?.replaceRecords) return JSON.stringify([hud, codex, manual, origin]);
            if (prior && prior.origin === origin && prior.hud === hud && prior.codex === codex && prior.manual === manual) return prior;
            return { hud, codex, manual, origin };
        },
        create() {
            const state = {
                world: createWorld(), repliesSince: 0, lastTracked: -1, lastHud: -1, history: [], missing: [],
                pins: options.hudOnly ? {} : { ...pins }, edits: options.hudOnly ? {} : structuredClone(edits),
                redirects: { npcs: new Map(), locations: new Map() },
                editDates: { npcs: {}, locations: {} }, observations: [],
            };
            applyChanges(state, options.changes, options, -1);
            return state;
        },
        apply(result, message, index) {
            if (!message) return;
            // A manual change can be saved on a direction, greeting or an
            // untracked turn. It must never count as an automatic update.
            const before = result.world.hud;
            const manual = index === skipDirectorAt ? null : activeRecord(message, 'wbu_director');
            if (!options.hudOnly) applyDirector(result, manual, index);
            const eligible = !message.is_user && !isSystemMessage(message) && !isAside(chat, index);
            const include = eligible && index !== skipStoredAt;
            const update = include && storedUpdate(message, options);
            if (update) {
                if (options.hudOnly) result.world.hud = update.hud;
                else {
                    delete result.world.hud;
                    const clean = normalizeUpdate(update, options, true);
                    const seed = hashString(message.mes);
                    if (clean?.identities) resolveIdentities(result, clean, index, trackerText(chat, index), seed);
                    redirect(clean, result.redirects);
                    canonicalScene(result.world.scene, result.redirects);
                    applyUpdate(result.world, clean, index, { pins: result.pins, seed, source: [message.send_date, message.swipe_id ?? 0], redirects: result.redirects,
                        edits: result.edits, editDates: result.editDates,
                        inactiveSince: result.observations.length >= 30 ? result.observations[0] : null });
                    result.observations.push(index);
                    if (result.observations.length > 30) result.observations.shift();
                }
                result.lastTracked = index;
                result.repliesSince = 0;
            } else if (eligible && trackerText(chat, index)) {
                result.repliesSince++;
            }
            // Full mode still sees the latest tracker state after switching
            // back. A HUD-only observation cannot fulfil a missing codex update.
            const report = include && !options.hudOnly && activeRecord(message, 'wbu_hud');
            const standalone = report && report.hash === hashString(message.mes ?? '') && report.update?.hud;
            if (standalone && options.hud) {
                const hud = savedHud(message, options);
                if (hud) result.world.hud = hud;
            }
            const observed = result.world.hud;
            if (observed && observed !== before && before?.time && !observed.time) {
                observed.time = before.time;
            }
            if (eligible && trackerText(chat, index)) {
                if (update || standalone) result.history.push(index);
                if (!update && index > 0) result.missing.push(index);
            }
            bindObservations(result.world, index);
            applyChanges(result, manual?.changes, options, index);
            if (result.world.hud !== before) {
                result.priorHud = observed !== result.world.hud ? observed : before;
                result.lastHud = result.world.hud ? index : -1;
            }
        },
        finish(result) {
            const { world, edits, pins } = result;
            delete world.pending;
            finishObservations(world, observationLocks(edits.npcs));
            const redirects = result.redirects;
            delete result.redirects;
            if (options.hudOnly) return result;
            for (const kind of ['npcs', 'locations']) {
                for (const item of world[kind]) {
                    const notes = [];
                    for (const key of oldNotes) {
                        if (!item[key]) continue;
                        notes.push(key + ': ' + item[key]);
                        delete item[key];
                    }
                    if (notes.length) item.notes = [item.notes, ...notes].filter(Boolean).join(' · ');
                }
                const overrides = Object.entries(edits[kind] ?? {});
                for (const [key, edit] of overrides) {
                    const entry = normalizeProfile(kind, edit, options);
                    if (!entry) continue;
                    const found = findEntity(world[kind], entry);
                    const date = result.editDates[kind][key] ?? -1;
                    if (found) {
                        delete entry.name;
                        Object.assign(found, entry);
                    } else {
                        world[kind].push(stamp(entry, kind, date, '', world[kind]));
                    }
                    const allowed = kind === 'npcs' ? NPC_FIELDS : LOCATION_FIELDS;
                    for (const field of allowed) {
                        if (field !== 'name' && edit[field] === null) delete (found ?? entry)[field];
                    }
                }
            }
            for (const kind of ['npcs', 'locations']) {
                world[kind] = world[kind].filter(item => !ignored(kind, item, options));
            }
            rankNpcs(world, { pins });
            const labels = labelIndex(world.npcs).index;
            const active = new Set(world.scene?.npcs?.map(n => labels.get(norm(n))));
            for (const kind of ['npcs', 'locations']) {
                for (const entry of world[kind]) {
                    if (entry.bonds) entry.bonds = combineBonds([], entry.bonds, redirects.npcs);
                    if (entry.identity?.status === 'confirmed' && norm(entry.identity.from) !== norm(entry.name)) {
                        const field = kind === 'locations' ? 'keys' : 'aliases';
                        const aliases = (entry[field] ?? '').split(', ').filter(Boolean);
                        if (!aliases.some(n => norm(n) === norm(entry.identity.from))) entry[field] = [entry.identity.from, ...aliases].join(', ');
                    }
                    if (kind === 'npcs') {
                        entry.relevance = relevance(entry, active.has(entry));
                        const last = Math.max(entry.updatedAt ?? -1, entry.lastSeen ?? -1, entry.firstSeen);
                        const inactive = result.observations.length >= 30 && result.observations[0] > last;
                        entry.archived = entry.archiveOverride ?? (inactive && !entry.major && entry.relevance !== 'Active');
                    }
                }
            }
            return result;
        },
    });
}

function isAside(chat, index) {
    let i = index;
    if (!chat[i]?.is_user) i--;
    while (i >= 0 && isSystemMessage(chat[i])) i--;
    return chat[i]?.is_user && /^\s*(?:\[ooc\]|[[(]?ooc\s*:)/i.test(chat[i].mes);
}

/** Keep WBU Director's Notes as scene evidence. Exclude plans, speculative
 * writing assistants, background activity, reasoning and end-of-turn choices. */
export function storyText(text, isUser = false) {
    const body = String(text ?? '')
        .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
        .replace(/\[PLAN\][\s\S]*?(?:\[\/PLAN\]|$)/gi, '')
        .replace(/<(think(?:ing)?|style|script|svg|svt|bst)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, '')
        .replace(/<details\b[^>]*>([\s\S]*?)(?:<\/details>|$)/gi, (_, details) =>
            /^\s*<summary>\s*Story Notes\s*<\/summary>/i.test(details) ? details.split(/\(SUBTEXT\)/i)[0] : '')
        .replace(/<trk>([\s\S]*?)<\/trk>/gi, (_, notes) => {
            const labels = { ch: 'Chapter', lc: 'Location', tm: 'Time', wx: 'Weather', cs: 'Cast' };
            return [...notes.matchAll(/<(ch|lc|tm|wx|cs)>([\s\S]*?)<\/\1>/gi)]
                .map(([, tag, value]) => '\n' + labels[tag.toLowerCase()] + ': ' + value).join('');
        })
        .replace(/<[^>]*>/g, '').trim();
    if (isUser) return body;
    // WBU CYOA outputs five numbered possibilities, sometimes without a heading.
    return body.replace(/(?:^|\n)(?:(?:what will you do\?|choices:|options:)\s*\n)?\s*\**1[.)] [^\n]+\s+\**2[.)] [^\n]+\s+\**3[.)] [^\n]+\s+\**4[.)] [^\n]+\s+\**5[.)] [^\n]+$/i, '').trim();
}

const storyCache = new WeakMap();
export function trackerText(chat, i) {
    const message = chat[i];
    if (!message || isSystemMessage(message) || isAside(chat, i)) return '';
    const cached = storyCache.get(message);
    if (cached && cached.raw === message.mes && cached.user === message.is_user) return cached.text;
    const text = storyText(message.mes, message.is_user);
    storyCache.set(message, { raw: message.mes, user: message.is_user, text });
    return text;
}

export function recentText(chat, end, count, mode = 'director') {
    const recent = [];
    for (let i = end; i >= 0 && recent.length < count; i--) {
        const text = trackerText(chat, i);
        if (!text) continue;
        if (chat[i].is_user && mode === 'roleplay') {
            recent.unshift({ source: 'player', name: cleanText(chat[i].name, 80) || undefined, text });
        } else recent.unshift({ source: chat[i].is_user ? 'direction' : 'story', text });
    }
    return recent;
}
