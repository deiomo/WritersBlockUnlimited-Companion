import assert from 'node:assert/strict';
import test from 'node:test';
import { makeStored, readTrackerReply, recentText, replayWorld, storyText } from './core.js';
import { buildTrackerRequest, buildWorldPrompt, isMentioned } from './prompt.js';

function tracked(mes, data) {
    const message = { mes };
    message.extra = { wbu_codex: makeStored(message, data) };
    return message;
}

const story = {
    scene: { location: 'The Glasshouse', npcs: ['Ari'] },
    npcs: [{ name: 'Ari', voice: 'Speaks in clipped phrases', alife: 'repairing the boat', nemesis: 'blames Ira' }],
    locations: [{ name: 'The Glasshouse', layout: 'Two exits', alife: 'walls failing', nemesis: 'site of the feud' }],
    alife: { goals: ['Ari — collect the fare'] },
    news: [{ name: 'Storm', type: 'Rumour', event: 'Gale incoming' }],
};

test('independent optional systems filter storage, replay, tracker request and story prompt', () => {
    const cache = {};
    const chat = [tracked('Ari arrives.', story)];
    for (const alife of [true, false]) for (const nemesis of [true, false]) for (const news of [true, false]) {
        const options = { alife, nemesis, news };
        const { world } = replayWorld(chat, { cache, options });
        const parsed = readTrackerReply(JSON.stringify(story), options).update;
        const prompt = buildWorldPrompt(world, '', options);
        assert.match(prompt, /clipped phrases/);
        assert.match(prompt, /Two exits/);
        assert.equal(world.npcs[0].major, alife);
        const request = JSON.stringify(buildTrackerRequest(world, [], options));
        for (const text of [prompt, request, JSON.stringify(parsed), JSON.stringify(world)]) {
            for (const word of ['repairing the boat', 'walls failing', 'collect the fare']) assert.equal(text.includes(word), alife);
            for (const word of ['blames Ira', 'site of the feud']) assert.equal(text.includes(word), nemesis);
            assert.equal(text.includes('Gale incoming'), news);
        }
        assert.equal(/a-?life/i.test(request), alife);
        assert.equal(/nemesis/i.test(request), nemesis);
    }
    assert.deepEqual(chat[0].extra.wbu_codex.update, story);
});

test('WBU Director’s Notes survive while plans, pitches and proposed choices stay out', () => {
    const text = '[PLAN]discard[/PLAN]Ari is waiting.\n<trk><ch>Arrival</ch><lc>Port</lc><cs>Ari: seated</cs><sx>discard</sx></trk>'
        + '<details><summary>📍 Plot Director (click me!)</summary>discard</details>'
        + '<details><summary>Story Notes </summary>Setting: Port\n(SUBTEXT)discard</details>'
        + '\n1. discard\n2. discard\n3. discard\n4. discard\n5. discard';
    const cleaned = storyText(text);
    assert.match(cleaned, /Ari is waiting/);
    assert.match(cleaned, /Chapter: Arrival/);
    assert.match(cleaned, /Setting: Port/);
    assert.doesNotMatch(cleaned, /discard/);
    const chat = [{ is_user: true, mes: 'Bring in Ari.' }, { mes: text }, { is_user: true, mes: '[OOC] question' },
        { mes: 'answer' }, { is_system: true, mes: 'hidden' }];
    assert.deepEqual(recentText(chat, 4, 6), [{ source: 'direction', text: 'Bring in Ari.' }, { source: 'story', text: cleaned }]);
});

test('canonical names, aliases, multilingual mentions and recurring character tiers', () => {
    const chat = [tracked('1', story), tracked('2', { npcs: [{ name: 'Ari Storm', traits: 'steady' }], scene: { location: 'Inn', npcs: ['Ari'] } }),
        tracked('3', { npcs: [{ name: 'Ari', physiology: 'short' }], scene: { location: 'Home', npcs: ['Ari Storm'] } })];
    const { world } = replayWorld(chat);
    assert.equal(world.npcs.length, 1);
    assert.equal(world.npcs[0].name, 'Ari Storm');
    assert.equal(world.npcs[0].tone, story.npcs[0].voice);
    assert.equal(world.npcs[0].majorWhy, 'recurring');
    assert.equal(replayWorld(chat, { pins: { aristorm: 'minor' } }).world.npcs[0].major, false);
    assert.ok(isMentioned(world.npcs[0], 'Ari waves.'));
    assert.ok(!isMentioned(world.npcs[0], 'Arid plains'));
    assert.ok(isMentioned({ name: '美香' }, '美香は誰？'));
    chat.push(tracked('4', { npcs: [{ name: 'Ari Snow' }] }));
    assert.equal(replayWorld(chat).world.npcs.length, 2);
});

test('edits, deletions, swipes and restored history invalidate the replay cache', () => {
    const cache = {};
    const original = tracked('Glasshouse', story);
    const chat = [original, { mes: 'Next.' }, { mes: 'Again.' }];
    const read = () => replayWorld(chat, { cache }).world;
    assert.equal(read().locations.length, 1);
    original.mes = 'Different';
    assert.equal(read().locations.length, 0);
    original.mes = 'Glasshouse';
    assert.equal(read().locations.length, 1);
    chat[0] = tracked('Elsewhere', { locations: [{ name: 'Pier' }] });
    assert.equal(read().locations[0].name, 'Pier');
    chat.shift();
    assert.equal(read().locations.length, 0);
});

test('director overrides survive new updates and leave other fields automatic', () => {
    const edits = { npcs: { ari: { name: 'Ari', voice: 'Soft' } }, locations: { bay: { name: 'Bay', region: 'North' } } };
    const chat = [tracked('1', story), tracked('2', { npcs: [{ name: 'Ari', voice: 'Loud', traits: 'Timid' }] })];
    const { world } = replayWorld(chat, { edits });
    assert.equal(world.npcs[0].tone, 'Soft');
    assert.equal(world.npcs[0].tags[0], 'Timid');
    assert.match(buildWorldPrompt(world, 'Bay'), /North/);
    assert.equal(replayWorld(chat).world.npcs[0].tone, 'Loud');
});

test('malformed JSON, code fences, explicit empty updates and ignored reasoning', () => {
    assert.equal(readTrackerReply('no JSON').update, null);
    assert.equal(readTrackerReply('<think>{"npc":{"name":"guess"}}</think>').update, null);
    const reply = readTrackerReply('```json\n{"characters":[{"name":"<b>Ari</b>",}],}\n```');
    assert.equal(reply.update.npcs[0].name, 'Ari');
    assert.ok(readTrackerReply('{"npcs":[{"name":"Ira"}], "locations":[').truncated);
    assert.deepEqual(readTrackerReply('{"npcs":[],"locations":[]}').update.locations, []);
});
