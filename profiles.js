// Writer's Workbench side and location forms, in their display order.
// Layout is the text a map would produce. Part of and Contains use names here.
export const PROFILES = {
    npcs: [
        ['Identity', 'identity', ['name', 'fullName', 'aliases', 'age', 'race', 'role']],
        ['Current status', 'current_status', ['statusWhere', 'statusFeel']],
        ['Condition', 'condition', ['condition']],
        ['Life status', 'life_state', ['lifeState']],
        ['Relationships', 'relationships', ['bonds']],
        ['Personal memories', 'memories', ['memories']],
        ['Concealed information', 'secrets', ['secrets']],
        ['Look', 'look', ['look']],
        ['Presence & body language', 'presence', ['presence']],
        ['Function in the story', 'function_in_story', ['function', 'connection']],
        ['Personality tags', 'personality', ['tags']],
        ['Behavior', 'behavior', ['triggers', 'knows', 'wrongBelief']],
        ['What they want', 'want', ['want']],
        ['Quirk', 'quirk', ['quirk']],
        ['Voice & example dialogue', 'voice', ['tone', 'dialogue']],
        ['Notes', 'notes', ['notes']],
    ],
    locations: [
        ['Identity', 'identity', ['name', 'type', 'scale', 'partOf', 'contains', 'keys']],
        ['Overall vibe & senses', 'vibe', ['vibe']],
        ["Ways in and out / what's nearby", 'ways_in_and_out', ['access']],
        ["Who's usually here / how busy", 'whos_here', ['traffic']],
        ['What you can do here', 'what_you_can_do', ['actions']],
        ['Notable objects', 'notable_objects', ['objects']],
        ['Notable people', 'notable_people', ['people']],
        ['Rules and dangers', 'rules_and_dangers', ['rules']],
        ['Layout', 'layout', ['layout']],
        ['How it changes with time', 'over_time', ['time']],
        ['Notes', 'notes', ['notes']],
    ],
};

export const LABELS = {
    fullName: 'Full name', race: 'Race / species', statusWhere: 'Where they are now',
    statusFeel: 'How they feel about it', function: 'Why they show up', connection: 'Connection to the main cast',
    triggers: 'Condition and observable behavior', knows: 'What they know', wrongBelief: 'What they wrongly believe',
    dialogue: 'Example dialogue', partOf: 'Part of', keys: 'Trigger words', alife: 'A-Life', nemesis: 'Nemesis',
};
for (const groups of Object.values(PROFILES)) {
    for (const [title, , keys] of groups) if (keys.length === 1) LABELS[keys[0]] = title;
}
export const LISTS = new Set(['tags', 'triggers', 'dialogue', 'bonds', 'memories', 'secrets', 'actions', 'objects', 'people', 'rules']);
export const SCALES = ['room', 'building', 'settlement', 'region', 'nation', 'world'];
export const SIMULATION = ['alife', 'nemesis'];

export function profileFields(kind) {
    return PROFILES[kind].flatMap(([, , keys]) => keys);
}

export function profileNames(entry) {
    return [entry.name, entry.fullName, ...(entry.aliases || '').split(',')].map(s => s?.trim()).filter(Boolean);
}

export function formText(value) {
    return Array.isArray(value) ? value.join('\n') : value ?? '';
}

const bullets = values => values?.map(value => '- ' + value).join('\n') || '';
function bodyFor(tag, keys, entry) {
    const pairs = (labels, separator = '\n') => keys.filter(k => entry[k] && k !== 'keys')
        .map(k => (labels[k] || LABELS[k] || k[0].toUpperCase() + k.slice(1)) + ': ' + entry[k]).join(separator);
    switch (tag) {
        case 'identity': return pairs({ race: 'Race' });
        case 'current_status': return pairs({}, '\n\n');
        case 'function_in_story':
            return [entry.function, entry.connection && (entry.function ? "# " + entry.name + "'s Connection to the Cast\n\n" : '') + entry.connection].filter(Boolean).join('\n\n');
        case 'behavior': {
            const beliefs = [entry.knows && 'Knows: ' + entry.knows, entry.wrongBelief && 'Wrongly believes: ' + entry.wrongBelief].filter(Boolean);
            return [entry.triggers?.join('\n\n'), beliefs.join('\n')].filter(Boolean).join('\n\n');
        }
        case 'voice':
            if (!entry.tone && !entry.dialogue?.length) return '';
            return 'Tone: ' + (entry.tone || '') + (entry.dialogue?.length ? '\n\nExample Dialogue:\n' + bullets(entry.dialogue) : '');
        default: return LISTS.has(keys[0]) ? bullets(entry[keys[0]]) : entry[keys[0]];
    }
}

// Keep the same section names and wrapping as Workbench cardMd(hideEmpty).
// For story context prioritize relevant sections, then restore Workbench order.
// Always close the tags, even at the prompt budget.
export function profileText(kind, entry, budget = Infinity) {
    const base = entry.name.replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '') || 'name';
    const sections = PROFILES[kind].map(([, tag, keys]) => [tag, bodyFor(tag, keys, entry)]);
    const priority = kind === 'npcs'
        ? ['identity', 'life_state', 'condition', 'current_status', 'relationships', 'want', 'behavior', 'voice', 'memories', 'secrets', 'personality', 'function_in_story', 'look']
        : ['identity', 'vibe', 'ways_in_and_out', 'rules_and_dangers', 'layout', 'notable_people', 'whos_here'];
    const order = [...new Set([...priority, ...sections.map(([tag]) => tag)])];
    const available = new Map(sections);
    const included = new Map();
    let remaining = budget - 2 * base.length - 7;
    for (const tag of order) {
        const text = available.get(tag);
        if (!text) continue;
        const key = base + '_' + tag;
        const wrapper = '<' + key + '>\n';
        const closing = '\n</' + key + '>';
        const room = remaining - wrapper.length - closing.length - 2;
        if (room < 20) continue;
        const max = Math.min(room, Number.isFinite(budget) ? (tag === 'identity' ? 210 : 180) : Infinity);
        const body = text.length > max ? text.slice(0, max - 1) + '…' : text;
        const block = wrapper + body + closing;
        included.set(tag, block);
        remaining -= block.length + 2;
    }
    const blocks = sections.map(([tag]) => included.get(tag)).filter(Boolean);
    return '<' + base + '>\n' + blocks.join('\n\n') + '\n</' + base + '>';
}
