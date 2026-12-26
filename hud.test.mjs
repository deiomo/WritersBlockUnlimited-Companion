import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, makeStored, normalizeUpdate, readTrackerReply, replayWorld } from './core.js';
import { buildTrackerRequest, buildWorldPrompt, buildDraftRequest } from './prompt.js';
import { createTracker } from './tracker.js';
import { ASSISTANTS, TRACKERS, cleanHud, hudKeys, hudSchema, SETUPS } from './hudData.js';

const options = { hud: true, hudSetup: 'roleplayFancy', hudTools: [...TRACKERS, ...ASSISTANTS] };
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

test('all WBU V5 complete setups have distinct field coverage and support standalone tools', () => {
    for (const hudSetup of ['director', 'directorFancy', 'roleplay', 'roleplayFancy', 'world', 'essentials', 'essentialsFancy']) {
        const keys = hudKeys({ hud: true, hudSetup });
        for (const key of ['date', 'location', 'time', 'weather', 'cast']) assert.ok(keys.includes(key));
        assert.equal(keys.includes('chapter'), ['director', 'directorFancy', 'essentialsFancy'].includes(hudSetup));
        assert.equal(keys.includes('subtext'), hudSetup.startsWith('director'));
        assert.equal(keys.includes('hunger'), hudSetup.startsWith('roleplay'));
        assert.equal(keys.includes('currency'), hudSetup.startsWith('roleplay') || hudSetup === 'world');
        assert.equal(keys.includes('objective'), hudSetup !== 'essentials');
    }
    assert.deepEqual(hudKeys({ hud: true, hudSetup: 'none' }), []);
    assert.equal(TRACKERS.length, 9);
    assert.equal(ASSISTANTS.length, 5);
    for (const key of [...TRACKERS, ...ASSISTANTS]) {
        const one = { hud: true, hudSetup: 'none', hudTools: [key, key, 'fake'] };
        assert.deepEqual(Object.keys(hudSchema(one)), [key]);
        const request = buildTrackerRequest(createWorld(), [], one);
        assert.deepEqual(Object.keys(JSON.parse(request[0].content.split('\n').at(-1)).hud), [key]);
    }
});

test('unselected reports never enter saved updates or prompts, and HUD stays off by default', () => {
    const raw = { hud: sample, npcs: [{ name: 'Ari' }] };
    assert.equal(normalizeUpdate(raw).hud, undefined);
    assert.equal(normalizeUpdate(raw, { hud: true }).hud.currency, undefined);
    const onlyInventory = { hud: true, hudSetup: 'none', hudTools: ['inventory'] };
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

test('all selected tracker fields reach the story across every layout, except Pose Visuals', () => {
    for (const hudSetup of Object.keys(SETUPS)) {
        const settings = { ...options, hudSetup };
        const hud = { ...hudSchema(settings), ...sample };
        const story = buildWorldPrompt({ ...createWorld(), hud }, '', settings);
        for (const key of hudKeys(settings)) {
            if (ASSISTANTS.includes(key) || key === 'poses') continue;
            const values = cleanHud(hud, settings);
            assert.ok(story.includes(JSON.stringify(values[key])), hudSetup + ' ' + key);
        }
    }
});

test('assistant and pose reports never return to the story, drafts, or later updates', () => {
    const hud = { ...sample, poses: [{ name: 'Illustration only', pose: 'run' }] };
    const world = { ...createWorld(), hud };
    const settings = { ...options, plotInfluence: true, alife: true, nemesis: true, news: true };
    const reference = { ...createWorld(), hud: Object.fromEntries(Object.entries(hud)
        .filter(([key]) => ![...ASSISTANTS, 'poses'].includes(key))) };
    const requests = w => [
        buildWorldPrompt(w, '', settings),
        buildTrackerRequest(w, [], settings),
        buildDraftRequest('npcs', 'Ari', w, settings),
        buildDraftRequest('locations', 'Vault', w, settings),
    ];
    assert.deepEqual(requests(world), requests(reference));
    const displayOnly = { ...settings, hudSetup: 'none', hudTools: [...ASSISTANTS, 'poses'] };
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
    assert.equal(read({ hud: true, hudSetup: 'none', hudTools: ['inventory'] }).plot, undefined);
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
    ctx.chatMetadata.wbu_codex.hudSetup = 'none';
    tracker.refresh();
    assert.doesNotMatch(prompt, /Tracked state|visitor|secret fear|trick|poses/);
    assert.match(prompt, /Ari/);
    Object.assign(ctx.chatMetadata.wbu_codex, options);
    ctx.chatMetadata.wbu_codex.inject = false;
    tracker.refresh();
    assert.equal(prompt, '');
    assert.equal(tracker.compute().world.hud.location, 'The vault');
});
