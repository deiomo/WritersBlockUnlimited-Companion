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
export const VISUALS = ['poses'];
export const ASSISTANTS = ['plot', 'brainstorm', 'threads', 'tropes', 'chaos'];
export const LABELS = {
    chapter: 'Chapter', objective: 'Objective', location: 'Location', date: 'Date', time: 'Time', weather: 'Weather',
    cast: 'Characters in scene', subtext: 'Subtext', day: 'Day count', physical: 'Physical state',
    internal: 'Internal state', attire: 'Equipped / attire', currency: 'Currency', hunger: 'Hunger', thirst: 'Thirst',
    ailments: 'Temporary ailments', activity: 'World Activity', items: 'Held Items', inventory: 'Inventory',
    pregnancy: 'Pregnancy', health: 'Health', poses: 'Pose Visuals',
    plot: 'Plot Director', brainstorm: 'Brainstormer', threads: 'Plot Threads Tracker', tropes: 'Trope Spotter', chaos: 'Chaos Suggester',
    logical: 'Logical', fun: 'Fun', unhinged: 'Unhinged', curveball: 'Curveball', why: 'Why it’s fun',
};

export const POSES = ['stand', 'walk', 'run', 'sit', 'kneel', 'reach', 'point', 'guard', 'fall', 'lie'];
const schema = {
    chapter: 'current title and number', objective: 'immediate goal', location: 'specific setting',
    date: 'date or day', time: 'time of day', weather: 'conditions', cast: ['Name — state | attire | position'],
    subtext: 'one sentence on implied meaning or hidden motives', day: 'day number',
    physical: 'POV injuries with severity and recovery time, fatigue and tension. Drop healed injuries',
    internal: 'POV concealed emotion or bias', attire: 'POV clothing, damage and equipment',
    currency: 'POV current money and unit', hunger: 'POV hunger and effects', thirst: 'POV dehydration and effects',
    ailments: 'current illness, disorders or exposure', activity: ['three off-screen actions, events or rumours independent of the POV'],
    items: ['items currently held by the POV, excluding clothes'], inventory: ['unique items in POV inventory'],
    pregnancy: ['Name — None, Impregnated, First trimester, Second trimester or Third trimester. Only confirmed status'],
    health: [{ name: 'POV and each active character', status: 'condition', percent: '0–100 if known' }],
    poses: [{ name: 'character, ordered left to right', pose: POSES.join('|'), facing: 'left|right' }],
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
        hudTools: [...selected].filter(key => allTools.includes(key)),
    };
}

export function hudKeys(options = {}) {
    if (!(options.hudOnly || options.hud) || !Array.isArray(options.hudTools)) return [];
    return allTools.filter(key => options.hudTools.includes(key));
}

export function hudSchema(options) {
    return Object.fromEntries(hudKeys(options).map(key => [key, schema[key]]));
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
        if (Array.isArray(schema[key])) {
            const items = Array.isArray(value) ? value : [value];
            const rows = items.slice(0, 40).map(v => row(key, v)).filter(Boolean);
            if (rows.length || !items.length) hud[key] = [...new Set(rows)].slice(0, limits[key] ?? 16);
        } else if (typeof schema[key] === 'object') {
            const entries = Object.keys(schema[key]).map(k => [k, text(value[k])]).filter(([, v]) => v);
            if (entries.length) hud[key] = Object.fromEntries(entries);
        } else {
            const field = text(value);
            if (field) hud[key] = field;
        }
    }
    return Object.keys(hud).length ? hud : undefined;
}

// Only explicitly listed tracker fields may enter model context. Keep HUD
// assistants and visual data out of story, draft and subsequent update prompts.
const stateKeys = [...setting, 'chapter', 'day', 'objective', 'physical', 'attire', 'currency',
    'ailments', 'hunger', 'thirst', 'items', 'inventory', 'pregnancy', 'health'];

export function trackerContext(raw, options) {
    const hud = cleanHud(raw, options);
    if (!hud) return [];
    const lines = [];
    const state = Object.fromEntries(stateKeys.filter(key => key in hud).map(key => [key, hud[key]]));
    if (Object.keys(state).length) {
        lines.push('Reflect tracked conditions, resources and limits in actions and consequences unless newer story events or directions supersede them.');
        lines.push('Tracked state ' + JSON.stringify(state));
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
    rules.push('Return a fresh hud snapshot in the language of the story. Use only requested keys. Carry unchanged tracked facts forward, resolve changes from prose, and use empty lists or omit unknowns. Keep each line short.');
    rules.push(options.mode === 'roleplay'
        ? 'Use the player character as the POV for personal trackers. Keep their equipment, health and knowledge separate from NPCs.'
        : 'The POV is the in-story protagonist, never the invisible director.');
    if (keys.includes('hunger')) rules.push('Track hunger from food intake, exertion and elapsed time. Severe starvation can weaken the protagonist and become life-threatening. Do not invent outcomes.');
    if (keys.includes('thirst')) rules.push('Track thirst from fluid intake, exertion and elapsed time. Severe dehydration can weaken the protagonist and become life-threatening. Do not invent outcomes.');
    if (keys.includes('activity')) rules.push('Activity may include possible background developments. Keep these separate from established events and consistent with any existing world simulation.');
    if (keys.some(key => ASSISTANTS.includes(key))) rules.push('Writing assistants give optional ideas and commentary only. Keep them out of the scene, profiles and tracked facts. Pitches should be one or two sentences each. Leave choices to the user.');
    if (keys.includes('threads')) rules.push('Identify unresolved threads from the story excerpts and established continuity. Omit resolved threads. Keep suggested payoffs in the threads field only.');
    if (keys.includes('poses')) rules.push('Pose Visuals illustrate the scene only. Never use the drawing or pose choices to infer facts, movement or character intent.');
}
