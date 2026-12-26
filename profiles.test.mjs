import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStored, normalizeUpdate, replayWorld } from './core.js';
import { profileText, profileFields, LISTS } from './profiles.js';
import { buildTrackerRequest, buildDraftRequest, buildWorldPrompt, isMentioned, relatedNotes } from './prompt.js';

const options = { alife: true, nemesis: true, news: true };
const npc = {
    name: 'Ari Vale', fullName: 'Ariadne Vale', aliases: 'Red, Ferrywoman', role: 'Pilot',
    statusWhere: 'At the dock', statusFeel: 'Wary', tags: ['Precise', 'Taciturn'],
    triggers: ['When cornered, checks every exit.'], knows: 'The channel', wrongBelief: 'The port is safe',
    tone: 'Dry', dialogue: ['“Not in this fog.”', '“Tomorrow.”'], want: 'Recover the ledger',
    alife: 'Might check the pier', nemesis: 'May mislead the inspector',
};
const location = {
    name: 'East Pier', type: 'Quay', scale: 'building', partOf: 'Bay', keys: 'Salt Gate, Old Quay',
    vibe: 'Bitter salt', access: 'Toll gate', traffic: 'Busy at dusk', actions: ['Fish', 'Hide'],
    objects: ['Bell'], people: ['Ari — pilot'], rules: ['No fire'], time: 'Floods at noon',
    layout: 'Long stairs', alife: 'Fishing boats may dock', nemesis: 'Inspector may watch',
};
function saved(data) {
    const m = { mes: 'Ari Vale at East Pier' };
    m.extra = { wbu_codex: makeStored(m, data) };
    return m;
}

test('Workbench fields and lists retain their types in both drafting and tracking', () => {
    const world = normalizeUpdate({ side: [{ name: 'Ari Vale', fields: { role: 'Pilot' }, lists: { tags: ['Quiet'] } }],
        locations: [location] });
    assert.deepEqual(world.npcs[0].tags, ['Quiet']);
    assert.equal(world.npcs[0].role, 'Pilot');
    const tracker = buildTrackerRequest(world, [], {})[0].content;
    const shape = JSON.parse(tracker.split('\n').at(-1));
    for (const kind of ['npcs', 'locations']) {
        const draft = buildDraftRequest(kind, 'test', world, {})[0].content;
        const specimen = JSON.parse(draft.slice(draft.indexOf('{')))[kind][0];
        for (const key of profileFields(kind)) {
            assert.equal(Array.isArray(specimen[key]), LISTS.has(key));
            assert.deepEqual(shape[kind][0][key], specimen[key]);
        }
        assert.doesNotMatch(draft, /alife|nemesis|physiology|sociology|atmosphere/i);
    }
});

test('Workbench text uses the original section tags, list styles and dialogue format', () => {
    const text = profileText('npcs', npc);
    assert.ok(text.startsWith('<AriVale>\n<AriVale_identity>\nName: Ari Vale\nFull name: Ariadne Vale'));
    assert.ok(text.includes('<AriVale_personality>\n- Precise\n- Taciturn\n</AriVale_personality>'));
    assert.ok(text.includes('Knows: The channel\nWrongly believes: The port is safe'));
    assert.ok(text.includes('<AriVale_voice>\nTone: Dry\n\nExample Dialogue:\n- “Not in this fog.”\n- “Tomorrow.”'));
    assert.ok(text.endsWith('</AriVale>'));
    const place = profileText('locations', location);
    for (const tag of ['identity', 'vibe', 'ways_in_and_out', 'whos_here', 'what_you_can_do', 'notable_objects', 'notable_people', 'rules_and_dangers', 'layout', 'over_time']) {
        assert.ok(place.includes('<EastPier_' + tag + '>'));
    }
    assert.doesNotMatch(text + place, /Might check|mislead|boats may|Inspector may|Salt Gate/);
    const bounded = profileText('npcs', { ...npc, want: 'x'.repeat(600) }, 450);
    assert.ok(bounded.length <= 450);
    assert.equal((bounded.match(/<[^/]/g) ?? []).length, (bounded.match(/<\//g) ?? []).length);
});

test('aliases resolve updates and custom trigger words retrieve locations without merging them', () => {
    const chat = [saved({ npcs: [npc], locations: [location] }), saved({ npcs: [{ name: 'Ferrywoman', quirk: 'Hums' }] })];
    const { world } = replayWorld(chat);
    assert.equal(world.npcs.length, 1);
    assert.equal(world.npcs[0].name, 'Ari Vale');
    assert.ok(isMentioned(npc, 'Red left.'));
    assert.ok(isMentioned(npc, 'Ariadne Vale'));
    assert.equal(isMentioned(location, 'East Pier'), false);
    assert.match(buildWorldPrompt(world, 'Meet Ferrywoman at Salt Gate.'), /<EastPier_vibe>/);
    assert.equal(world.npcs[0].quirk, 'Hums');
    assert.match(buildWorldPrompt(world, 'Meet Ferrywoman at Salt Gate.'), /<AriVale_identity>/);
    assert.match(profileText('npcs', world.npcs[0]), /<AriVale_quirk>/);
});

test('simulation draws on both profiles, keeps proposals separate and retires resolved leads', () => {
    const chat = [saved({ npcs: [npc], locations: [location], alife: { goals: ['Ferrywoman — seek the ledger at East Pier'] },
        news: [{ name: 'Fire', type: 'Rumour', involved: 'Red', origin: 'East Pier' }] })];
    const { world } = replayWorld(chat, { options });
    for (const entry of [npc, location]) {
        assert.deepEqual(relatedNotes(entry, world, {}), {});
        const related = relatedNotes(entry, world, options);
        assert.equal(related.activity.length, 1);
        assert.deepEqual(related.news, ['Rumour · Fire']);
    }
    const offstage = buildWorldPrompt(world, '', options);
    assert.match(offstage, /Recover the ledger/);
    assert.match(offstage, /Toll gate/);
    const context = buildWorldPrompt(world, 'Red at Old Quay', options);
    assert.ok(context.indexOf('Might check') > context.indexOf('</EastPier>'));
    assert.match(buildTrackerRequest(world, [], options)[0].content, /Coordinate the two systems/);
    chat.push(saved({ npcs: [{ name: 'Red', nemesis: null }] }));
    const after = replayWorld(chat, { options }).world;
    assert.doesNotMatch(buildWorldPrompt(after, 'Red', options), /mislead/);
    assert.equal(after.npcs[0].alife, npc.alife);
    assert.equal(after.npcs[0].statusWhere, npc.statusWhere);
});

test('0.1 records and director edits map to profiles without mutating history', () => {
    const chat = [saved({ npcs: [{ name: 'Ari', voice: 'Low', traits: 'Kind', strengths: 'Brave' }],
        locations: [{ name: 'Port', atmosphere: 'Hazy', landmarks: 'Bell', region: 'Coast' }] }),
        saved({ npcs: [{ name: 'Ari', backstory: 'A sailor', psychology: 'Afraid of water' }] })];
    const before = structuredClone(chat);
    const edits = { npcs: { ari: { name: 'Ari', physiology: 'Tall', voice: 'Quiet' } } };
    const { world } = replayWorld(chat, { edits });
    const [ari] = world.npcs;
    assert.equal(ari.look, 'Tall');
    assert.equal(ari.tone, 'Quiet');
    assert.deepEqual(ari.tags, ['Kind']);
    assert.match(ari.notes, /Brave/);
    assert.match(ari.notes, /A sailor/);
    assert.equal(world.locations[0].partOf, 'Coast');
    assert.deepEqual(world.locations[0].objects, ['Bell']);
    assert.deepEqual(before, chat);
});

test('off-screen profiles seed optional simulation without adding hidden continuity to normal tracking', () => {
    const world = normalizeUpdate({ npcs: [npc], locations: [location] });
    for (const flags of [{ alife: true }, { nemesis: true }, {}, options]) {
        const input = JSON.parse(buildTrackerRequest(world, [], flags)[1].content);
        if (flags.alife || flags.nemesis) {
            assert.match(input.offstage.join(' '), /Recover the ledger/);
            assert.match(input.offstage.join(' '), /Toll gate/);
        } else assert.equal(input.offstage, undefined);
        assert.doesNotMatch(input.prior, /Recover the ledger|Toll gate/);
    }
});
