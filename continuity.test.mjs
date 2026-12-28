import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker, chatSettings } from './tracker.js';
import { makeStored, storedUpdate, recentText, replayWorld, createWorld } from './core.js';
import { editProfile, mergePlan, mergeBatch, locksFor } from './continuity.js';
import { budgetedPrompt, buildWorldPrompt, fieldsFor } from './prompt.js';

function host(options = {}) {
    const calls = [];
    const state = {};
    const ctx = {
        chat: [{ mes: 'Greeting' }],
        chatMetadata: { wbu_codex: { enabled: true, frequency: 0, ...options } },
        getCurrentChatId: () => 'test',
        saveChat: async () => {},
        generateRaw: async ({ prompt }) => {
            calls.push(prompt);
            const text = JSON.parse(prompt[1].content).excerpts.at(-1).text;
            return JSON.stringify({ scene: { location: text }, npcs: [{ name: 'Ana', tone: text }] });
        },
    };
    const tracker = createTracker({
        getContext: () => ctx, getProfile: () => '', setPrompt: text => state.text = text,
        render: (_, world, status, busy, last, batch) => Object.assign(state, { world, status, busy, last, batch }),
    });
    const add = (mes, update, extra = {}) => {
        const m = { mes, ...extra };
        if (update) m.extra = { wbu_codex: makeStored(m, update) };
        ctx.chat.push(m);
        return m;
    };
    return { ctx, tracker, calls, state, add, world: () => tracker.compute().world };
}

test('director remains default, roleplay tracks named player actions, excludes OOC and informs HUD and drafts', async () => {
    const { ctx, tracker, calls, add } = host({ hud: true, hudTools: ['health', 'plot'] });
    add('OOC: hide this', null, { is_user: true });
    add('secret reply');
    add('I enter the shop.', null, { is_user: true, name: 'June' });
    add('Ana smiles.');
    await tracker.update();
    assert.equal(chatSettings(ctx).mode, 'director');
    assert.match(calls[0][0].content, /director is outside/);
    assert.equal(JSON.parse(calls[0][1].content).excerpts.at(-2).source, 'direction');
    ctx.chatMetadata.wbu_codex.mode = 'roleplay';
    await tracker.update();
    assert.deepEqual(JSON.parse(calls[1][1].content).excerpts.at(-2), { name: 'June', source: 'player', text: 'I enter the shop.' });
    assert.doesNotMatch(JSON.stringify(calls[1]), /invisible director|secret reply|hide this/);
    assert.match(calls[1][0].content, /player character as the POV/);
    assert.match(tracker.prompt(), /agency/);
    assert.equal(recentText(ctx.chat, 4, 3, 'director')[1].source, 'direction');
});

test('locks protect unchanged and empty fields, unlock preserves their current value through the next observation', async () => {
    const { tracker, world, add, ctx } = host();
    add('start', { npcs: [{ name: 'Ana', tone: 'Soft', age: '24' }], locations: [{ name: 'Inn', vibe: 'Quiet' }] });
    const edit = async (kind, keys) => {
        const current = world()[kind][0];
        const opts = tracker.directorOptions();
        await tracker.saveDirector(editProfile(kind, current, current, fieldsFor(kind, opts), new Set(keys), opts), opts.anchor);
    };
    await edit('npcs', ['tone', 'race']);
    await edit('locations', ['vibe']);
    const more = { npcs: [{ name: 'Ana', tone: 'Loud', age: '25', race: 'Human' }], locations: [{ name: 'Inn', vibe: 'Noisy' }] };
    add('next', more);
    assert.equal(world().npcs[0].tone, 'Soft');
    assert.equal(world().npcs[0].race, undefined);
    assert.equal(world().npcs[0].age, '25');
    assert.equal(world().locations[0].vibe, 'Quiet');
    await edit('npcs', []);
    assert.equal(world().npcs[0].tone, 'Soft');
    add('again', more);
    assert.equal(world().npcs[0].tone, 'Loud');
    ctx.chat.splice(-2);
    assert.deepEqual(locksFor('npcs', world().npcs[0], tracker.directorOptions()), { tone: 'Soft', race: null });
});

test('merges carry aliases, details, pins and locks, follow future observations and rewind', async () => {
    const { tracker, world, add, ctx } = host();
    add('start', { scene: { location: 'Pub', npcs: ['Red', 'Ana'] },
        npcs: [{ name: 'Ana', tone: 'Soft', tags: ['Tall'] }, { name: 'Red', aliases: 'Scout', tone: 'Loud', tags: ['Kind'] }],
        locations: [{ name: 'Inn', keys: 'Hotel' }, { name: 'Pub', keys: 'Bar', vibe: 'Foggy' }] });
    await tracker.saveDirector({ pins: { red: 'major' }, edits: { npcs: { red: { name: 'Red', look: 'Scar' } } } });
    add('merge', null, { is_user: true });
    for (const kind of ['npcs', 'locations']) {
        const [a, b] = world()[kind];
        const options = tracker.directorOptions();
        const plan = mergePlan(kind, a, b, options, new Set(['tone']));
        if (kind === 'npcs') assert.equal(plan.conflicts[0].field, 'tone');
        await tracker.saveDirector(plan.patch, options.anchor);
    }
    assert.equal(world().npcs.length, 1);
    assert.equal(world().locations.length, 1);
    assert.equal(world().npcs[0].tone, 'Loud');
    assert.deepEqual(world().npcs[0].tags, ['Tall', 'Kind']);
    assert.equal(world().npcs[0].majorWhy, 'pinned');
    assert.equal(world().locations[0].vibe, 'Foggy');
    assert.match(world().locations[0].keys, /Pub, Hotel, Bar/);
    assert.deepEqual(world().scene, { location: 'Inn', npcs: ['Ana'] });
    add('again', { npcs: [{ name: 'Scout', look: 'Changed', want: 'Cake' }], locations: [{ name: 'Bar', vibe: 'Warm' }] });
    assert.equal(world().npcs[0].look, 'Scar');
    assert.equal(world().npcs[0].want, 'Cake');
    assert.equal(world().locations[0].vibe, 'Warm');
    assert.equal(world().locations.length, 1);
    ctx.chat.splice(-2);
    assert.equal(world().npcs.length, 2);
    assert.equal(world().locations.length, 2);
    assert.equal(world().npcs[1].majorWhy, 'pinned');
});

test('individual reverts affect only the current swipe, including scene, simulation, HUD and new profiles', async () => {
    const { tracker, world, add } = host({ news: true, alife: true, hud: true, hudTools: ['health','plot'] });
    add('old', { scene: { time: 'Morning' }, npcs: [{ name: 'Ana', tone: 'Low' }], hud: { health: [{ name: 'Ana', percent: 80 }] } });
    add('new', { scene: { time: 'Night' }, npcs: [{ name: 'Ana', tone: 'High', role: 'Mayor' }],
        alife: { goals: ['Ana — Swim'] }, news: [{ name: 'Tide', event: 'Flood' }],
        hud: { health: [{ name: 'Ana', percent: 10 }], plot: { fun: 'secret idea' } } });
    const last = add('now', null, { swipes: ['now', 'now'], swipe_info: [{}, {}], swipe_id: 0 });
    assert.deepEqual(tracker.timeline().history.map(e => e.index), [2, 1]);
    for (const change of tracker.historyAt(2)) {
        if (!['time', 'tone', 'health', 'goals', '$entry'].includes(change.field)) continue;
        const { kind, name, field, before: value } = change;
        await tracker.saveDirector({ changes: [{ kind, name, field, value }] });
    }
    assert.equal(world().scene.time, 'Morning');
    assert.equal(world().npcs[0].tone, 'Low');
    assert.equal(world().npcs[0].role, 'Mayor');
    assert.equal(world().hud.health[0].percent, 80);
    assert.equal(world().news.length, 0);
    assert.equal(world().alife, null);
    assert.doesNotMatch(tracker.prompt(), /secret idea/);
    last.swipe_id = 1;
    assert.equal(world().scene.time, 'Night');
    assert.equal(world().news.length, 1);
    last.swipe_id = 0;
    assert.equal(world().npcs[0].tone, 'Low');
    assert.equal(tracker.historyAt(2).find(d => d.field === 'tone').after, 'High');
});

test('budget uses the host tokenizer on the entire wrapped prompt, never splits a profile and falls back safely', async () => {
    const world = { ...createWorld(), scene: { location: 'Inn', npcs: ['Ana'] }, npcs: [{ name: 'Ana', look: '長'.repeat(300) }] };
    const count = s => Math.ceil(s.length / 3);
    const full = buildWorldPrompt(world, '', {});
    const limit = count(full) - 1;
    const result = await budgetedPrompt(world, '', { tokenBudget: limit }, count);
    assert.ok(count(result.text) <= limit);
    assert.match(result.text, /Inn.*\n\[\/WBU Codex\]$/);
    assert.doesNotMatch(result.text, /<Ana>/);
    assert.equal((await budgetedPrompt(world, '', { tokenBudget: 1 }, count)).text, '');
    assert.equal((await budgetedPrompt(world, '', { tokenBudget: 0 }, count)).text, full);
    const bytes = await budgetedPrompt(world, '', { tokenBudget: 300 }, () => { throw Error(); });
    assert.ok(bytes.estimated && Buffer.byteLength(bytes.text) <= 300);
});

test('generation awaits counting and late counts cannot overwrite a disabled or changed chat', async () => {
    const { ctx, tracker, add, state } = host({ tokenBudget: 100 });
    add('chat', { scene: { location: 'Inn' } });
    ctx.getTokenCountAsync = async () => 80;
    await tracker.intercept();
    assert.match(state.text, /Inn/);
    assert.equal(tracker.preview().used, 80);
    let finish;
    ctx.getTokenCountAsync = () => new Promise(resolve => finish = resolve);
    const pending = tracker.intercept();
    ctx.chatMetadata.wbu_codex.enabled = false;
    tracker.reset();
    finish(70);
    await pending;
    assert.equal(state.text, '');
});

test('catch-up requests only missing replies, oldest first, skips OOC and system text and saves rewind points', async () => {
    const { ctx, tracker, add, calls, world } = host();
    add('OOC: test', null, { is_user: true });
    add('skip');
    add('direction', null, { is_user: true });
    add('one');
    add('existing', { locations: [{ name: 'Island' }] });
    add('skip', null, { is_system: true });
    add('two');
    add('three');
    assert.deepEqual(tracker.timeline().missing, [4, 7, 8]);
    await tracker.catchUp(2);
    assert.equal(calls.length, 2);
    assert.doesNotMatch(JSON.stringify(calls[0]), /Island|three|two/);
    assert.match(JSON.parse(calls[1][1].content).prior, /Island/);
    assert.deepEqual(tracker.timeline().missing, [8]);
    await tracker.catchUp(5);
    await tracker.catchUp(5);
    assert.equal(calls.length, 3);
    assert.equal(world().scene.location, 'three');
    ctx.chat.pop();
    assert.equal(world().scene.location, 'two');
    assert.deepEqual(world(), replayWorld(ctx.chat).world);
});

test('stop, failure, malformed replies and in-flight swipe changes leave a resumable batch', async () => {
    for (const scenario of ['stop', 'save', 'partial', 'swipe']) {
        const { ctx, tracker, add, state } = host();
        const first = add('one');
        const next = add('two');
        let requests = 0;
        ctx.generateRaw = async () => {
            requests++;
            if (scenario === 'stop') tracker.stopCatchUp();
            if (scenario === 'swipe') next.swipe_id = 1;
            if (scenario === 'partial') return '{"scene":{"time":"noon"';
            return '{"scene":{"time":"noon"}}';
        };
        if (scenario === 'save') ctx.saveChat = async () => { throw Error('offline'); };
        await tracker.catchUp(10);
        assert.equal(requests, 1);
        assert.equal(Boolean(storedUpdate(first)), scenario === 'stop');
        assert.equal(storedUpdate(next), null);
        assert.equal(state.busy, false);
        assert.equal(tracker.timeline().missing.length, scenario === 'stop' ? 1 : 2);
    }
});

test('a long merge retains aliases, list items, notes and hidden simulation data when re-enabled', async () => {
    const { ctx, world, tracker, add } = host();
    const items = Array.from({ length: 8 }, (_, i) => 'Item ' + i);
    add('merge', { npcs: [
        { name: 'Ana', tags: items, aliases: items.join(', '), notes: 'a'.repeat(3400) },
        { name: 'Pilot', tags: ['Extra'], aliases: 'Red', notes: 'b'.repeat(3200), alife: 'Move to port' },
    ] });
    const [target, source] = world().npcs;
    await tracker.saveDirector(mergePlan('npcs', target, source, tracker.directorOptions()).patch);
    const merged = world().npcs[0];
    assert.equal(merged.tags.length, 9);
    assert.equal(merged.aliases.split(', ').length, 10);
    assert.equal(merged.notes.length, 6601);
    assert.equal(merged.alife, undefined);
    add('later', { npcs: [{ name: 'Red', want: 'Lunch' }] });
    assert.equal(world().npcs.length, 1);
    assert.equal(world().npcs[0].want, 'Lunch');
    ctx.chatMetadata.wbu_codex.alife = true;
    assert.equal(world().npcs[0].alife, 'Move to port');
    ctx.chatMetadata.wbu_codex.alife = false;
    assert.equal(world().npcs[0].alife, undefined);
});

test('a merge before the first message keeps both names searchable and survives reload', async () => {
    const { ctx, tracker, world } = host();
    ctx.chat = [];
    await tracker.saveDirector({ edits: { locations: {
        lodge: { name: 'Lodge', vibe: 'Warm' }, cabin: { name: 'Cabin', layout: 'Two rooms' },
    } } });
    const [a, b] = world().locations;
    await tracker.saveDirector(mergePlan('locations', a, b, tracker.directorOptions()).patch);
    ctx.chatMetadata = JSON.parse(JSON.stringify(ctx.chatMetadata));
    tracker.reset();
    assert.equal(world().locations.length, 1);
    for (const mention of ['Cabin', 'Lodge']) {
        assert.match(buildWorldPrompt(world(), mention), /Two rooms/);
    }
});

test('history reflects AI changes on the active swipe even after a same-message correction', async () => {
    const { tracker, add, world } = host();
    add('first', { npcs: [{ name: 'June', age: '19' }] });
    const message = add('age', { npcs: [{ name: 'June', age: '29', tier: 'major' }] }, {
        swipe_id: 0, swipes: ['age', 'age'], swipe_info: [{}, {}],
    });
    const before = tracker.historyAt(2);
    assert.equal(before.find(row => row.field === 'age').before, '19');
    await tracker.saveDirector({ changes: [
        { name: 'June', kind: 'npcs', field: 'age', value: '19' },
        { name: 'June', kind: 'npcs', field: 'tier', value: null },
    ] });
    assert.deepEqual(tracker.historyAt(2), before);
    assert.equal(world().npcs[0].age, '19');
    assert.equal(world().npcs[0].major, false);
    message.swipe_id = 1;
    assert.deepEqual(tracker.historyAt(2), []);
    assert.deepEqual(tracker.timeline().missing, [2]);
});

test('batch review validates disjoint current pairs and undo replays later observations with original locks', async () => {
    const { ctx, tracker, world, add } = host();
    add('First meeting.', { identityVersion: 1, npcs: [{ name: 'Ren', role: 'Guard' }, { name: 'Ren Vale', role: 'Baker' }],
        locations: [{ name: 'Inn', vibe: 'Cozy' }, { name: 'Lodge', layout: 'Stairs' }] });
    await tracker.saveDirector({ pins: { ren: 'major' }, edits: { npcs: { ren: { name: 'Ren', tone: 'Soft' } } } });
    const options = tracker.directorOptions();
    const pairs = ['npcs', 'locations'].map(kind => {
        const [source, target] = world()[kind];
        return { kind, target, source, take: new Set(['role']) };
    });
    assert.throws(() => mergeBatch(world(), [pairs[0], pairs[0]], options), /only once/);
    const stale = structuredClone(pairs);
    stale[1].source.vibe = 'Changed';
    assert.throws(() => mergeBatch(world(), stale, options), /changed/);
    await tracker.saveDirector(mergeBatch(world(), pairs, options), options.anchor);
    assert.equal(world().npcs.length, 1);
    assert.equal(world().npcs[0].role, 'Guard');
    assert.equal(world().locations.length, 1);
    add('Later', { npcs: [{ name: 'Ren', condition: 'Injured' }] });
    ctx.chat = JSON.parse(JSON.stringify(ctx.chat));
    tracker.reset();
    const undo = tracker.directorOptions();
    assert.match(undo.undoMerge, /Undo merge/);
    ctx.saveChat = async () => false;
    await assert.rejects(tracker.saveDirector({ undoMerge: true }, undo.anchor), /save failed/);
    assert.equal(world().npcs.length, 1);
    ctx.saveChat = async () => true;
    await tracker.saveDirector({ undoMerge: true }, undo.anchor);
    assert.equal(world().locations.length, 2);
    assert.equal(world().npcs.length, 2);
    const ren = world().npcs.find(n => n.name === 'Ren');
    assert.equal(ren.tone, 'Soft');
    assert.equal(ren.condition, 'Injured');
    assert.equal(ren.majorWhy, 'pinned');
    await assert.rejects(tracker.saveDirector({ undoMerge: true }, undo.anchor), /changed/);
});

test('batch review leaves private identities and oversized unions untouched', () => {
    const { add, tracker, world } = host();
    add('Two people', { identityVersion: 1, npcs: [{ name: 'Vela' }, { name: 'Fox' }] });
    const data = world();
    const [source, target] = data.npcs;
    const pairs = [{ kind: 'npcs', source, target }];
    const options = tracker.directorOptions();
    source.identity = { status: 'confirmed', public: false };
    assert.throws(() => mergeBatch(data, pairs, options), /private identities/);
    delete source.identity;
    source.tags = Array.from({ length: 64 }, (_, i) => 'Trait ' + i);
    target.tags = ['Another trait'];
    assert.throws(() => mergeBatch(data, pairs, options), /oversized/);
    assert.equal(data.npcs.length, 2);
});

test('a revised introduction suspends a stale merge and its pins and locks until the original profiles return', async () => {
    const { tracker, add, world, ctx } = host();
    add('The captain.', { identityVersion: 1, npcs: [{ name: 'Mara', role: 'Captain' }] });
    const intro = add('A stranger.', { identityVersion: 1, npcs: [{ name: 'Scout', tone: 'Whispers' }] });
    await tracker.saveDirector({ pins: { scout: 'major' }, edits: { npcs: { scout: { name: 'Scout', look: 'Red coat' } } } });
    add('Compare records.', null, { is_user: true });
    const [target, source] = world().npcs;
    const options = tracker.directorOptions();
    await tracker.saveDirector(mergePlan('npcs', target, source, options).patch, options.anchor);
    assert.equal(world().npcs.length, 1);
    assert.equal(world().npcs[0].tone, 'Whispers');
    assert.ok(world().npcs[0].major);
    const old = structuredClone(intro);
    intro.mes = 'A different stranger.';
    intro.extra = { wbu_codex: makeStored(intro, { identityVersion: 1, npcs: [{ name: 'Scout', tone: 'Sings' }] }) };
    const alternate = world();
    assert.equal(alternate.npcs.length, 2);
    assert.equal(alternate.npcs[1].tone, 'Sings');
    assert.ok(!alternate.npcs[0].major && !alternate.npcs[0].look && !alternate.npcs[0].tone);
    assert.equal(alternate.suspendedMerges.length, 1);
    ctx.chat[2] = old;
    assert.equal(world().npcs.length, 1);
    assert.equal(world().npcs[0].tone, 'Whispers');
    await tracker.saveDirector({ pins: { mara: 'minor' }, edits: { npcs: { mara: { name: 'Mara', look: 'Blue coat' } } } });
    assert.equal(world().npcs[0].look, 'Blue coat');
    assert.ok(!world().npcs[0].major);
    assert.deepEqual(world(), replayWorld(JSON.parse(JSON.stringify(ctx.chat))).world);
});
