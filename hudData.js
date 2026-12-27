import { VISUALS, visualRules, readVisuals } from './visuals.js';
export { VISUALS };

// Appearance never contributes fields to the tracker schema.
export const THEMES = {
    midnight: 'Midnight',
    spotlight: 'Spotlight',
    aurora: 'Aurora',
    evergreen: 'Evergreen',
};

export const TRACKER_GROUPS = [
    ['Scene', ['chapter', 'objective', 'location', 'date', 'time', 'weather', 'cast', 'subtext']],
    ['Survival & condition', ['day', 'health', 'hunger', 'thirst', 'physical', 'internal', 'ailments', 'pregnancy']],
    ['Equipment & world', ['attire', 'currency', 'items', 'inventory', 'activity']],
];
export const TRACKERS = TRACKER_GROUPS.flatMap(([, keys]) => keys);
export const ASSISTANTS = ['plot', 'brainstorm', 'threads', 'tropes', 'chaos'];
export const LABELS = {
    chapter: 'Chapter', objective: 'Objective', location: 'Location', date: 'Date', time: 'Time', weather: 'Weather',
    cast: 'Characters in scene', subtext: 'Subtext', day: 'Day count', physical: 'Physical state',
    internal: 'Internal state', attire: 'Equipped / attire', currency: 'Currency', hunger: 'Hunger', thirst: 'Thirst',
    ailments: 'Temporary ailments', activity: 'World Activity', items: 'Held Items', inventory: 'Inventory',
    pregnancy: 'Pregnancy', health: 'Health', poses: 'Pose Visuals', objects: '👁️HTML In World Objects👁️',
    plot: 'Plot Director', brainstorm: 'Brainstormer', threads: 'Plot Threads Tracker', tropes: 'Trope Spotter', chaos: 'Chaos Suggester',
    logical: 'Logical', fun: 'Fun', unhinged: 'Unhinged', curveball: 'Curveball', why: 'Why it’s fun',
};

export const POSES = ['stand', 'walk', 'run', 'sit', 'kneel', 'reach', 'point', 'guard', 'fall', 'lie'];
const schema = {
    chapter: 'current title and number', objective: 'immediate goal', location: 'specific setting',
    date: 'date or day', time: '6:02 PM', weather: 'conditions', cast: ['Name — state | attire | position'],
    subtext: 'one sentence on implied meaning or hidden motives', day: 'day number',
    physical: 'POV injuries with severity and recovery time, fatigue and tension. Drop healed injuries',
    internal: 'POV concealed emotion or bias', attire: 'POV clothing, damage and equipment',
    currency: 'POV current money and unit', hunger: 'POV hunger and effects', thirst: 'POV dehydration and effects',
    ailments: 'current illness, disorders or exposure', activity: ['three off-screen actions, events or rumours independent of the POV'],
    items: ['items currently held by the POV, excluding clothes'], inventory: ['unique items in POV inventory'],
    pregnancy: ['Name — None, Impregnated, First trimester, Second trimester or Third trimester. Only confirmed status'],
    health: [{ name: 'POV and each active character', status: 'condition', percent: '0–100 if known' }],
    poses: '', objects: [],
    plot: { logical: 'earned next step', fun: 'livelier, riskier step', unhinged: 'absurd curveball' },
    brainstorm: ['2–3 open-ended seeds beyond this scene. Start each with its category, e.g. culture, history, character, what if'],
    threads: [{ thread: 'one unresolved earlier story thread, up to three. Say if all are in play', payoff: 'a possible payoff' }],
    tropes: ['name a familiar pattern, straight or subverted, and a brief origin or fun fact if known. Note if fresh'],
    chaos: { curveball: 'one wild disruptive non sequitur', why: 'the drama or mayhem it unlocks' },
};

const setting = ['location', 'date', 'time', 'weather', 'cast'];
const director = ['chapter', 'objective', ...setting, 'subtext'];
const roleplay = ['day', 'objective', 'physical', 'internal', 'attire', 'currency', 'ailments', ...setting, 'activity'];
const survival = [...roleplay, 'hunger', 'thirst'];
const legacySetups = {
    directorFancy: ['spotlight', director],
    director: ['evergreen', director],
    roleplayFancy: ['aurora', survival],
    roleplay: ['evergreen', survival],
    world: ['evergreen', roleplay],
    essentials: ['midnight', setting],
    essentialsFancy: ['midnight', ['chapter', 'objective', ...setting]],
    none: ['evergreen', []],
};
const allTools = [...TRACKERS, ...VISUALS, ...ASSISTANTS];

export function customTools(options) {
    const items = options.hudConfig?.custom;
    if (!Array.isArray(items)) return [];
    const unique = new Map();
    for (const item of items) {
        if (!/^custom_[a-z0-9_-]{1,60}$/i.test(item?.id) || typeof item.label !== 'string' ||
            !item.label.trim() || typeof item.rule !== 'string') continue;
        unique.set(item.id, { id: item.id, label: text(item.label).slice(0, 40), rule: text(item.rule).slice(0, 250) });
        if (unique.size === 30) break;
    }
    return [...unique.values()];
}

export function hudConfiguration(options) {
    const raw = options.hudConfig ?? {};
    const custom = customTools(options);
    const keys = [...allTools, ...custom.map(t => t.id), 'trackers', 'ideas', 'footer'];
    const list = name => Array.isArray(raw[name]) ? [...new Set(raw[name].filter(k => keys.includes(k)))] : [];
    const range = (key, min, max, fallback) => Math.max(min, Math.min(max, Number(raw[key]) || fallback));
    return { custom, hidden: list('hidden'), muted: list('muted'), order: list('order'), notify: raw.notify !== false,
        width: range('width', 290, 650, 372), opacity: range('opacity', 40, 100, 100), size: range('size', 12, 22, 14) };
}

export function hudSetup(options) {
    return { ...hudPreferences(options), hudConfig: hudConfiguration(options) };
}

export function toolName(key, options) {
    return LABELS[key] ?? customTools(options).find(item => item.id === key)?.label ?? key;
}

export function orderedKeys(options) {
    const active = hudKeys(options);
    return [...new Set([...hudConfiguration(options).order, ...active])].filter(k => active.includes(k));
}

export function clockTime(raw) {
    const input = String(raw ?? '').trim();
    if (/^(noon|midday)$/i.test(input)) return '12:00 PM';
    if (/^midnight$/i.test(input)) return '12:00 AM';
    const match = input.match(/^(\d{1,2})(?::([0-5]\d)(?::[0-5]\d)?)?\s*([ap]\.?m\.?)?$/i);
    if (!match) return '';
    let hour = Number(match[1]);
    const period = match[3]?.[0].toUpperCase();
    if (period ? hour < 1 || hour > 12 : !match[2] || hour > 23) return '';
    if (period) hour = hour % 12 + (period === 'P' ? 12 : 0);
    return (hour % 12 || 12) + ':' + (match[2] ?? '00') + (hour < 12 ? ' AM' : ' PM');
}

export function trackerSummary(value) {
    if (Array.isArray(value)) return value.map(item => typeof item === 'string' ? item
        : [item.name, item.percent == null ? '' : item.percent + '%', item.status].filter(Boolean).join(' ')).join(', ') || 'None';
    return value ?? '—';
}

// Old chats implicitly used Director's Notes when the HUD was turned on.
// Resolve this once at the settings boundary, never when switching themes.
export function hudPreferences(saved = {}) {
    let theme = saved.hudTheme;
    let included = [];
    if (!Object.hasOwn(saved, 'hudTheme') && (saved.hud || saved.hudSetup || saved.hudTools?.length)) {
        const key = Object.hasOwn(legacySetups, saved.hudSetup) ? saved.hudSetup : 'directorFancy';
        [theme, included] = legacySetups[key];
    }
    const selected = new Set([...included, ...(Array.isArray(saved.hudTools) ? saved.hudTools : [])]);
    return {
        hudTheme: Object.hasOwn(THEMES, theme) ? theme : 'midnight',
        hudTools: [...selected].filter(key => allTools.includes(key) || customTools(saved).some(t => t.id === key)),
    };
}

export function hudKeys(options = {}) {
    if (!(options.hudOnly || options.hud) || !Array.isArray(options.hudTools)) return [];
    return [...allTools, ...customTools(options).map(t => t.id)].filter(key => options.hudTools.includes(key));
}

export function hudSchema(options) {
    const descriptions = new Map(customTools(options).map(t => [t.id, t.label + ' — ' + t.rule]));
    return Object.fromEntries(hudKeys(options).map(key => [key, schema[key] ?? descriptions.get(key)]));
}

function text(value) {
    if (!['string', 'number'].includes(typeof value)) return '';
    return String(value).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 440);
}

function row(key, item) {
    if (key === 'poses') {
        const name = text(item?.name);
        const pose = text(item?.pose).toLowerCase();
        return name && POSES.includes(pose) ? { name, pose, facing: item.facing === 'left' ? 'left' : 'right' } : null;
    }
    if (key === 'health') {
        const name = text(item?.name);
        const status = text(item?.status);
        const amount = text(item?.percent).replace(/%$/, '');
        const percent = amount && Number.isFinite(Number(amount)) ? Math.round(Math.min(100, Math.max(0, Number(amount)))) : null;
        return name && (status || percent !== null) ? { name, status, percent } : null;
    }
    if (key === 'threads') {
        const thread = text(item?.thread ?? item);
        return thread ? { thread, payoff: text(item?.payoff) } : null;
    }
    return text(item);
}

const limits = { activity: 3, brainstorm: 3, threads: 3, poses: 6, tropes: 5 };

export function cleanHud(raw, options) {
    if (!raw || typeof raw !== 'object') return undefined;
    const hud = {};
    for (const key of hudKeys(options)) {
        const value = raw[key];
        if (value == null) continue;
        if (key === 'poses' && typeof value === 'string') {
            const { poses } = readVisuals(value, ['poses']);
            if (poses) hud.poses = poses;
        } else if (key === 'objects') {
            const items = Array.isArray(value) ? value : [value];
            const cards = items.slice(0, 3).flatMap(item => readVisuals(item, ['objects']).objects ?? []);
            if (cards.length || !items.length) hud.objects = cards.slice(0, 3);
        } else if (key === 'poses' || Array.isArray(schema[key])) {
            const items = Array.isArray(value) ? value : [value];
            const rows = items.slice(0, 40).map(v => row(key, v)).filter(Boolean);
            if (rows.length || !items.length) hud[key] = [...new Set(rows)].slice(0, limits[key] ?? 16);
        } else if (typeof schema[key] === 'object') {
            const entries = Object.keys(schema[key]).map(k => [k, text(value[k])]).filter(([, v]) => v);
            if (entries.length) hud[key] = Object.fromEntries(entries);
        } else {
            const field = key === 'time' ? clockTime(text(value)) : text(value);
            if (field) hud[key] = field;
        }
    }
    return Object.keys(hud).length ? hud : undefined;
}

// Only explicitly listed tracker fields may enter model context. Keep HUD
// assistants and visual data out of story, draft and subsequent update prompts.
const stateKeys = [...setting, 'chapter', 'day', 'objective', 'physical', 'attire', 'currency',
    'ailments', 'hunger', 'thirst', 'items', 'inventory', 'pregnancy', 'health'];

export function trackerContext(raw, options, { compact = false, tracking = false } = {}) {
    const hud = cleanHud(raw, options);
    if (!hud) return [];
    const lines = [];
    if (!tracking) for (const key of options.hudConfig?.muted ?? []) delete hud[key];
    const state = Object.fromEntries(stateKeys.filter(key => key in hud).map(key => [key, hud[key]]));
    for (const { id, label } of customTools(options)) {
        if (hud[id]) state['Custom · ' + label] = hud[id];
    }
    if (compact) {
        const priority = ['health', 'time', 'hunger', 'thirst', 'ailments', 'physical', 'location', 'day', 'objective'];
        for (const key of new Set([...priority, ...Object.keys(state)])) {
            if (Object.hasOwn(state, key)) lines.push('Tracked ' + key + ' ' + JSON.stringify(state[key]));
        }
    } else if (Object.keys(state).length) {
        lines.push('Reflect tracked conditions, resources and limits in actions and consequences unless newer story events or directions supersede them.\nTracked state ' + JSON.stringify(state));
    }
    const { subtext, internal, activity } = hud;
    if (subtext || internal) lines.push('Use these interpretations to guide behavior subtly. Respect character knowledge and POV. ' + JSON.stringify({ subtext, internal }));
    if (activity?.length) lines.push('Possible world activity. Use as background, keep unconfirmed events distinct from facts and never force them. ' + JSON.stringify(activity));
    return lines;
}

export function hudRequest(shape, rules, options) {
    const keys = hudKeys(options);
    if (!keys.length) return undefined;
    shape.hud = hudSchema(options);
    if (keys.includes('time')) rules.push('Give the exact current story time in h:mm AM/PM format, e.g. 6:02 PM. Advance the previous clock by elapsed story minutes. Use a plausible scene time if no clock is established. Never give just a period of day.');
    rules.push('Return a fresh hud snapshot in the language of the story. Use only requested keys. Carry unchanged tracked facts forward, resolve changes from prose, and use empty lists or omit unknowns. Keep each line short.');
    rules.push(options.mode === 'roleplay'
        ? 'Use the player character as the POV for personal trackers. Keep their equipment, health and knowledge separate from NPCs.'
        : 'The POV is the in-story protagonist, never the invisible director.');
    if (keys.includes('hunger')) rules.push('Track hunger from food intake, exertion and elapsed time. Severe starvation can weaken the protagonist and become life-threatening. Do not invent outcomes.');
    if (keys.includes('thirst')) rules.push('Track thirst from fluid intake, exertion and elapsed time. Severe dehydration can weaken the protagonist and become life-threatening. Do not invent outcomes.');
    if (keys.includes('activity')) rules.push('Activity may include possible background developments. Keep these separate from established events and consistent with any existing world simulation.');
    if (keys.some(key => ASSISTANTS.includes(key))) rules.push('Writing assistants give optional ideas and commentary only. Keep them out of the scene, profiles and tracked facts. Pitches should be one or two sentences each. Leave choices to the user.');
    if (keys.includes('threads')) rules.push('Identify unresolved threads from the story excerpts and established continuity. Omit resolved threads. Keep suggested payoffs in the threads field only.');
    visualRules(keys, rules);
}
