import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, readTrackerReply, makeStored, replayWorld } from './core.js';
import { buildTrackerRequest, buildWorldPrompt, buildDraftRequest } from './prompt.js';
import { readVisuals } from './visuals.js';
import { cleanHud, VISUALS } from './hudData.js';

const pose = '<div><svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect fill="white" width="200" height="200"/><circle cx="100" cy="44" r="15" stroke="blue"/><line x1="100" x2="100" y1="59" y2="105" stroke="blue"/></svg></div>';
const receipt = '<div style="background:#fff;color:#111"><style>.v7-price{font-weight:bold}</style><div>Spiced cider</div><span class="v7-price">8 silver</span></div>';
const sign = '<div style="color:#eee;background:#242">Closed</div>';
const both = { hud: true, hudTools: [...VISUALS, 'time'] };

test('each visual has a separate rule and only appears in selected update requests', () => {
    for (const hudOnly of [false, true]) {
        for (const hudTools of [['objects'], ['poses'], VISUALS, ['time']]) {
            const options = { hudOnly, hud: true, hudTools };
            const request = buildTrackerRequest(createWorld(), [], options)[0].content;
            assert.equal(request.includes('### Tracker: pose visuals'), hudTools.includes('poses'));
            assert.equal(request.includes('width="200" height="200"'), hudTools.includes('poses'));
            assert.equal(request.includes('## rule: in-world html visuals'), hudTools.includes('objects'));
            assert.equal(request.includes('~1200 characters'), hudTools.includes('objects'));
            if (hudTools.some(k => VISUALS.includes(k))) assert.doesNotMatch(request, /Return only a single JSON/);
        }
    }
});

test('one response can contain codex data, an exact time, one pose and separate nested cards with CSS', () => {
    const answer = '{"npcs":[{"name":"Ana"}],"hud":{"time":"18:02","poses":"","objects":[]}}\n' + pose + receipt + sign;
    const { update, truncated } = readTrackerReply(answer, both);
    assert.equal(truncated, false);
    assert.equal(update.npcs[0].name, 'Ana');
    assert.deepEqual(update.hud, { time: '6:02 PM', poses: pose, objects: [receipt, sign] });
    assert.deepEqual(cleanHud(update.hud, both), update.hud);
    assert.equal(readTrackerReply(answer + '<div>Cut off', both).truncated, true);
    const hidden = readTrackerReply(answer, { hudOnly: true, hudTools: ['objects'] }).update;
    assert.deepEqual(hidden, { hud: { objects: [receipt, sign] } });
});

test('raw visuals or escaped JSON visuals work by themselves, including empty scenes and legacy records', () => {
    const options = { hudOnly: true, hudTools: VISUALS };
    for (const answer of [pose + receipt, JSON.stringify({ hud: { poses: pose, objects: [receipt] } })]) {
        const { update, truncated } = readTrackerReply(answer, options);
        assert.deepEqual(update, { hud: { poses: pose, objects: [receipt] } });
        assert.equal(truncated, false);
    }
    assert.deepEqual(cleanHud({ objects: [] }, options), { objects: [] });
    const old = [{ name: 'Ana', pose: 'point', facing: 'left' }];
    assert.deepEqual(cleanHud({ poses: old }, options), { poses: old });
    assert.deepEqual(readVisuals(receipt.repeat(5), VISUALS), { objects: [receipt, receipt, receipt] });
    assert.deepEqual(readVisuals('<div>' + 'x'.repeat(1200) + '</div>', VISUALS), {});
});

test('visual blocks rewind with messages and never become evidence for a story, draft or future update', () => {
    const chat = [receipt, sign].map((card, index) => {
        const message = { mes: 'Story ' + index };
        message.extra = { wbu_hud: makeStored(message, { hud: { objects: [card], poses: pose } }) };
        return message;
    });
    const options = { hudOnly: true, hudTools: VISUALS };
    const cache = { replaceRecords: true };
    const read = () => replayWorld(chat, { options, cache }).world;
    assert.equal(read().hud.objects[0], sign);
    chat.pop();
    const world = read();
    assert.equal(world.hud.objects[0], receipt);
    assert.equal(buildWorldPrompt(world, '', options), '');
    for (const request of [buildTrackerRequest(world, [], options), buildTrackerRequest(world, [], both),
        buildDraftRequest('locations', 'Room', world, both)]) {
        assert.doesNotMatch(JSON.stringify(request), /Spiced cider|v7-price|8 silver|circle cx/);
    }
});
