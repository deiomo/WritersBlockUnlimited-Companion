import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker } from './tracker.js';
import { createSettings } from './settings.js';
import { sourceKey, historyFor } from './context.js';
import { editProfile } from './continuity.js';
import { createWorld, normalizeUpdate, replayWorld, makeStored } from './core.js';
import { clockTime, hudSetup, orderedKeys, hudSchema } from './hudData.js';
import { buildWorldPrompt, buildTrackerRequest, buildDraftRequest, budgetedPrompt } from './prompt.js';
import { profileFile, worldInfoFile, importPlan } from './library.js';

function host(config = {}) {
    const options = { enabled: true, hud: true, hudTheme: 'midnight', hudTools: ['health', 'time'], ...config };
    const ctx = {
        chatMetadata: { wbu_codex: options }, chat: [{ mes: 'Welcome' }, { mes: 'Ana arrives.' }],
        getCurrentChatId: () => 'Arcade', saveChat: async () => {},
        generateRaw: async () => JSON.stringify({
            scene: { time: '18:02' }, npcs: [{ name: 'Ana', tone: 'Quiet' }],
            hud: { time: '18:02', health: [{ name: 'Ana', percent: 85 }] },
        }),
    };
    const state = { notices: [] };
    const tracker = createTracker({
        getContext: () => ctx, getProfile: () => '', setPrompt: text => state.prompt = text,
        notify: summary => state.notices.push(summary),
        render: (_, world, status, busy, last, batch, prior, lastHud, retry) => Object.assign(state, { world, status, prior, retry }),
    });
    return { tracker, options, ctx, state };
}

test('story clocks preserve minutes, normalize midnight and noon, reject vague or invalid times', () => {
    for (const [value, expected] of [
        ['06:02', '6:02 AM'], ['18:02', '6:02 PM'], ['6:02 p.m.', '6:02 PM'], ['12:00 am', '12:00 AM'],
        ['00:06:50', '12:06 AM'], ['noon', '12:00 PM'], ['midnight', '12:00 AM'], ['1PM', '1:00 PM'],
    ]) assert.equal(clockTime(value), expected);
    for (const value of ['6', 'dawn', '24:00', '6:60', '18:02 AM', '0 PM']) assert.equal(clockTime(value), '');
    const options = { hud: true, hudTools: ['time'] };
    assert.equal(normalizeUpdate({ scene: { time: '06:02' } }, options).hud.time, '6:02 AM');
    assert.equal(normalizeUpdate({ hud: { time: '18:02' } }, { ...options, hudOnly: true }).hud.time, '6:02 PM');
    for (const hudOnly of [true, false]) {
        assert.match(buildTrackerRequest(createWorld(), [], { ...options, hudOnly })[0].content, /6:02 PM/);
    }
});

test('truncated, empty, omitted and failed saves leave the current swipe intact', async () => {
    const { tracker, ctx, state } = host();
    const message = ctx.chat[1];
    Object.assign(message, { swipe_id: 0, swipe_info: [{}] });
    await tracker.update();
    const original = message.extra.wbu_codex;
    assert.match(state.notices[0], /Ana/);
    for (const body of ['{"npcs":[{"name":"Lost"}],"hud":{"time":"8:00 AM"},"locations":[',
        '{"npcs":[],"locations":[]}', '{"npcs":[{"name":"Lost"}]}', '{"hud":{"time":"1 AM"}}']) {
        ctx.generateRaw = async () => body;
        ctx.saveChat = async () => false;
        await tracker.update();
        assert.equal(message.extra.wbu_codex, original);
        assert.equal(message.swipe_info[0].extra.wbu_codex, original);
        assert.equal(state.retry, 1);
        assert.match(state.prompt, /6:02 PM/);
        assert.doesNotMatch(state.prompt, /Lost/);
    }
    assert.match(state.status, /save failed/);
    assert.equal(state.notices.length, 1);
});

test('catch-up with missing HUD stops and Update retries exactly the failed earlier message', async () => {
    const { tracker, ctx, state } = host();
    ctx.chat.push({ mes: 'Latest reply.' });
    const calls = [];
    ctx.generateRaw = async ({ prompt }) => {
        calls.push(JSON.parse(prompt[1].content).excerpts.at(-1).text);
        return JSON.stringify({ npcs: [{ name: 'Ana' }], hud: calls.length > 1 ? { time: '6:02 am' } : undefined });
    };
    await tracker.catchUp(2);
    assert.deepEqual(tracker.timeline().missing, [1, 2]);
    assert.equal(state.retry, 1);
    assert.equal(ctx.chat[1].extra, undefined);
    await tracker.update();
    assert.deepEqual(tracker.timeline().missing, [2]);
    assert.equal(state.retry, undefined);
    await tracker.update();
    assert.deepEqual(calls, ['Ana arrives.', 'Ana arrives.', 'Latest reply.']);
});

test('a failed request cannot retry on an unrelated swipe', async () => {
    const { tracker, ctx, state } = host();
    ctx.chat.push({ mes: 'Newer' });
    const valid = ctx.generateRaw;
    ctx.generateRaw = async () => { throw new Error('Connection lost'); };
    await tracker.catchUp(2);
    assert.equal(state.retry, 1);
    ctx.chat[1].swipe_id = 1;
    ctx.generateRaw = valid;
    await tracker.update();
    assert.deepEqual(tracker.timeline().missing, [1]);
});

test('group speaker changes preserve in-flight results and quick successive group replies get separate updates', async () => {
    const { tracker, ctx } = host();
    ctx.groupId = 'group';
    ctx.characters = [{ avatar: 'A.png' }, { avatar: 'B.png' }];
    ctx.characterId = 0;
    const key = sourceKey(ctx);
    const generate = ctx.generateRaw;
    ctx.generateRaw = async () => {
        ctx.characterId = 1 - ctx.characterId;
        return generate();
    };
    await tracker.update();
    assert.equal(key, sourceKey(ctx));
    assert.ok(ctx.chat[1].extra.wbu_codex);
    ctx.chat.push({ mes: 'A speaks' }, { mes: 'B speaks' });
    tracker.received(2);
    tracker.received(3);
    await new Promise(resolve => setTimeout(resolve, 130));
    assert.deepEqual(tracker.timeline().missing, []);
    assert.deepEqual(tracker.timeline().history.map(item => item.index), [3, 2, 1]);
});

test('chat rename transfers local lore selections and a reused name with different integrity gets no access', () => {
    for (const groupId of [undefined, 'G']) {
        const { ctx } = host();
        Object.assign(ctx, { groupId, characterId: 0, characters: [{ avatar: 'Ana.png' }] });
        ctx.chatMetadata.integrity = 'first';
        const key = sourceKey(ctx);
        const settings = { wbu_codex: { sources: { [key]: { books: ['Town'], updateLore: 'matched', chatIntegrity: 'first' } } } };
        const ui = createSettings({ getContext: () => ctx, settings, save() {} });
        ui.moveChat({ groupId, avatarId: 'Ana.png', oldFileName: 'Arcade.jsonl', newFileName: 'Pier.jsonl' });
        assert.equal(settings.wbu_codex.sources[key], undefined);
        ctx.getCurrentChatId = () => 'Pier';
        assert.deepEqual(ui.getSources().books, ['Town']);
        ctx.chatMetadata.integrity = 'other';
        assert.equal(ui.getSources().updateLore, 'off');
        assert.deepEqual(ui.getSources().books, []);
    }
});

test('HUD-only reports remain inspectable with the panel hidden and still need codex catch-up', async () => {
    const { ctx, tracker, options, state } = host({ hudOnly: true, hud: false });
    await tracker.update();
    options.hudOnly = false;
    tracker.reset();
    assert.deepEqual(tracker.timeline().missing, [1]);
    assert.deepEqual(tracker.timeline().history.map(item => item.index), [1]);
    assert.ok(tracker.historyAt(1).some(change => change.after === '6:02 PM'));
    assert.equal(state.prompt, '');
    ctx.chat[1].mes = 'Edited';
    assert.deepEqual(tracker.timeline().history, []);
});

test('name-only manual profiles survive opening and saving again without changes', async () => {
    const { tracker } = host();
    for (const kind of ['npcs', 'locations']) {
        const clean = { name: 'Sunrise' };
        for (let i = 0; i < 2; i++) {
            const entry = tracker.compute().world[kind][0];
            await tracker.saveDirector(editProfile(kind, entry, clean, ['name', 'notes'], new Set(), tracker.directorOptions()));
            assert.equal(tracker.compute().world[kind][0].name, clean.name);
        }
    }
});

test('manual trackers follow message history and exact time overrides stale scene data', async () => {
    const { ctx, tracker, state } = host();
    await tracker.update();
    ctx.chat.push({ mes: 'Pause', is_user: true });
    await tracker.saveDirector({ changes: [
        { kind: 'hud', field: 'health', value: [{ name: 'Ana', percent: 60 }] },
        { kind: 'hud', field: 'time', value: '06:02' },
    ] }, tracker.directorOptions().anchor);
    assert.equal(state.prior.health[0].percent, 85);
    assert.equal(state.world.hud.health[0].percent, 60);
    assert.match(state.prompt, /6:02 AM/);
    assert.doesNotMatch(state.prompt, /6:02 PM/);
    ctx.chat.pop();
    tracker.refresh();
    assert.equal(state.world.hud.time, '6:02 PM');
    assert.equal(state.world.hud.health[0].percent, 85);
});

test('named setups limit fields, keep custom trackers independent and isolate muted values, visuals and assistants', () => {
    const options = { hud: true, hudTheme: 'aurora', hudTools: ['time', 'custom_mana', 'poses', 'plot'],
        hudConfig: { muted: ['time'], hidden: ['custom_mana'], order: ['custom_mana'], width: 499,
            custom: [{ id: 'custom_mana', label: 'Mana', rule: 'Available magic' }] },
        ignored: { npcs: ['Ana'] }, books: ['Town'], pins: { ana: 'major' }, edits: {}, profile: 'secret' };
    const setup = hudSetup(options);
    assert.deepEqual(Object.keys(setup).sort(), ['hudConfig', 'hudTheme', 'hudTools']);
    assert.equal(setup.hudConfig.width, 499);
    assert.equal(orderedKeys(options)[0], 'custom_mana');
    assert.match(hudSchema(options).custom_mana, /Available magic/);
    const world = { ...createWorld(), scene: { time: '6:02 PM' }, hud: {
        time: '6:02 PM', custom_mana: '19 of 30', poses: [{ name: 'Secret pose', pose: 'sit' }], plot: { fun: 'Secret idea' },
    } };
    for (const hudOnly of [true, false]) {
        const settings = { ...options, hudOnly };
        const text = buildWorldPrompt(world, '', settings);
        assert.match(text, /Mana.*19 of 30/);
        assert.doesNotMatch(text, /6:02 PM|Secret/);
        const prior = buildTrackerRequest(world, [], settings)[1].content;
        assert.match(prior, /6:02 PM/);
        assert.doesNotMatch(prior, /Secret/);
    }
    assert.doesNotMatch(JSON.stringify(buildDraftRequest('npcs', 'brief', world, options)), /6:02 PM|Secret/);
});

test('tight token limits retain meaningful vitals ahead of oversized inventory', async () => {
    const world = { ...createWorld(), hud: { time: '6:02 AM', health: [{ name: 'Ana', percent: 60 }],
        hunger: 'Hungry', thirst: 'Thirsty', inventory: ['x'.repeat(430)] } };
    const options = { hudOnly: true, hudTools: Object.keys(world.hud), tokenBudget: 360 };
    const result = await budgetedPrompt(world, '', options, text => text.length);
    assert.match(result.text, /Ana.*60/);
    assert.match(result.text, /6:02 AM/);
    assert.match(result.text, /Hungry/);
    assert.doesNotMatch(result.text, /xxxx/);
    assert.ok(result.text.length <= 360);
    options.tokenBudget = 20;
    assert.equal((await budgetedPrompt(world, '', options, text => text.length)).text, '');
});

test('ignored names, character aliases and location keys are reversible without rewriting earlier records', () => {
    const message = { mes: 'Ana enters.' };
    const update = { npcs: [{ name: 'Ana', aliases: 'Annie' }], locations: [{ name: 'Hall', keys: 'Great Hall' }] };
    message.extra = { wbu_codex: makeStored(message, update) };
    const options = { ignored: { npcs: ['annie'], locations: ['Great Hall'] } };
    const world = replayWorld([message], { options }).world;
    assert.deepEqual(world.npcs, []);
    assert.deepEqual(world.locations, []);
    assert.equal(normalizeUpdate(update, options), null);
    assert.equal(replayWorld([message]).world.npcs[0].name, 'Ana');
});

test('profile transfer and World Info exports keep names and details without importing internal data', () => {
    const world = { ...createWorld(), npcs: [{ name: 'Ana', aliases: 'Annie', tone: 'Soft', nemesis: 'Future plan', major: true }],
        locations: [{ name: 'Port', keys: 'East Port', vibe: 'Rain' }] };
    const data = profileFile(world);
    assert.doesNotMatch(JSON.stringify(data), /nemesis|major/);
    const book = worldInfoFile(world);
    assert.deepEqual(book.entries[0].key, ['Ana', 'Annie']);
    assert.deepEqual(book.entries[1].key, ['Port', 'East Port']);
    assert.match(book.entries[1].content, /Rain/);
    data.npcs.push({ name: 'Annie' }, { name: 'Bob' }, { name: 'Rita', pins: {}, nemesis: 'Fake', notes: 'Friend' });
    const { changes, skipped } = importPlan(data, createWorld(), { ignored: { npcs: ['Bob'] } });
    assert.equal(changes.length, 3);
    assert.equal(skipped, 2);
    assert.deepEqual(changes[1].value, { name: 'Rita', notes: 'Friend' });
    assert.throws(() => importPlan(book, world, {}), /WBU/);
});

test('long source messages retain their opening evidence and stay within the total history budget', () => {
    for (const size of [6000, 70000]) {
        const messages = [{ mes: 'Earlier' }, { mes: 'Start' + 'a'.repeat(size) + 'End' }];
        const result = historyFor(messages, 1, 2).at(-1).text;
        assert.ok(result.startsWith('Start') && result.endsWith('End') && result.length <= 60000);
    }
});

test('a vague follow-up keeps the last precise clock and a cut-off reply cannot replace it', async () => {
    const { ctx, tracker, state } = host();
    await tracker.update();
    ctx.chat.push({ mes: 'Time passes.' });
    ctx.generateRaw = async () => '{"hud":{"time":"Night","health":[{"name":"Ana","percent":44}]}}';
    await tracker.update();
    assert.equal(state.world.hud.time, '6:02 PM');
    assert.match(state.status, /No new clock/);
    assert.equal(state.world.hud.health[0].percent, 44);
    const record = ctx.chat[2].extra.wbu_codex;
    ctx.generateRaw = async () => '{"hud":{"time":"19:02"},"npcs":[{"name":"Another"';
    await tracker.update();
    assert.equal(ctx.chat[2].extra.wbu_codex, record);
    assert.match(state.status, /Incomplete/);
});
