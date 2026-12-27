import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionFor, historyFor, loreFor, sourceKey, SOURCE_DEFAULTS } from './context.js';
import { createTracker } from './tracker.js';
import { bookFilter, createSettings, searchText, sourceHelp } from './settings.js';

const book = { entries: {
    0: { comment: 'Ari', key: ['Ari'], content: '<Ari>Wears green</Ari>', matchWholeWords: true },
    1: { comment: 'Market', key: ['bazaar'], content: 'Closed on Monday' },
    2: { constant: true, content: 'Always winter' },
    3: { disable: true, key: ['Ari'], content: 'Disabled' },
    4: { enabled: false, constant: true, content: 'Disabled too' },
    5: { key: ['Ari'], selective: true, keysecondary: ['gate', 'dock'], selectiveLogic: 3, content: 'Two keys' },
} };

test('drafts inherit the saved 0.2 profile, can override it or explicitly use the current connection', () => {
    const profiles = [{ id: 'old' }, { id: 'writer' }];
    const settings = { profile: 'old' };
    assert.equal(connectionFor('update', settings, profiles), 'old');
    assert.equal(connectionFor('locations', settings, profiles), 'old');
    settings.characterProfile = 'writer';
    settings.locationProfile = '';
    assert.equal(connectionFor('npcs', settings, profiles), 'writer');
    assert.equal(connectionFor('locations', settings, profiles), '');
    assert.throws(() => connectionFor('update', settings, []), /unavailable/);
});

test('source choices stay local to each chat, character and group', () => {
    const ctx = { characterId: 0, characters: [{ avatar: 'a' }, { avatar: 'b' }], getCurrentChatId: () => 'chat' };
    const key = sourceKey(ctx);
    const settings = { wbu_codex: { sources: { [key]: { draftHistory: 12, books: ['Test'] } } } };
    const ui = createSettings({ settings, getContext: () => ctx });
    assert.equal(ui.getSources().draftHistory, 12);
    assert.equal(ui.getSources().updateHistory, 6);
    ctx.characterId = 1;
    assert.deepEqual(ui.getSources(), SOURCE_DEFAULTS);
    ctx.characterId = 0;
    ctx.groupId = 'group';
    assert.deepEqual(ui.getSources(), SOURCE_DEFAULTS);
    ctx.groupId = null;
    ctx.getCurrentChatId = () => 'second';
    assert.deepEqual(ui.getSources(), SOURCE_DEFAULTS);
});

test('history retains the newest visible messages in order, respects OOC and bounds long prompts', () => {
    const chat = [{ mes: 'Old' }, { is_system: true, mes: 'Hidden' }, { is_user: true, mes: 'OOC: question' },
        { mes: 'Commentary' }, { mes: 'New' }];
    assert.deepEqual(historyFor(chat, 4, 0, true), []);
    assert.deepEqual(historyFor(chat, 4, 0).map(m => m.text), ['New']);
    assert.deepEqual(historyFor(chat, 4, 10).map(m => m.text), ['Old', 'New']);
    const long = Array.from({ length: 100 }, (_, i) => ({ mes: 'x'.repeat(6000) + i }));
    const recent = historyFor(long, 99, 100);
    assert.equal(recent.length, 10);
    assert.ok(recent.at(-1).text.endsWith('99'));
    assert.equal(recent.map(m => m.text).join('').length, 60000);
});

test('lore selection handles constants, keywords, secondary keys, hidden entries and limits', async () => {
    const reads = [];
    const load = async name => { reads.push(name); return book; };
    const lore = (mode, text) => loreFor(mode, ['Cast', 'Cast'], [], text, load);
    assert.equal(await lore('off', 'Ari'), undefined);
    assert.deepEqual(reads, []);
    const match = await lore('matched', 'ari at the gate');
    assert.deepEqual(reads, ['Cast']);
    assert.deepEqual(match.map(e => e.content), ['<Ari>Wears green</Ari>', 'Always winter']);
    assert.equal((await lore('matched', 'Ari guards the gate and dock')).length, 3);
    assert.equal((await lore('matched', 'Ariadne')).length, 1);
    assert.equal((await lore('enabled', '')).length, 4);
    await assert.rejects(loreFor('matched', [], [], '', load), /Select a lorebook/);
    const huge = Array.from({ length: 30 }, () => ({ constant: true, content: 'x'.repeat(5000) }));
    const bounded = await loreFor('enabled', ['A'], [], '', async () => ({ entries: huge }));
    assert.equal(bounded.map(r => r.content).join('').length, 12000);
    assert.ok(bounded.every(r => r.content.length <= 3000));
});

function setup(sources, loadBook = async () => book) {
    const sent = [];
    const ctx = {
        getCurrentChatId: () => 'A', chatMetadata: { wbu_codex: { enabled: true } },
        chat: [{ mes: 'Earlier.' }, { mes: 'Ari enters.' }],
        saveChat: async () => {},
        ConnectionManagerRequestService: {
            sendRequest: async (id, messages) => {
                sent.push({ id, data: JSON.parse(messages[1].content) });
                return '{"npcs":[{"name":"Ari"}],"locations":[{"name":"Square"}]}';
            },
        },
    };
    const state = {};
    const tracker = createTracker({
        getContext: () => ctx, getSources: () => ({ ...SOURCE_DEFAULTS, ...sources }),
        getProfile: task => ({ update: 'fast', npcs: 'cast', locations: 'setting' })[task],
        loadBook, setPrompt: text => { state.prompt = text; },
        render: (_options, _world, status) => { state.status = status; },
    });
    return { tracker, sent, ctx, state };
}

test('requests route independently, drafts match the brief, and raw lore stays out of story context', async () => {
    const sources = { updateHistory: 1, draftHistory: 0, updateLore: 'matched', draftLore: 'matched', books: ['Cast'] };
    const { tracker, sent, state, ctx } = setup(sources);
    await tracker.update();
    await tracker.draft('locations', 'An old bazaar');
    sources.draftHistory = 6;
    sources.draftLore = 'off';
    await tracker.draft('npcs', 'A merchant');
    assert.deepEqual(sent.map(call => call.id), ['fast', 'setting', 'cast']);
    assert.deepEqual(sent[0].data.excerpts.map(m => m.text), ['Ari enters.']);
    assert.deepEqual(sent[0].data.lore.map(e => e.title), ['Ari', '']);
    assert.equal(sent[1].data.excerpts, undefined);
    assert.deepEqual(sent[1].data.lore.map(e => e.title), ['Market', '']);
    assert.equal(sent[2].data.lore, undefined);
    assert.deepEqual(sent[2].data.excerpts.map(m => m.text), ['Earlier.', 'Ari enters.']);
    assert.doesNotMatch(state.prompt + JSON.stringify(ctx.chat), /Wears green|Closed on Monday/);
});

test('unavailable lorebooks and context changes during lookup prevent sending incomplete or stale data', async () => {
    const sources = { books: ['Cast'], updateLore: 'matched', draftLore: 'matched' };
    const failed = setup(sources, async () => null);
    await failed.tracker.update();
    assert.match(failed.state.status, /Could not load/);
    await assert.rejects(failed.tracker.draft('npcs', 'Ari'), /Could not load/);
    assert.equal(failed.sent.length, 0);
    for (const draft of [false, true]) {
        let finish;
        const { tracker, sent } = setup(sources, () => new Promise(resolve => { finish = resolve; }));
        const pending = draft ? tracker.draft('locations', 'Pier') : tracker.update();
        await Promise.resolve();
        tracker.reset();
        finish(book);
        if (draft) await assert.rejects(pending, /changed/);
        else await pending;
        assert.equal(sent.length, 0);
    }
});

test('menu explains which task can read books and which text triggers keyword matches', () => {
    const help = patch => sourceHelp({ ...SOURCE_DEFAULTS, ...patch });
    assert.equal(help({}).readers, '');
    assert.equal(help({}).updates, '');
    assert.equal(help({}).drafts, '');
    const updates = help({ updateLore: 'matched', updateHistory: 1 });
    assert.match(updates.readers, /Only codex/);
    assert.match(updates.caption, /Select a lorebook/);
    assert.match(updates.updates, /latest reply/);
    const drafts = help({ draftLore: 'matched', books: ['Cast'] });
    assert.match(drafts.readers, /Only new profiles/);
    assert.doesNotMatch(drafts.caption, /Select a lorebook/);
    assert.match(drafts.drafts, /your description/);
    assert.doesNotMatch(drafts.drafts, /messages/);
    const shared = help({ draftLore: 'matched', draftHistory: 6, updateLore: 'enabled' });
    assert.match(shared.readers, /same books/);
    assert.match(shared.drafts, /description or the selected messages/);
    assert.match(shared.updates, /spoilers/);
});

test('lorebook search matches partial names, accents, literal symbols and selected books only', () => {
    const title = searchText('Café [West] — City Guide');
    assert.equal(bookFilter(' gui   CAFE ', false)(title, false), true);
    assert.equal(bookFilter('café [', false)(title, true), true);
    assert.equal(bookFilter('west', true)(title, false), false);
    assert.equal(bookFilter('west', true)(title, true), true);
    assert.equal(bookFilter('east', true)(title, true), false);
    assert.equal(bookFilter(' ', false)(title, false), true);
    assert.equal(bookFilter('東京', false)(searchText('東京の本'), false), true);
});

function characterHost() {
    const ctx = {
        characters: [{ avatar: 'pilot.png', name: 'Ari' }, { avatar: 'other.png', name: 'Ari' }],
        characterId: 0, groupId: null, chat: [{ mes: 'Hello' }], chatMetadata: { integrity: 'original' },
        id: 'first', getCurrentChatId: () => ctx.id,
        saves: 0, saveMetadata: async () => { ctx.saves++; },
    };
    const settings = { wbu_codex: { profile: 'writer', sources: {} } };
    const connect = () => createSettings({ settings, getContext: () => ctx, save: () => {} });
    function open(id) {
        ctx.id = id;
        ctx.chatMetadata = { integrity: id };
    }
    return { ctx, settings, connect, open };
}

test('character defaults copy preferences and lore access once, never story state or a chat pause', async () => {
    const { ctx, settings, connect, open } = characterHost();
    const ui = connect();
    const setup = {
        enabled: true, mode: 'roleplay', frequency: 3, tokenBudget: 530, inject: false,
        hudOnly: true, hud: false, hudTheme: 'aurora', hudTools: ['hunger', 'thirst', 'plot'], alife: true, news: true, nemesis: false,
    };
    ctx.chatMetadata.wbu_codex = { ...setup, paused: true, changes: [{ name: 'Secret' }], edits: { npcs: {} }, pins: { ari: 'major' } };
    const sources = { books: ['Cast', 'Places'], updateHistory: 12, draftHistory: 3, updateLore: 'matched', draftLore: 'enabled' };
    settings.wbu_codex.sources[sourceKey(ctx)] = sources;
    settings.wbu_codex.keepEnabled = true;
    ui.remember(true);
    assert.equal(ctx.saves, 0);
    open('second');
    const reload = connect();
    assert.equal(await reload.inherit(), true);
    assert.deepEqual(ctx.chatMetadata, { integrity: 'second', wbu_codex: setup });
    assert.deepEqual(reload.getSources(), sources);
    assert.equal(await reload.inherit(), false);
    assert.equal(ctx.saves, 1);
    ctx.chatMetadata.wbu_codex.hudTools.push('health');
    reload.getSources().books.pop();
    assert.equal(sources.books.length, 2);
    open('third');
    assert.equal(await reload.inherit(), true);
    assert.deepEqual(ctx.chatMetadata.wbu_codex, setup);
    assert.deepEqual(reload.getSources(), sources);
    assert.equal(settings.wbu_codex.profile, 'writer');
});

test('defaults follow avatar identity, exclude groups and unselected cards, and can be removed', async () => {
    const { ctx, connect, open } = characterHost();
    const ui = connect();
    assert.equal(await ui.inherit(), false);
    ui.remember(true);
    open('new');
    ctx.characterId = 1;
    assert.equal(await ui.inherit(), false);
    ctx.characters.reverse();
    ctx.groupId = 'group';
    assert.equal(await ui.inherit(), false);
    ctx.groupId = null;
    ctx.characters[1].avatar = '';
    assert.equal(await ui.inherit(), false);
    ctx.characters[1].avatar = 'pilot.png';
    assert.equal(await ui.inherit(), true);
    ui.remember(false);
    open('another');
    assert.equal(await ui.inherit(), false);
    ui.remember(true);
    ui.moveCard('pilot.png', 'renamed.png');
    ctx.characters[1].avatar = 'renamed.png';
    open('next');
    assert.equal(await ui.inherit(), true);
    ui.moveCard('renamed.png');
    open('last');
    assert.equal(await ui.inherit(), false);
});

test('existing chat data and local access rules take precedence over defaults', async () => {
    const { ctx, settings, connect, open } = characterHost();
    const ui = connect();
    settings.wbu_codex.sources[sourceKey(ctx)] = { updateLore: 'enabled', books: ['Original'] };
    ui.remember(true);
    open('existing');
    ctx.chatMetadata.wbu_codex = { mode: 'director' };
    assert.equal(await ui.inherit(), false);
    assert.deepEqual(ui.getSources(), SOURCE_DEFAULTS);
    open('restricted');
    settings.wbu_codex.sources[sourceKey(ctx)] = { updateLore: 'off' };
    assert.equal(await ui.inherit(), false);
    open('cleared');
    ctx.chatMetadata.tainted = true;
    ctx.chat = [];
    assert.equal(await ui.inherit(), false);
    open('old');
    ctx.chat = [{ mes: 'Greeting' }, { is_user: true, mes: 'Hi' }];
    assert.equal(await ui.inherit(), false);
    assert.equal(ctx.saves, 0);
});

test('only changed preferences become defaults, with lore permissions tied to their own book selection', async () => {
    const { ctx, settings, connect, open } = characterHost();
    const ui = connect();
    settings.wbu_codex.sources[sourceKey(ctx)] = { updateLore: 'matched', books: ['Cast'] };
    ctx.chatMetadata.wbu_codex = { enabled: true, hud: true, hudSetup: 'roleplayFancy' };
    ui.remember(true);
    open('old');
    ctx.chatMetadata.wbu_codex = { mode: 'roleplay', hud: false, paused: true };
    ui.rememberChanges({ mode: 'roleplay', paused: true });
    settings.wbu_codex.sources[sourceKey(ctx)] = { draftHistory: 6 };
    ui.rememberChanges({ draftHistory: 6 }, 'sources');
    open('new');
    await ui.inherit();
    assert.equal(ctx.chatMetadata.wbu_codex.mode, 'roleplay');
    assert.equal(ctx.chatMetadata.wbu_codex.hudTheme, 'aurora');
    assert.ok(ctx.chatMetadata.wbu_codex.hudTools.includes('hunger'));
    assert.equal(ctx.chatMetadata.wbu_codex.enabled, true);
    assert.equal(ctx.chatMetadata.wbu_codex.paused, undefined);
    assert.equal(ui.getSources().draftHistory, 6);
    assert.deepEqual(ui.getSources().books, ['Cast']);
    settings.wbu_codex.sources[sourceKey(ctx)] = { draftLore: 'enabled', books: ['Port'] };
    ui.rememberChanges({ books: ['Port'] }, 'sources');
    open('next');
    await ui.inherit();
    assert.deepEqual(ui.getSources().books, ['Port']);
    assert.equal(ui.getSources().updateLore, 'off');
    assert.equal(ui.getSources().draftLore, 'enabled');
});

test('failed inheritance rolls back the target chat and its local permissions without losing defaults', async () => {
    const { ctx, settings, connect, open } = characterHost();
    const ui = connect();
    settings.wbu_codex.sources[sourceKey(ctx)] = { updateLore: 'matched', books: ['Cast'] };
    ui.remember(true);
    open('new');
    ctx.saveMetadata = async () => { throw Error('offline'); };
    await assert.rejects(ui.inherit(), /offline/);
    assert.deepEqual(ctx.chatMetadata, { integrity: 'new' });
    assert.deepEqual(ui.getSources(), SOURCE_DEFAULTS);
    ctx.saveMetadata = async () => {};
    assert.equal(await ui.inherit(), true);
    assert.deepEqual(ui.getSources().books, ['Cast']);
});
