import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, makeStored, normalizeUpdate, readTrackerReply, replayWorld } from './core.js';
import { buildTrackerRequest, buildWorldPrompt, buildDraftRequest } from './prompt.js';
import { chatSettings, createTracker } from './tracker.js';
import { ASSISTANTS, TRACKERS, VISUALS, cleanHud, hudKeys, hudPreferences, hudSchema, THEMES } from './hudData.js';

const options = { hud: true, hudTheme: 'aurora', hudTools: [...TRACKERS, ...VISUALS, ...ASSISTANTS] };
const sample = {
    location: 'The vault', cast: ['Ari — seated | suit | bench'], inventory: ['Warrant', 'Key', 'Key'], currency: 0,
    activity: ['hypothetical visitor'], health: [{ name: 'Ari', status: 'Hurt', percent: '54%' }],
    poses: [{ name: 'Ari', pose: 'sit', facing: 'left' }], subtext: 'secret fear', internal: 'concealed thoughts',
    plot: { logical: 'check warrant', fun: 'play a trick', unhinged: 'vault sings' },
    brainstorm: ['archipelago folklore'], threads: [{ thread: 'Where is Len?', payoff: 'On the roof' }],
    tropes: ['a common trope'], chaos: { curveball: 'new moon', why: 'flooding' },
};

function tracked(mes, data) {
    const m = { mes };
    m.extra = { wbu_codex: makeStored(m, data) };
    return m;
}

test('legacy setups become independent choices, preserving implicitly selected fields', () => {
    for (const hudSetup of ['director', 'directorFancy', 'roleplay', 'roleplayFancy', 'world', 'essentials', 'essentialsFancy']) {
        const saved = { hud: true, hudSetup, hudTools: ['plot', 'inventory', 'currency'] };
        const settings = chatSettings({ chatMetadata: { wbu_codex: saved }, getCurrentChatId: () => 'one' });
        const keys = hudKeys(settings);
        assert.ok(keys.includes('plot') && keys.includes('inventory'));
        assert.equal(keys.filter(key => key === 'currency').length, 1);
        assert.equal(settings.hudSetup, undefined);
        assert.equal(saved.hudSetup, hudSetup);
        assert.deepEqual(hudPreferences({ ...settings, hudTools: [] }).hudTools, []);
        for (const key of ['date', 'location', 'time', 'weather', 'cast']) assert.ok(keys.includes(key));
        assert.equal(keys.includes('chapter'), ['director', 'directorFancy', 'essentialsFancy'].includes(hudSetup));
        assert.equal(keys.includes('subtext'), hudSetup.startsWith('director'));
        assert.equal(keys.includes('hunger'), hudSetup.startsWith('roleplay'));
        assert.equal(keys.includes('physical'), hudSetup.startsWith('roleplay') || hudSetup === 'world');
        assert.equal(keys.includes('objective'), hudSetup !== 'essentials');
    }
    assert.equal(hudPreferences({ hud: true, hudSetup: 'essentials' }).hudTheme, 'midnight');
    assert.equal(hudPreferences({ hud: true, hudSetup: 'roleplayFancy' }).hudTheme, 'aurora');
    assert.ok(hudPreferences({ hud: true }).hudTools.includes('chapter'));
    assert.deepEqual(hudPreferences({ hud: true, hudSetup: 'none' }).hudTools, []);
    assert.deepEqual(hudPreferences({}), { hudTheme: 'midnight', hudTools: [] });
});

test('theme changes cannot select tools, alter prompts, or discard prior reports', () => {
    const world = { ...createWorld(), hud: sample };
    const subset = { hud: true, hudTheme: 'midnight', hudTools: ['plot', 'inventory', 'thirst'] };
    const request = buildTrackerRequest(world, [], subset);
    const prompt = buildWorldPrompt(world, '', subset);
    const chat = [tracked('The vault', { hud: sample })];
    for (const hudTheme of Object.keys(THEMES)) {
        const empty = { hud: true, hudTheme, hudTools: [] };
        assert.deepEqual(hudKeys(empty), []);
        assert.equal(normalizeUpdate({ hud: sample }, empty), null);
        assert.deepEqual(buildTrackerRequest(world, [], empty), buildTrackerRequest(world, [], { hud: false }));
        const themed = { ...subset, hudTheme };
        assert.deepEqual(hudPreferences(themed).hudTools, subset.hudTools);
        assert.deepEqual(buildTrackerRequest(world, [], themed), request);
        assert.equal(buildWorldPrompt(world, '', themed), prompt);
        assert.deepEqual(replayWorld(chat, { options: themed }).world, replayWorld(chat, { options: subset }).world);
    }
});

test('each standalone tracker, visual and assistant requests exactly its own field', () => {
    assert.equal(TRACKERS.length, 21);
    assert.equal(ASSISTANTS.length, 5);
    for (const key of [...TRACKERS, ...VISUALS, ...ASSISTANTS]) {
        const one = { hud: true, hudTheme: 'midnight', hudTools: [key, key, 'fake'] };
        assert.deepEqual(Object.keys(hudSchema(one)), [key]);
        const request = buildTrackerRequest(createWorld(), [], one);
        assert.deepEqual(Object.keys(JSON.parse(request[0].content.split('\n').at(-1)).hud), [key]);
    }
});

test('hunger and thirst use independent survival rules and tracker data', () => {
    for (const [key, other] of [['hunger', 'thirst'], ['thirst', 'hunger']]) {
        const settings = { hud: true, hudTools: [key] };
        const request = buildTrackerRequest(createWorld(), [], settings)[0].content;
        assert.ok(request.includes(key));
        assert.ok(!request.includes(other));
        assert.deepEqual(cleanHud({ hunger: 'hungry', thirst: 'dry' }, settings),
            { [key]: key === 'hunger' ? 'hungry' : 'dry' });
    }
});

test('unselected reports never enter saved updates or prompts, and HUD stays off by default', () => {
    const raw = { hud: sample, npcs: [{ name: 'Ari' }] };
    assert.equal(normalizeUpdate(raw).hud, undefined);
    assert.equal(normalizeUpdate(raw, { hud: true }).hud, undefined);
    const onlyInventory = { hud: true, hudTheme: 'midnight', hudTools: ['inventory'] };
    const parsed = readTrackerReply(JSON.stringify(raw), onlyInventory).update;
    assert.deepEqual(parsed.hud, { inventory: ['Warrant', 'Key'] });
    assert.doesNotMatch(JSON.stringify(buildTrackerRequest(createWorld(), [], {})), /"hud"|Plot Director|unhinged/);
    assert.doesNotMatch(JSON.stringify(buildDraftRequest('npcs', 'Ari', createWorld(), options)), /unhinged|poses/);
});

test('reports bound lists, sanitize model output and render only known pose names', () => {
    const clean = cleanHud({ ...sample, brainstorm: ['1','2','3','4'],
        health: [{ name: 'A', percent: 120 }, { name: 'B', percent: -5 }, { name: 'C', status: 'Unknown' }],
        poses: [...sample.poses, { name: 'Bad', pose: '<svg>' }],
        currency: '<b>0</b>', plot: { logical: '<img onerror=oops>Check', injected: 'discard' },
    }, options);
    assert.deepEqual(clean.poses, sample.poses);
    assert.deepEqual(clean.health.map(r => r.percent), [100, 0, null]);
    assert.equal(clean.currency, '0');
    assert.equal(clean.brainstorm.length, 3);
    assert.deepEqual(clean.plot, { logical: 'Check' });
    assert.deepEqual(cleanHud(clean, options), clean);
});

test('tracking includes private context and possible activity with distinct guidance', () => {
    const world = { ...createWorld(), hud: cleanHud(sample, options) };
    const story = buildWorldPrompt(world, '', options);
    assert.match(story, /Tracked state .*Warrant/);
    assert.match(story, /interpretations .*secret fear.*concealed thoughts/);
    assert.match(story, /Possible world activity.*unconfirmed.*hypothetical visitor/);
    const state = JSON.parse(story.split('Tracked state ')[1].split('\n')[0]);
    assert.deepEqual(state.health, [{ name: 'Ari', status: 'Hurt', percent: 54 }]);
    assert.equal(state.currency, '0');
    assert.doesNotMatch(JSON.stringify(state), /visitor|secret fear|concealed/);
});

test('all selected tracker fields reach the story across every layout, except visual tools', () => {
    for (const hudTheme of Object.keys(THEMES)) {
        const settings = { ...options, hudTheme };
        const hud = { ...hudSchema(settings), ...sample };
        const story = buildWorldPrompt({ ...createWorld(), hud }, '', settings);
        for (const key of hudKeys(settings)) {
            if (ASSISTANTS.includes(key) || VISUALS.includes(key)) continue;
            const values = cleanHud(hud, settings);
            assert.ok(story.includes(JSON.stringify(values[key])), hudTheme + ' ' + key);
        }
    }
});

test('assistant and visual reports never return to the story, drafts, or later updates', () => {
    const hud = { ...sample, objects: ['<div>Display only</div>'], poses: [{ name: 'Illustration only', pose: 'run' }] };
    const world = { ...createWorld(), hud };
    const settings = { ...options, plotInfluence: true, alife: true, nemesis: true, news: true };
    const reference = { ...createWorld(), hud: Object.fromEntries(Object.entries(hud)
        .filter(([key]) => ![...ASSISTANTS, ...VISUALS].includes(key))) };
    const requests = w => [
        buildWorldPrompt(w, '', settings),
        buildTrackerRequest(w, [], settings),
        buildDraftRequest('npcs', 'Ari', w, settings),
        buildDraftRequest('locations', 'Vault', w, settings),
    ];
    assert.deepEqual(requests(world), requests(reference));
    const displayOnly = { ...settings, hudTheme: 'midnight', hudTools: [...ASSISTANTS, ...VISUALS] };
    assert.equal(buildWorldPrompt(world, '', displayOnly), '');
    assert.equal(buildWorldPrompt(world, '', { ...settings, hud: false }), '');
});

test('one snapshot per reply follows swipes, edits, missing outputs and changed settings', () => {
    const chat = [tracked('original', { hud: sample }), tracked('second', { hud: { location: 'Pier' } })];
    const cache = {};
    const read = (settings = options) => replayWorld(chat, { cache, options: settings }).world.hud;
    assert.deepEqual(read(), { location: 'Pier' });
    chat[1].mes = 'different swipe';
    assert.equal(read().location, 'The vault');
    assert.equal(read({ hud: true, hudTheme: 'midnight', hudTools: ['inventory'] }).plot, undefined);
    assert.equal(read({ hud: false }), undefined);
    chat[1] = tracked('third', { scene: { location: 'Door' } });
    assert.equal(read(), undefined);
    chat.pop();
    assert.equal(read().threads[0].thread, 'Where is Len?');
});

test('one update call stores both codex and HUD on the active swipe, and ignores legacy Plot Director sharing', async () => {
    const calls = [];
    const ctx = {
        chatMetadata: { wbu_codex: { ...options, enabled: true } }, getCurrentChatId: () => 'one',
        chat: [{ mes: 'Ari finds a key.', swipe_id: 0, swipe_info: [{}] }],
        saveChat: async () => {},
        generateRaw: async request => {
            calls.push(request);
            return JSON.stringify({ npcs: [{ name: 'Ari' }], hud: sample });
        },
    };
    let prompt;
    const tracker = createTracker({ getContext: () => ctx, getProfile: () => '', setPrompt: p => { prompt = p; }, render() {} });
    await tracker.update();
    assert.equal(calls.length, 1);
    assert.equal(tracker.compute().world.npcs[0].name, 'Ari');
    assert.equal(ctx.chat[0].swipe_info[0].extra.wbu_codex.update.hud.plot.fun, sample.plot.fun);
    const original = prompt;
    assert.match(prompt, /secret fear/);
    assert.doesNotMatch(prompt, /check warrant|trick|vault sings|folklore|Len|roof|trope|moon|flooding|poses/);
    ctx.chatMetadata.wbu_codex.plotInfluence = true;
    tracker.refresh();
    await tracker.intercept([], 0, null, 'normal');
    assert.equal(prompt, original);
    ctx.chatMetadata.wbu_codex.hudTools = ['poses', ...ASSISTANTS];
    tracker.refresh();
    assert.doesNotMatch(prompt, /Tracked state|visitor|secret fear|trick|poses/);
    assert.match(prompt, /Ari/);
    Object.assign(ctx.chatMetadata.wbu_codex, options);
    ctx.chatMetadata.wbu_codex.inject = false;
    tracker.refresh();
    assert.equal(prompt, '');
    assert.equal(tracker.compute().world.hud.location, 'The vault');
});

function hudOnlyHost(settings = {}) {
    const calls = [], state = {};
    const prefs = {
        hudOnly: true, hud: false, enabled: true, alife: true, nemesis: true, news: true,
        hudTheme: 'midnight', hudTools: ['health', 'location', 'plot', 'poses'], ...settings,
    };
    const ctx = {
        getCurrentChatId: () => 'story', chatMetadata: { wbu_codex: prefs },
        chat: [{ mes: 'Welcome' }, { mes: 'They arrive.', swipe_id: 0, swipes: ['They arrive.', 'They wait.'], swipe_info: [{}, {}] }],
        saveChat: async () => {},
        generateRaw: async ({ prompt }) => {
            calls.push(prompt);
            return JSON.stringify({ scene: { location: 'Unwanted' }, npcs: [{ name: 'Unexpected' }],
                alife: { goals: ['Extra'] }, news: [{ name: 'News' }], hud: sample });
        },
    };
    const tracker = createTracker({
        getContext: () => ctx, getProfile: () => '', setPrompt: text => state.text = text,
        render: (_, world, status) => Object.assign(state, { world, status }),
    });
    return { ctx, prefs, calls, tracker, state };
}

test('HUD only isolates the request, returned data and story injection from the codex and simulations', async () => {
    const { ctx, prefs, calls, tracker, state } = hudOnlyHost({ mode: 'roleplay' });
    const secrets = {
        scene: { location: 'Secret place', npcs: ['Secret person'] },
        npcs: [{ name: 'Secret person', nemesis: 'Secret attack' }], locations: [{ name: 'Secret place' }],
        alife: { goals: ['Secret move'] }, news: [{ name: 'Secret report' }], hud: sample,
    };
    ctx.chat[0] = tracked('Opening', secrets);
    prefs.edits = { npcs: { secret: { name: 'Secret override' } } };
    ctx.chat[0].extra.wbu_director = { changes: [{ kind: 'scene', field: 'time', value: 'Secret time' }] };
    await tracker.update();
    const request = calls[0][0].content;
    const shape = JSON.parse(request.slice(request.indexOf('{')));
    assert.deepEqual(shape, { hud: hudSchema(prefs) });
    assert.match(request, /player character/);
    assert.doesNotMatch(JSON.stringify(calls[0]), /Secret|nemesis|codex|alife|check warrant|trick|vault sings|folklore/i);
    assert.match(JSON.parse(calls[0][1].content).prior, /The vault/);
    const m = ctx.chat[1];
    assert.deepEqual(m.extra.wbu_hud.update, { hud: cleanHud(sample, prefs) });
    assert.equal(m.extra.wbu_codex, undefined);
    assert.deepEqual(m.swipe_info[0].extra.wbu_hud, m.extra.wbu_hud);
    assert.deepEqual(state.world, { ...createWorld(), hud: cleanHud(sample, prefs) });
    assert.match(state.text, /The vault/);
    assert.doesNotMatch(state.text, /Secret|Unwanted|Unexpected|Extra|News|trick|poses|codex/i);
    assert.doesNotMatch(buildWorldPrompt(secrets, 'Secret', prefs), /Secret/);
    assert.ok(tracker.historyAt(0).every(change => change.kind === 'hud'));
    await assert.rejects(tracker.draft('npcs', 'A test'), /HUD only/);
    await assert.rejects(tracker.saveDirector({ pins: { red: 'major' } }), /HUD only/);
    assert.equal(calls.length, 1);
    prefs.inject = false;
    tracker.reset();
    assert.equal(state.text, '');
    assert.equal(state.world.hud.location, 'The vault');
});

test('HUD refresh preserves a full update even on the same swipe, with independent catch-up and rewind', async () => {
    const { ctx, prefs, tracker, state } = hudOnlyHost();
    const m = ctx.chat[1];
    const saved = makeStored(m, { scene: { location: 'Dock' }, locations: [{ name: 'Dock' }], hud: { location: 'Old' } });
    m.extra = { wbu_codex: saved };
    const before = structuredClone(saved);
    await tracker.update();
    assert.deepEqual(m.extra.wbu_codex, before);
    assert.equal(state.world.hud.location, 'The vault');
    await tracker.saveDirector({ changes: [{ kind: 'hud', field: 'location', value: 'Library' }] });
    assert.equal(state.world.hud.location, 'Library');
    m.mes = m.swipes[1];
    m.swipe_id = 1;
    tracker.refresh();
    assert.equal(state.text, '');
    assert.deepEqual(tracker.timeline().missing, [1]);
    await tracker.catchUp(1);
    assert.equal(state.world.hud.location, 'The vault');
    assert.deepEqual(tracker.timeline().missing, []);
    prefs.hudOnly = false;
    prefs.hud = true;
    tracker.reset();
    assert.deepEqual(tracker.timeline().missing, [1]);
    assert.equal(state.world.locations.length, 0);
    m.mes = m.swipes[0];
    m.swipe_id = 0;
    tracker.refresh();
    assert.equal(state.world.locations[0].name, 'Dock');
    assert.equal(state.world.hud.location, 'Library');
    assert.deepEqual(m.extra.wbu_codex, before);
    prefs.hudOnly = true;
    ctx.chat.pop();
    tracker.reset();
    assert.deepEqual(state.world, createWorld());
});

test('empty tool selection spends no requests and assistant-only output never enters story context', async () => {
    const { ctx, prefs, tracker, state, calls } = hudOnlyHost({ hudTools: [] });
    await tracker.update();
    await tracker.catchUp(5);
    tracker.received(1);
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(calls.length, 0);
    assert.equal(ctx.chat[1].extra, undefined);
    prefs.hudTools = ['plot', 'poses'];
    tracker.reset();
    await tracker.update();
    assert.deepEqual(state.world.hud.plot, sample.plot);
    assert.equal(state.text, '');
    const saved = ctx.chat[1].extra.wbu_hud;
    ctx.generateRaw = async () => '{"npcs":[],"locations":[]}';
    await tracker.update();
    assert.match(state.status, /No selected HUD fields/);
    assert.equal(ctx.chat[1].extra.wbu_hud, saved);
});

test('mode changes discard in-flight requests and a failed HUD save rolls back without touching profiles', async () => {
    const { ctx, prefs, tracker, state } = hudOnlyHost();
    const msg = ctx.chat[1];
    const saved = makeStored(msg, { npcs: [{ name: 'Tem' }] });
    msg.extra = { wbu_codex: saved };
    let done;
    ctx.generateRaw = () => new Promise(resolve => { done = resolve; });
    const pending = tracker.update();
    await Promise.resolve();
    prefs.hudOnly = false;
    tracker.reset();
    done(JSON.stringify({ hud: sample }));
    await pending;
    assert.deepEqual(msg.extra, { wbu_codex: saved });
    prefs.hudOnly = true;
    tracker.reset();
    ctx.saveChat = async () => { throw Error('offline'); };
    ctx.generateRaw = async () => JSON.stringify({ hud: sample });
    await tracker.update();
    assert.match(state.status, /offline/);
    assert.deepEqual(msg.extra, { wbu_codex: saved });
    assert.equal(msg.swipe_info[0].extra.wbu_hud, undefined);
});
