import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStored, replayWorld, normalizeUpdate, createWorld, overrideKey } from './core.js';
import { buildTrackerRequest, buildWorldPrompt } from './prompt.js';
import { suggestions, cleanIdentity } from './identity.js';
import { createTracker } from './tracker.js';

const actor = { name: 'The Fox', role: 'Ferryman', condition: 'Hurt', tone: 'Quiet',
    alife: 'Follow Mara', nemesis: 'Watch the pier', bonds: ['Mara — trusts her'] };
const witness = { name: 'Mara', bonds: ['The Fox — distrusts him'] };
const reveal = { kind: 'npcs', from: 'The Fox', name: 'Elias Vale', status: 'confirmed',
    knownBy: ['Mara'], evidence: 'The Fox is Elias Vale.' };
const opts = { alife: true, nemesis: true };

function record(mes, raw, options = opts) {
    const message = { mes };
    const update = normalizeUpdate(raw, options);
    message.extra = { wbu_codex: makeStored(message, { ...update, identityVersion: 1 }) };
    return message;
}
function first() {
    return record('Mara meets The Fox.', { npcs: [actor, witness], scene: { npcs: [actor.name, 'Mara'] } });
}
function discovered() {
    return record('The Fox is Elias Vale. Mara knows.', {
        identities: [reveal], scene: { npcs: ['The Fox', 'Mara'] },
        npcs: [{ name: 'Elias Vale', condition: 'Recovered', changeReason: 'Mara helped' }],
    });
}
function read(chat, options = opts) {
    return replayWorld(chat, { options }).world;
}

test('a reveal preserves identity, memories, pins, locks, stats and both direction-specific relationships', () => {
    const chat = [first()];
    const before = read(chat).npcs[0];
    chat[0].extra.wbu_director = {
        pins: { thefox: 'major' }, edits: { npcs: { thefox: { name: 'The Fox', tone: 'Locked' } } },
    };
    chat.push(discovered());
    const { world, pins, edits } = replayWorld(chat, { options: opts });
    const [npc, mara] = world.npcs;
    assert.equal(world.npcs.length, 2);
    assert.equal(npc.id, before.id);
    assert.equal(npc.firstSeen, 0);
    assert.equal(npc.identity.at, 1);
    assert.equal(npc.name, 'Elias Vale');
    assert.equal(npc.aliases, 'The Fox');
    assert.deepEqual(npc.identity.knownBy, ['Mara']);
    assert.equal(npc.tone, 'Locked');
    assert.equal(pins[overrideKey(npc, pins)], 'major');
    assert.equal(edits.npcs.eliasvale.tone, 'Locked');
    assert.equal(npc.alife, actor.alife);
    assert.equal(npc.nemesis, actor.nemesis);
    assert.deepEqual(npc.bonds, actor.bonds);
    assert.deepEqual(mara.bonds, ['Elias Vale — distrusts him']);
    assert.ok(npc.events.some(e => e.field === 'condition' && e.before === 'Hurt' && e.after === 'Recovered' && e.reason === 'Mara helped'));
    chat.push(record('The Fox returns', { npcs: [{ name: 'The Fox', want: 'Rest' }] }));
    assert.equal(read(chat).npcs[0].want, 'Rest');
    assert.equal(read(chat).npcs[0].name, 'Elias Vale');
    assert.equal(read(chat).npcs.length, 2);
});

test('a later confirmed link collapses two existing profiles while a rejected suggestion remains separate', () => {
    const chat = [first(), record('An innkeeper remembers the name.', {
        npcs: [{ name: 'Elias Vale', look: 'Tall', aliases: 'The Fox', memories: ['Crossed the bay'] }],
    })];
    const prior = read(chat);
    assert.equal(prior.npcs.length, 3);
    const [fox, , real] = prior.npcs;
    assert.equal(suggestions(fox, prior.npcs, 'npcs')[0].other.id, real.id);
    assert.equal(real.relevance, 'Background');
    chat.push(discovered());
    const current = read(chat);
    assert.equal(current.npcs.length, 2);
    assert.equal(current.npcs[0].look, 'Tall');
    assert.equal(current.npcs[0].role, 'Ferryman');
    assert.deepEqual(current.npcs[0].memories, ['Crossed the bay']);
    chat[1].extra.wbu_director = { changes: [{ kind: 'npcs', name: real.name, field: '$separate', value: fox.id }] };
    const separate = read(chat);
    assert.equal(separate.npcs.length, 3);
    assert.deepEqual(suggestions(separate.npcs[0], separate.npcs, 'npcs'), []);
    assert.deepEqual(JSON.parse(buildTrackerRequest(separate, [], {})[1].content).keepSeparate, [['Elias Vale', 'The Fox']]);
});

test('shared aliases do not select the first profile, create a third profile or mark both people as active', () => {
    const chat = [record('Two foxes', { npcs: [{ name: 'Ren', aliases: 'Fox' }, { name: 'Robin', aliases: 'Fox' }] }),
        record('Fox enters', { scene: { npcs: ['Fox'] }, npcs: [{ name: 'Fox', want: 'Gold' }] })];
    const world = read(chat);
    assert.equal(world.npcs.length, 2);
    assert.ok(world.npcs.every(n => !n.want && n.relevance !== 'Active'));
    assert.ok(suggestions(world.npcs[0], world.npcs, 'npcs').length);
});

test('claims, unknown identities, lies and unsupported confirmations cannot relabel an NPC', () => {
    for (const status of ['suspected', 'claimed', 'false', 'unknown', 'confirmed']) {
        const link = { ...reveal, status };
        const chat = [first(), record('A stranger speculates.', {
            identities: [link], npcs: [{ name: 'The Fox', fullName: reveal.name, aliases: reveal.name }, { name: reveal.name }],
        })];
        const world = read(chat);
        assert.equal(world.npcs.length, 2);
        assert.equal(world.npcs[0].name, 'The Fox');
        assert.equal(world.npcs[0].fullName, undefined);
        assert.equal(world.npcs[0].aliases, undefined);
        assert.equal(world.npcs[0].identity.status, status === 'confirmed' ? 'suspected' : status);
    }
    assert.equal(cleanIdentity({ ...reveal, kind: 'news' }), null);
    assert.equal(cleanIdentity({ ...reveal, status: 'guess' }), null);
});

test('a reveal without witnesses stays out of structured story names and remains available for updates', () => {
    const chat = [first(), discovered()];
    const known = buildWorldPrompt(read(chat), 'The Fox');
    assert.match(known, /Known only to Mara/);
    chat.push(record('Mara leaves.', { scene: { npcs: ['The Fox', 'Lio'] },
        npcs: [{ name: 'Lio', bonds: ['Elias Vale — fears him'] }] }));
    const privateWorld = read(chat);
    const text = buildWorldPrompt(privateWorld, 'Lio and The Fox');
    assert.match(text, /The Fox/);
    assert.doesNotMatch(text, /Elias/);
    assert.match(JSON.parse(buildTrackerRequest(privateWorld, [], {})[1].content).prior, /Elias Vale/);
    assert.equal(privateWorld.npcs[0].name, 'Elias Vale');
    chat.push(record(reveal.evidence, { identities: [{ ...reveal, public: true }] }));
    assert.match(buildWorldPrompt(read(chat), 'The Fox'), /Elias Vale/);
});

test('place reveals support multiple names without treating ordinary location keywords as identity links', () => {
    const chat = [record('Arrived.', { locations: [{ name: 'Old House', keys: 'Ruins', layout: 'Two wings' }],
        scene: { location: 'Old House' } })];
    const original = read(chat).locations[0];
    const place = { kind: 'locations', from: 'Old House', name: 'Royal Palace', status: 'confirmed',
        evidence: 'Old House was the Royal Palace.', public: true };
    chat.push(record(place.evidence, { identities: [place], locations: [{ name: 'Royal Palace', rules: ['No trespassing'] }] }));
    chat.push(record('Back again', { locations: [{ name: 'Old House', vibe: 'Dusty' }, { name: 'Ruins' }] }));
    const world = read(chat);
    assert.equal(world.locations.length, 2);
    assert.equal(world.locations[0].id, original.id);
    assert.equal(world.locations[0].layout, original.layout);
    assert.match(world.locations[0].keys, /Old House/);
    assert.equal(world.locations[0].vibe, 'Dusty');
    assert.equal(world.scene.location, 'Royal Palace');
    assert.ok(world.locations[0].events.some(e => e.field === 'rules'));
});

test('swipes, edited text, and rewinds discard identity events without modifying stored input', () => {
    const chat = [first(), discovered()];
    const copy = structuredClone(chat);
    const cache = { replaceRecords: true };
    const get = () => replayWorld(chat, { cache }).world.npcs[0];
    const id = get().id;
    assert.equal(get().identity.status, 'confirmed');
    assert.deepEqual(chat, copy);
    const reply = chat[1];
    reply.swipe_id = 0;
    reply.extra.wbu_codex.swipe = 0;
    reply.swipe_info = [{ extra: reply.extra }, {}];
    reply.swipe_id = 1;
    assert.equal(get().name, 'The Fox');
    reply.swipe_id = 0;
    assert.equal(get().name, 'Elias Vale');
    reply.mes = 'Retcon';
    assert.equal(get().name, 'The Fox');
    chat.pop();
    assert.equal(get().id, id);
    assert.equal(get().identity, undefined);
    assert.equal(get().events, undefined);
});

test('one-way bonds upsert by name, memories accumulate and facts work without simulation', () => {
    const chat = [first(), record('A rescue', { npcs: [{ name: 'The Fox', memories: ['The bridge'], secrets: ['Hidden key'],
        bonds: ['Mara — trusts her completely', 'Noel — owes him'], knows: 'Tide', wrongBelief: 'Land ahead' }] }),
        record('A loss', { npcs: [{ name: 'The Fox', bonds: ['Noel — mourns him'], memories: ['The bridge', 'The wreck'] }] })];
    const world = read(chat, {});
    assert.deepEqual(world.npcs[0].bonds, ['Mara — trusts her completely', 'Noel — mourns him']);
    assert.deepEqual(world.npcs[0].memories, ['The bridge', 'The wreck']);
    assert.deepEqual(world.npcs[0].secrets, ['Hidden key']);
    assert.equal(world.npcs[0].alife, undefined);
    assert.equal(world.npcs[1].bonds[0], 'The Fox — distrusts him');
    assert.match(buildWorldPrompt(world, 'The Fox'), /trusts her completely/);
});

test('archive after 30 full updates skips pinned and present NPCs and excludes inactive profiles from simulation', () => {
    const chat = [record('Meeting', { npcs: [actor, witness, { name: 'Rowan', lifeState: 'missing' }, { name: 'Iris', lifeState: 'deceased', alife: 'Ghost' }] })];
    for (let i = 0; i < 30; i++) chat.push(record('Later ' + i, { scene: { location: 'Inn', npcs: ['Mara'] } }));
    const { world } = replayWorld(chat, { options: opts, pins: { rowan: 'major' } });
    assert.equal(world.npcs[0].archived, true);
    assert.equal(world.npcs[1].relevance, 'Active');
    assert.equal(world.npcs[1].archived, false);
    assert.equal(world.npcs[2].relevance, 'Missing');
    assert.equal(world.npcs[2].archived, false);
    assert.equal(world.npcs[3].relevance, 'Deceased');
    const request = JSON.parse(buildTrackerRequest(world, [], opts)[1].content);
    // Mara still remembers The Fox. Her own relationship stays available.
    assert.match(request.prior, /The Fox — distrusts him/);
    assert.doesNotMatch(request.prior, /Ferryman|Watch the pier|Follow Mara|Ghost/);
    assert.doesNotMatch(JSON.stringify(request.offstage), /The Fox|Iris/);
    assert.match(buildWorldPrompt(world, 'The Fox arrives'), /Ferryman/);
    chat.pop();
    assert.equal(read(chat).npcs[0].archived, false);
});

test('manual reveals are message-bound and do not require AI calls or change the HUD-only schema', async () => {
    const ctx = { chat: [first(), { mes: 'My note', is_user: true }], chatMetadata: { wbu_codex: { enabled: true } },
        getCurrentChatId: () => 'one', saveChat: async () => {} };
    const tracker = createTracker({ getContext: () => ctx, getProfile: () => '', setPrompt() {}, render() {} });
    const patch = { kind: 'npcs', name: 'The Fox', field: '$identity', value: { name: 'Elias', status: 'confirmed', public: true } };
    await tracker.saveDirector({ changes: [patch] }, tracker.directorOptions().anchor);
    assert.equal(tracker.compute().world.npcs[0].name, 'Elias');
    ctx.chat.pop();
    tracker.refresh();
    assert.equal(tracker.compute().world.npcs[0].name, 'The Fox');
    const req = buildTrackerRequest(createWorld(), [], { hudOnly: true, hudTools: ['time'] });
    assert.doesNotMatch(JSON.stringify(req), /identities|lifeState|bonds/);
});

test('manual profiles retain their original IDs when later observed and revealed', () => {
    for (const baseline of [true, false]) {
        const edits = { npcs: { thefox: { name: 'The Fox', tone: 'Locked' } } };
        const chat = baseline ? [] : [{ is_user: true, mes: 'My notes', extra: { wbu_director: { edits } } }];
        const get = () => replayWorld(chat, { edits: baseline ? edits : {} }).world.npcs[0];
        const original = get();
        assert.equal(original.firstSeen, baseline ? -1 : 0);
        chat.push(first());
        assert.equal(get().id, original.id);
        chat.push(discovered());
        assert.equal(get().id, original.id);
        assert.equal(get().firstSeen, original.firstSeen);
        assert.equal(get().name, 'Elias Vale');
        assert.equal(get().tone, 'Locked');
    }
});

test('private place names do not mask unrelated NPCs with the same name', () => {
    const chat = [record('Atlas enters the museum.', {
        npcs: [{ name: 'Atlas', role: 'Guide' }], locations: [{ name: 'The Museum' }],
        scene: { npcs: ['Atlas'], location: 'The Museum' },
    }), record('The Museum is Atlas.', { identities: [{ kind: 'locations', from: 'The Museum', name: 'Atlas',
        status: 'confirmed', evidence: 'The Museum is Atlas.' }] })];
    const text = buildWorldPrompt(read(chat), 'Atlas');
    assert.match(text, /<Atlas_identity>/);
    assert.match(text, /"location":"The Museum"/);
    assert.match(text, /"npcs":\["Atlas"\]/);
});

test('a real tracker response applies a reveal in one request, including after reloading', async () => {
    const chat = [first(), { mes: reveal.evidence }];
    const ctx = { chat, chatMetadata: { wbu_codex: { enabled: true } }, getCurrentChatId: () => 'new',
        saveChat: async () => {}, generateRaw: async () => JSON.stringify({ identities: [reveal] }) };
    const tracker = createTracker({ getContext: () => ctx, getProfile: () => '', setPrompt() {}, render() {} });
    const original = tracker.compute().world.npcs[0];
    await tracker.update();
    const result = read(JSON.parse(JSON.stringify(chat))).npcs[0];
    assert.equal(result.id, original.id);
    assert.equal(result.name, reveal.name);
    assert.equal(result.firstSeen, 0);
    assert.equal(chat[1].extra.wbu_codex.update.identityVersion, 1);
});

test('review preference is recorded per update and stops automatic collapse of existing profiles', async () => {
    const chat = [first(), record('A traveler.', { npcs: [{ name: 'Elias Vale' }] }), { mes: reveal.evidence }];
    const ctx = { chat, chatMetadata: { wbu_codex: { enabled: true, reviewMerges: true } }, getCurrentChatId: () => 'review',
        saveChat: async () => {}, generateRaw: async () => JSON.stringify({ identities: [reveal] }) };
    const tracker = createTracker({ getContext: () => ctx, getProfile: () => '', setPrompt() {}, render() {} });
    await tracker.update();
    assert.equal(chat[2].extra.wbu_codex.update.reviewMerges, true);
    ctx.chatMetadata.wbu_codex.reviewMerges = false;
    const world = read(JSON.parse(JSON.stringify(chat)));
    assert.equal(world.npcs.length, 3);
    assert.equal(suggestions(world.npcs[0], world.npcs, 'npcs')[0].other.name, 'Elias Vale');
    await tracker.update();
    assert.equal(read(chat).npcs.length, 2);
});

test('conflicting confirmations, mixed claims and incompatible life states require review', () => {
    const second = { ...reveal, name: 'Captain', evidence: 'The Fox is Captain.' };
    for (const other of [second, { ...reveal, status: 'false' }]) {
        const world = read([first(), record(reveal.evidence + ' ' + second.evidence, { identities: [reveal, other] })]);
        assert.equal(world.npcs[0].name, 'The Fox');
    }
    const world = read([first(), record('News arrives.', { npcs: [
        { name: 'The Fox', lifeState: 'alive' }, { name: 'Elias Vale', lifeState: 'deceased' },
    ] }), discovered()]);
    assert.equal(world.npcs.length, 3);
});

test('a full name in recent text does not select another person sharing the first name', () => {
    const world = read([record('They meet.', { npcs: [{ name: 'Tomas Grey', tone: 'Whispers' }, { name: 'Tomas Vale', tone: 'Shouts' }] })]);
    const body = buildWorldPrompt(world, 'Tomas Grey arrived.');
    assert.match(body, /Whispers/);
    assert.doesNotMatch(body, /Shouts/);
    assert.doesNotMatch(buildWorldPrompt(world, 'Tomas arrived.'), /Shouts|Whispers/);
});

test('two private reveals keep independent witnesses through rewind and public disclosure', () => {
    const next = { ...reveal, from: 'Elias Vale', name: 'Rowan Moss', evidence: 'Elias Vale is Rowan Moss.', knownBy: ['Lio'] };
    const chat = [first(), discovered(), record(next.evidence, { identities: [next], npcs: [{ name: 'Lio' }] })];
    const scene = (...cast) => record('On the ferry.', { scene: { npcs: ['The Fox', ...cast] } });
    const view = (...cast) => buildWorldPrompt(read([...chat, scene(...cast)]), 'The Fox');
    assert.match(view(), /The Fox/);
    assert.doesNotMatch(view(), /Elias|Rowan/);
    assert.match(view('Mara'), /Elias Vale/);
    assert.doesNotMatch(view('Mara'), /Rowan/);
    assert.match(view('Lio'), /Rowan Moss/);
    assert.doesNotMatch(view('Lio'), /Elias/);
    assert.match(buildWorldPrompt(read(chat.slice(0, 2)), 'The Fox'), /Known only to Mara/);
    chat.push(record(next.evidence, { identities: [{ ...next, public: true }] }));
    assert.match(view(), /Rowan Moss/);
    assert.doesNotMatch(view(), /Elias/);
});

test('pins and locks keep similar spellings distinct and compact legacy edits follow their named owner', () => {
    const chat = [record('Passengers.', { npcs: [{ name: 'Jin Sun' }, { name: 'Jinsun' }, { name: 'Renée' }, { name: 'Renee' }] })];
    chat[0].extra.wbu_director = {
        pins: { jinsun: 'major', 'renée': 'major' },
        edits: { npcs: { jinsun: { name: 'Jin Sun', tone: 'Quiet' }, 'renée': { name: 'Renée', tone: 'Loud' } } },
    };
    const roster = read(chat).npcs;
    assert.deepEqual(roster.map(n => n.major), [false, true, true, false]);
    assert.deepEqual(roster.map(n => n.tone), ['Quiet', undefined, 'Loud', undefined]);
    assert.equal(overrideKey(roster[0], chat[0].extra.wbu_director.pins, roster), undefined);
    assert.equal(overrideKey(roster[1], chat[0].extra.wbu_director.edits.npcs), undefined);
});
