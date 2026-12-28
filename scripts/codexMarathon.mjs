// Run with node scripts/codexMarathon.mjs. Synthetic saved replies exercise
// replay and prompt generation without a SillyTavern server or an AI call.
import assert from 'node:assert/strict';
import { makeStored, normalizeUpdate, replayWorld } from '../core.js';
import { buildWorldPrompt } from '../prompt.js';
import { profileKey } from '../text.js';

const crew = [
    'Renée', 'Renee', 'Mira Green', 'Mira Black', '雪', '雪子', 'นที', 'نديم', 'Олена', 'Αθηνά',
    'A-12', 'A1.2', 'Dr. Quill', 'Dr. Quill Junior', 'Kana', 'Kana Ito', 'O’Toole', 'OTOOLE',
    '혜진', 'निशा', 'C++', '紅蓮', 'C-3', 'C3', 'K-9', 'K9', 'Jin Sun', 'Jinsun', 'Aroha', 'Juno',
];
const chat = [], cache = {}, ids = new Map(), latest = new Map();
function emit(mes, data) {
    const msg = { mes, send_date: 'day-' + chat.length };
    msg.extra = { wbu_codex: makeStored(msg, { ...normalizeUpdate(data), identityVersion: 1 }) };
    chat.push({ mes: 'Investigate the signal.', is_user: true }, msg);
}
function read(warm = true) {
    return replayWorld(chat, { cache: warm ? cache : undefined }).world;
}
const role = i => 'Envoy ' + (i + 1);
for (const [i, name] of crew.entries()) {
    const from = role(i), evidence = from + ' is ' + name + '.';
    emit('The council assembles.', { npcs: [{ name: from, tier: 'major', memories: ['serial-' + i] }] });
    emit(evidence, { identities: [{ kind: 'npcs', from, name, evidence, status: 'confirmed', public: true }] });
}

// A rotating crowd leaves the archive and returns after hundreds of days.
let seed = 34007, denials = 0;
for (let day = crew.length * 2 + 1; day <= 5000; day++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const i = seed % crew.length, actor = crew[i];
    const name = day % 3 === 0 ? role(i) : day % 3 === 1 ? actor.normalize('NFD') : actor;
    const guest = 'Spectator ' + (day % 325);
    const location = 'Gate ' + (day % 250);
    const evidence = name + ' is not Shadow ' + day + '.';
    const token = 'signal-' + day;
    const identities = [];
    if (day % 19 === 0) {
        identities.push({ kind: 'npcs', from: name, name: 'Shadow ' + day, status: 'confirmed', public: true, evidence });
        denials++;
    }
    latest.set(actor, token);
    emit(evidence, { identities, scene: { npcs: [name, guest], date: 'Day ' + day, location },
        npcs: [{ name, condition: token, statusWhere: location }, { name: guest, statusWhere: location }],
        locations: [{ name: location, layout: token }], news: [{ name: 'Signal ' + day, event: token }] });
    if (day % 500) continue;
    const world = read();
    assert.equal(world.scene.npcs[0].normalize('NFC'), actor);
    assert.equal(world.npcs.length, crew.length + 325);
    assert.equal(new Set(world.npcs.map(n => n.id)).size, world.npcs.length);
    assert.equal(new Set(world.npcs.map(n => profileKey(n.name))).size, world.npcs.length);
    assert.ok(!world.unresolved?.length);
    assert.ok(!world.npcs.some(n => n.name.startsWith('Shadow ')));
    for (const [j, label] of crew.entries()) {
        const person = world.npcs.find(n => profileKey(n.name) === profileKey(label));
        assert.ok(person, label);
        if (!ids.has(label)) ids.set(label, person.id);
        assert.equal(person.id, ids.get(label));
        assert.equal(person.condition, latest.get(label));
        assert.deepEqual(person.memories, ['serial-' + j]);
    }
    const prompt = buildWorldPrompt(world, evidence);
    assert.ok(prompt.includes(token));
    assert.deepEqual(prompt.match(/serial-\d+/g), ['serial-' + i], actor);
}
const original = read();
assert.deepEqual(original, read(false));
const removed = chat.splice(1344, 2);
assert.deepEqual(read(), read(false));
chat.splice(1344, 0, ...removed);
assert.deepEqual(read(), original);
console.log({ messages: chat.length, identities: ids.size, returningVisitors: 325, denials });
