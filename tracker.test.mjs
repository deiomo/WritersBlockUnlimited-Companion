import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chatSettings, createTracker, DEFAULTS } from './tracker.js';

const result = JSON.stringify({
    scene: { location: 'Cafe', npcs: ['Adel'] },
    npcs: [{ name: 'Adel', traits: 'Patient', nemesis: 'unwanted rival' }],
    locations: [{ name: 'Cafe', layout: 'Long bar' }],
});

function host(overrides = {}) {
    const calls = [];
    const state = { saved: 0, id: 'A' };
    const options = { ...DEFAULTS, enabled: true, ...overrides };
    const ctx = {
        chat: [{ mes: 'Introduce Adel.', is_user: true }, { mes: 'Adel arrives at the cafe.', swipe_id: 0,
            swipe_info: [{ extra: { test: 1 } }, {}] }],
        chatMetadata: { wbu_codex: options },
        getCurrentChatId: () => state.id,
        generateRaw: async input => { calls.push(input.prompt); return result; },
        saveChat: async () => { state.saved++; },
    };
    const tracker = createTracker({
        getContext: () => ctx,
        getOptions: context => chatSettings(context, state.across),
        getProfile: () => state.profile,
        setPrompt: text => { state.prompt = text; },
        render: (_options, world, status, busy) => Object.assign(state, { world, status, busy }),
    });
    return { tracker, ctx, calls, state, options };
}

test('disabled, manual, greeting, assistant-only pitches and OOC do not spend calls', async () => {
    const { tracker, ctx, calls, options, state } = host({ enabled: false });
    tracker.received(1);
    await tracker.update();
    assert.equal(state.prompt, '');
    options.enabled = true;
    tracker.received(1, 'first_message');
    await wait(80);
    options.frequency = 0;
    tracker.received(1);
    await wait(80);
    options.frequency = 1;
    ctx.chat.push({ mes: '<details><summary>Plot Director</summary>Pitch</details>' });
    tracker.received(2);
    await wait(80);
    ctx.chat.push({ is_user: true, mes: 'OOC: Question?' }, { mes: 'Sure.' });
    tracker.received(4);
    await wait(80);
    assert.equal(calls.length, 0);
    await tracker.update();
    assert.equal(calls.length, 1);
    assert.equal(state.saved, 1);
});

test('automatic cadence, duplicate events, swipe extras and prompt injection', async () => {
    const { tracker, ctx, calls, options, state } = host({ frequency: 2 });
    tracker.received(1);
    tracker.received(1);
    await wait(90);
    assert.equal(calls.length, 1);
    assert.equal(state.saved, 1);
    const message = ctx.chat[1];
    assert.equal(message.swipe_info[0].extra.test, 1);
    assert.deepEqual(message.swipe_info[0].extra.wbu_codex, message.extra.wbu_codex);
    assert.equal(message.swipe_info[1].extra, undefined);
    assert.doesNotMatch(JSON.stringify(message.extra), /unwanted rival/);
    assert.match(state.prompt, /Patient/);
    await tracker.intercept(null, null, null, 'swipe');
    assert.equal(state.prompt, '');
    await tracker.intercept(null, null, null, 'continue');
    assert.match(state.prompt, /Long bar/);
    ctx.chat.push({ mes: 'More.' });
    tracker.received(2);
    await wait(90);
    assert.equal(calls.length, 1);
    ctx.chat.push({ mes: 'More again.' });
    tracker.received(3);
    await wait(90);
    assert.equal(calls.length, 2);
    options.inject = false;
    tracker.refresh();
    assert.equal(state.prompt, '');
    assert.equal(state.world.npcs.length, 1);
});

test('discard stale in-flight results after edits, swipes, deletions, disabling or chat changes', async () => {
    for (const change of [
        ({ ctx }) => { ctx.chat[1].mes = 'Other'; },
        ({ ctx }) => { ctx.chat[0].mes = 'Other'; },
        ({ ctx }) => { ctx.chat[1].swipe_id = 1; },
        ({ ctx }) => { ctx.chat.pop(); },
        ({ state }) => { state.id = 'B'; },
        ({ options, tracker }) => { options.enabled = false; tracker.reset(); },
    ]) {
        const h = host();
        let finish;
        h.ctx.generateRaw = () => new Promise(resolve => { finish = resolve; });
        const message = h.ctx.chat[1];
        const done = h.tracker.update();
        assert.equal(h.tracker.update(), done);
        await Promise.resolve();
        change(h);
        finish(result);
        await done;
        assert.equal(h.state.saved, 0);
        assert.equal(message.extra, undefined);
        assert.equal(h.state.busy, false);
    }
});

test('failure keeps the previous entry available and supports retry', async () => {
    const { tracker, ctx, state } = host();
    await tracker.update();
    const first = ctx.chat[1].extra.wbu_codex;
    ctx.generateRaw = async () => 'no JSON';
    await tracker.update();
    assert.equal(state.saved, 1);
    assert.match(state.status, /error/i);
    assert.equal(ctx.chat[1].extra.wbu_codex, first);
    ctx.generateRaw = async () => result;
    await tracker.update();
    assert.equal(state.saved, 2);
});

test('profile requests and drafts use the chosen connection without automatically saving a draft', async () => {
    const { tracker, ctx, calls, state } = host();
    state.profile = 'small';
    const seen = [];
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (id, messages) => {
            seen.push({ id, messages });
            return { content: result };
        },
    };
    const character = await tracker.draft('npcs', 'A barista');
    assert.equal(character.name, 'Adel');
    assert.equal(character.nemesis, undefined);
    assert.equal(state.saved, 0);
    assert.equal(tracker.compute().world.npcs.length, 0);
    await tracker.update();
    assert.equal(state.saved, 1);
    assert.equal(calls.length, 0);
    assert.deepEqual(seen.map(input => input.id), ['small', 'small']);
    assert.match(seen[0].messages[1].content, /A barista/);
    assert.doesNotMatch(seen[0].messages[1].content, /Adel arrives/);
});

test('save errors restore the previous message and swipe data', async () => {
    const { tracker, ctx, state } = host();
    await tracker.update();
    const message = ctx.chat[1];
    const first = message.extra.wbu_codex;
    ctx.generateRaw = async () => '{"npcs":[{"name":"Lost"}]}';
    ctx.saveChat = async () => { throw new Error('Storage unavailable'); };
    await tracker.update();
    assert.equal(message.extra.wbu_codex, first);
    assert.equal(message.swipe_info[0].extra.wbu_codex, first);
    assert.match(state.status, /Storage unavailable/);
    assert.doesNotMatch(state.prompt, /Lost/);
});

test('keep-on follows chat changes without merging story state or overwriting the old preference', async () => {
    const { ctx, state, tracker, calls, options } = host({ enabled: false, hud: true });
    assert.equal(chatSettings(ctx).enabled, false);
    state.across = true;
    tracker.reset();
    assert.equal(calls.length, 0);
    await tracker.update();
    assert.match(state.prompt, /Adel/);
    const original = ctx.chat;
    state.id = 'B';
    ctx.chatMetadata = {};
    ctx.chat = [{ mes: 'Another story.' }];
    tracker.reset();
    assert.equal(state.prompt, '');
    assert.deepEqual(state.world.npcs, []);
    assert.equal(chatSettings(ctx, true).hud, false);
    assert.equal(calls.length, 1);
    tracker.received(0);
    await wait(90);
    assert.equal(calls.length, 2);
    assert.doesNotMatch(calls[1][1].content, /Adel/);
    assert.deepEqual(ctx.chatMetadata, {});
    state.id = 'A';
    ctx.chatMetadata = { wbu_codex: options };
    ctx.chat = original;
    tracker.reset();
    assert.match(state.prompt, /Adel/);
    state.across = false;
    tracker.reset();
    assert.equal(options.enabled, false);
    assert.equal(state.world, null);
    assert.equal(state.prompt, '');
});

test('pause stops automatic updates, drafts and injection only in that chat', async () => {
    const { tracker, ctx, state, calls, options } = host();
    state.across = true;
    await tracker.update();
    options.paused = true;
    tracker.reset();
    assert.equal(state.prompt, '');
    assert.equal(state.world, null);
    await tracker.update();
    await assert.rejects(tracker.draft('npcs', 'Ari'), /Enable/);
    ctx.chat.push({ mes: 'New line.' });
    tracker.received(2);
    await wait(90);
    assert.equal(calls.length, 1);
    assert.equal(chatSettings(ctx, false).enabled, true);
    assert.equal(chatSettings({ ...ctx, chatMetadata: {} }, true).enabled, true);
    assert.equal(chatSettings({ ...ctx, getCurrentChatId: () => null }, true).enabled, false);
    options.paused = false;
    tracker.reset();
    assert.match(state.prompt, /Adel/);
});

test('same chat name under a different character or group invalidates in-flight work', async () => {
    for (const task of ['update', 'draft']) {
        for (const change of [ctx => { ctx.characterId = 1; }, ctx => { ctx.groupId = 'party'; }]) {
            const { ctx, tracker, state } = host();
            ctx.characterId = 0;
            ctx.characters = [{ avatar: 'a.png' }, { avatar: 'b.png' }];
            let complete, ready;
            const started = new Promise(resolve => { ready = resolve; });
            ctx.generateRaw = () => new Promise(resolve => { complete = resolve; ready(); });
            const action = task === 'update' ? tracker.update() : tracker.draft('npcs', 'Ari');
            await started;
            change(ctx);
            complete(result);
            if (task === 'draft') await assert.rejects(action, /changed/);
            else await action;
            assert.equal(state.saved, 0);
            assert.equal(ctx.chat[1].extra, undefined);
        }
    }
});

test('rewinding restores complete story state, including director entries, HUD and simulations, without a call', async () => {
    const { tracker, ctx, state, options } = host({
        alife: true, nemesis: true, news: true, hud: true, hudTools: ['inventory', 'health', 'plot', 'poses'],
    });
    let count = 0;
    ctx.generateRaw = async () => {
        const late = ++count > 1;
        const place = late ? 'Island' : 'Pier';
        return JSON.stringify({
            scene: { location: place, npcs: ['Adel'] },
            npcs: [{ name: 'Adel', tone: place, nemesis: 'Rival at ' + place, alife: 'Boat at ' + place }],
            locations: [{ name: place, vibe: 'Fog at ' + place }],
            alife: { goals: ['Adel — reach ' + place] },
            news: [{ name: place, event: 'Rain at ' + place }],
            hud: { location: place, inventory: [place], health: [{ name: 'Adel', percent: late ? 30 : 100 }],
                plot: { logical: 'Idea at ' + place }, poses: [{ name: 'Adel', pose: late ? 'run' : 'sit' }] },
        });
    };
    await tracker.update();
    await tracker.saveDirector({ pins: { adel: 'minor' } });
    await tracker.saveDirector({ edits: { npcs: { adel: { name: 'Adel', role: 'Pilot' } } } });
    const first = structuredClone(tracker.compute());
    const firstPrompt = state.prompt;
    assert.equal(first.world.npcs[0].major, false);
    assert.equal(first.world.npcs[0].role, 'Pilot');
    assert.match(firstPrompt, /Pilot/);
    assert.doesNotMatch(firstPrompt, /Idea at|poses/);
    ctx.chat.push({ mes: 'Sail on.', is_user: true });
    await tracker.saveDirector({ edits: { locations: { inn: { name: 'Inn', layout: 'Two floors' } } } });
    const direction = structuredClone(tracker.compute());
    assert.equal(direction.lastTracked, 1);
    assert.equal(direction.world.locations.length, 2);
    ctx.chat.push({ mes: 'Adel docks at the island.' });
    await tracker.update();
    await tracker.saveDirector({ pins: { adel: 'major' } });
    await tracker.saveDirector({ edits: { npcs: { adel: { name: 'Adel', role: 'Spy' }, sol: { name: 'Sol' } } } });
    const later = structuredClone(tracker.compute());
    assert.equal(later.world.npcs[0].majorWhy, 'pinned');
    assert.equal(later.world.npcs[0].role, 'Spy');
    assert.equal(later.world.hud.health[0].percent, 30);
    assert.equal(later.world.news.length, 2);
    assert.equal(later.world.hud.plot.logical, 'Idea at Island');
    assert.equal(options.edits, undefined);
    assert.equal(options.pins, undefined);
    assert.deepEqual(tracker.compute(1), first);
    ctx.chat = JSON.parse(JSON.stringify(ctx.chat));
    tracker.reset();
    assert.deepEqual(tracker.compute(), later);
    const removed = ctx.chat.pop();
    tracker.reset();
    assert.deepEqual(tracker.compute(), direction);
    assert.doesNotMatch(state.prompt, /Island|Spy|Sol/);
    const user = ctx.chat.pop();
    tracker.reset();
    assert.deepEqual(tracker.compute(), first);
    assert.equal(state.prompt, firstPrompt);
    ctx.chat.push(user, removed);
    tracker.refresh();
    assert.deepEqual(tracker.compute(), later);
    ctx.chat.length = 1;
    tracker.reset();
    assert.equal(state.prompt, '');
    assert.equal(state.world.hud, undefined);
    assert.equal(state.world.npcs.length, 0);
    assert.equal(count, 2);
});

test('director changes and automatic records follow the selected swipe even with identical text', async () => {
    const { tracker, ctx, state } = host();
    const m = ctx.chat[1];
    m.swipes = [m.mes, m.mes];
    await tracker.update();
    await tracker.saveDirector({ edits: { npcs: { adel: { name: 'Adel', role: 'First captain' } } } });
    const first = structuredClone(tracker.compute());
    assert.equal(m.swipe_info[0].extra.test, 1);
    assert.deepEqual(m.extra.wbu_director, m.swipe_info[0].extra.wbu_director);
    m.extra = m.swipe_info[0].extra;
    m.swipe_id = 1; // Live extra can still describe the old swipe during an event.
    tracker.refresh();
    assert.equal(state.prompt, '');
    assert.equal(state.world.npcs.length, 0);
    await tracker.saveDirector({ edits: { npcs: { adel: { name: 'Adel', role: 'Other captain' } } } });
    await tracker.update();
    assert.match(state.prompt, /Other captain/);
    await tracker.intercept(null, null, null, 'swipe');
    assert.equal(state.prompt, '');
    m.swipe_id = 0;
    tracker.refresh();
    assert.deepEqual(tracker.compute(), first);
    assert.match(state.prompt, /First captain/);
    m.swipes.shift();
    m.swipe_info.shift();
    tracker.reset();
    assert.match(state.prompt, /Other captain/);
    assert.doesNotMatch(state.prompt, /First captain/);
});

test('undo and unpin are reversible, including legacy manual entries and untracked messages', async () => {
    const edits = { npcs: { adel: { name: 'Adel', tone: 'Original' } } };
    const pins = { adel: 'major' };
    const { tracker, ctx, options } = host({ edits, pins });
    await tracker.update();
    ctx.chat.push({ mes: 'Later.' });
    await tracker.saveDirector({ edits: { npcs: { adel: null } }, pins: { adel: null } });
    assert.equal(tracker.compute().world.npcs[0].tone, undefined);
    assert.equal(tracker.compute().world.npcs[0].major, false);
    assert.equal(tracker.compute().repliesSince, 1);
    assert.deepEqual(tracker.directorOptions().pins, {});
    assert.equal(options.edits.npcs.adel.tone, 'Original');
    assert.equal(options.pins.adel, 'major');
    ctx.chat.pop();
    assert.equal(tracker.compute().world.npcs[0].tone, 'Original');
    assert.equal(tracker.compute().world.npcs[0].majorWhy, 'pinned');
});

test('a repeat update keeps manual corrections without treating a prior automatic result as evidence', async () => {
    const { tracker, calls, state } = host();
    await tracker.update();
    await tracker.saveDirector({ edits: { npcs: { adel: { name: 'Adel', role: 'Captain' } } } });
    await tracker.update();
    const { prior } = JSON.parse(calls[1][1].content);
    assert.match(prior, /Captain/);
    assert.doesNotMatch(prior, /Long bar|Patient/);
    assert.match(state.prompt, /Captain/);
});

test('failed director saves roll back both extras and preserve the earlier version', async () => {
    const { tracker, ctx } = host();
    await tracker.saveDirector({ pins: { adel: 'major' } });
    const m = ctx.chat[1];
    const saved = m.extra.wbu_director;
    ctx.saveChat = async () => { throw new Error('disk full'); };
    await assert.rejects(tracker.saveDirector({ pins: { adel: null } }), /disk full/);
    assert.equal(m.extra.wbu_director, saved);
    assert.equal(m.swipe_info[0].extra.wbu_director, saved);
    assert.equal(tracker.directorOptions().pins.adel, 'major');
});

test('entries saved before the first message provide a baseline after clearing all messages', async () => {
    const { tracker, ctx } = host();
    ctx.chat = [];
    await tracker.saveDirector({ edits: { locations: { home: { name: 'Home', vibe: 'Sunny' } } } });
    ctx.chat.push({ mes: 'A new arrival.' });
    await tracker.saveDirector({ edits: { locations: { home: { name: 'Home', vibe: 'Dark' } } } });
    assert.equal(tracker.compute().world.locations[0].vibe, 'Dark');
    ctx.chat.pop();
    assert.equal(tracker.compute().world.locations[0].vibe, 'Sunny');
});

test('an editor opened on a deleted message cannot write into the restored story', async () => {
    const { tracker, ctx, state } = host();
    const { anchor } = tracker.directorOptions();
    ctx.chat.pop();
    tracker.reset();
    await assert.rejects(tracker.saveDirector({ pins: { adel: 'major' } }, anchor), /message changed/);
    assert.equal(state.saved, 0);
    assert.equal(ctx.chat[0].extra, undefined);
});

test('new swipes without an existing info slot retain separate manual records', async () => {
    const { tracker, ctx } = host();
    const message = ctx.chat[1];
    message.swipes = [message.mes, message.mes];
    delete message.swipe_info;
    await tracker.saveDirector({ pins: { adel: 'minor' } });
    message.swipe_id = 1;
    await tracker.saveDirector({ pins: { adel: 'major' } });
    assert.equal(tracker.compute().pins.adel, 'major');
    message.swipe_id = 0;
    assert.equal(tracker.compute().pins.adel, 'minor');
});
