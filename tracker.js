import { differences } from './continuity.js';
import { profileKey } from './text.js';
import { hudKeys, hudPreferences, hudConfiguration, toolName, ASSISTANTS, VISUALS } from './hudData.js';
import { historyFor, loreFor, sourceKey, SOURCE_DEFAULTS } from './context.js';
import { activeRecord, applyDirector, makeStored, readTrackerReply, recentText, replayWorld, storedUpdate, trackerText } from './core.js';
import { buildDraftRequest, buildTrackerRequest, buildWorldPrompt, budgetedPrompt } from './prompt.js';

export const DEFAULTS = {
    mode: 'director', tokenBudget: 0,
    hudOnly: false, hud: false, hudTheme: 'midnight', hudTools: [],
    enabled: false, paused: false, frequency: 1, inject: true, alife: false, nemesis: false, news: false,
};

export function chatSettings(context, keepEnabled = false) {
    const saved = context.chatMetadata?.wbu_codex ?? {};
    const options = { ...DEFAULTS, ...saved, ...hudPreferences(saved) };
    delete options.hudSetup;
    if (saved.hudConfig) options.hudConfig = hudConfiguration(saved);
    if (saved.ignored) {
        options.ignored = {};
        for (const kind of ['npcs', 'locations']) {
            const names = saved.ignored[kind];
            options.ignored[kind] = Array.isArray(names) ? names.filter(n => typeof n === 'string' && n.trim()) : [];
        }
    }
    options.hudOnly = saved.hudOnly === true;
    if (options.mode !== 'roleplay') options.mode = 'director';
    options.tokenBudget = Math.min(100000, Math.max(0, Math.floor(Number(options.tokenBudget) || 0)));
    // Resolve the global preference without changing the chat's own switch.
    if (keepEnabled) options.enabled = !options.paused;
    if (!context.getCurrentChatId()) options.enabled = false;
    return options;
}

export async function request(context, messages, options, profile) {
    let reply;
    const maxTokens = hudKeys(options).length ? 6000 : 4000;
    if (profile) {
        const service = context.ConnectionManagerRequestService;
        if (!service?.sendRequest) throw new Error('Connection Manager is unavailable. Select the current connection.');
        reply = await service.sendRequest(profile, messages, maxTokens, {
            stream: false, extractData: true, includePreset: true,
        });
    } else {
        reply = await context.generateRaw({ prompt: messages, responseLength: maxTokens, trimNames: false });
    }
    const result = readTrackerReply(typeof reply === 'string' ? reply : reply?.content, options);
    if (!result.update) throw new Error(options.hudOnly ? 'No selected HUD fields returned. Retry Update.'
        : 'The model returned no usable codex JSON. Check the connection or retry.');
    return result;
}

// Mirror the record into SillyTavern's active swipe. Other extensions'
// extras and older swipes must survive both writes and failed saves.
async function saveRecord(ctx, message, key, record) {
    const id = message.swipe_id;
    if (Number.isInteger(id) && id >= 0 && id < (message.swipes?.length ?? 0)) {
        message.swipe_info ??= [];
        message.swipe_info[id] ??= {};
    }
    const swipe = message.swipe_info?.[id];
    message.extra ??= {};
    if (swipe) {
        swipe.extra ??= {};
        // During a switch the live extra may still reference another swipe.
        if (message.swipe_info.some(other => other !== swipe && other?.extra === message.extra)) {
            message.extra = { ...message.extra };
        }
    }
    const targets = new Set([message.extra]);
    if (swipe) targets.add(swipe.extra);
    const previous = new Map();
    for (const extra of targets) {
        previous.set(extra, extra[key]);
        extra[key] = record;
    }
    try {
        if (await ctx.saveChat() === false) throw new Error('Chat save failed.');
    } catch (error) {
        for (const [extra, prior] of previous) {
            if (extra[key] !== record) continue;
            if (prior === undefined) delete extra[key];
            else extra[key] = prior;
        }
        throw error;
    }
}

export function createTracker({ getContext, getOptions = chatSettings, getProfile, getSources = () => SOURCE_DEFAULTS, loadBook, setPrompt, render, notify }) {
    const cache = { replaceRecords: true };
    let epoch = 0;
    let pending = null;
    let status = '';
    const timers = new Map();
    let retry;
    function retryIndex() {
        if (!retry) return;
        const ctx = getContext();
        const message = ctx.chat[retry.index];
        if (retry.chatId === sourceKey(ctx) && message === retry.message &&
            message.mes === retry.text && message.swipe_id === retry.swipeId) return retry.index;
    }
    let batch;
    let revision = 0;
    let budgetCache;
    let preview = { text: '' };

    function compute(end, skipStoredAt = -1) {
        const ctx = getContext();
        const options = getOptions(ctx);
        return replayWorld(ctx.chat ?? [], { end, skipStoredAt, options, pins: options.pins, edits: options.edits, cache });
    }

    // Only undo the most recent director action. Replaying later tracker
    // observations is safe, discarding later manual edits or pins is not.
    function lastDirector(chat) {
        for (let i = chat.length - 1; i >= 0; i--) {
            const record = activeRecord(chat[i], 'wbu_director');
            if (record && (record.changes?.length || record.pins || record.edits)) return { record, index: i };
        }
        return {};
    }

    function directorOptions() {
        const ctx = getContext();
        const { pins, edits } = compute();
        const message = ctx.chat.at(-1);
        const swipe = message?.swipe_id;
        const position = !message ? 'Before the first message'
            : 'Message ' + ctx.chat.length + (message.swipes?.length > 1 ? ' · Swipe ' + ((swipe ?? 0) + 1) : '');
        const { record, index } = lastDirector(ctx.chat);
        const anchor = { chat: sourceKey(ctx), message, swipe, text: message?.mes, record };
        const undoMerge = record?.mergeUndo?.length ? 'Undo merge · Message ' + (index + 1) : '';
        return { ...getOptions(ctx), pins, edits, position, anchor, undoMerge, busy: Boolean(pending) };
    }

    // Save only the affected entries. An undo is a new change on this
    // message, so deleting the undo restores the preceding version.
    async function saveDirector(patch, anchor) {
        if (batch) throw new Error('Stop catch-up before editing.');
        const ctx = getContext();
        const options = getOptions(ctx);
        if (!options.enabled) throw new Error('Open an enabled chat before saving.');
        if (options.hudOnly && (patch.edits || patch.pins || patch.changes?.some(c => c.kind !== 'hud'))) {
            throw new Error('Turn off HUD only before editing profiles.');
        }
        const message = ctx.chat.at(-1);
        if (anchor && (sourceKey(ctx) !== anchor.chat || message !== anchor.message
            || message?.swipe_id !== anchor.swipe || message?.mes !== anchor.text)) {
            throw new Error('The message changed. Reopen the entry to save it on the current message.');
        }
        const merging = patch.changes?.some(c => c.from && c.combined);
        if (merging || patch.undoMerge || patch.changes?.some(c => c.field === '$observation')) {
            const { record, index } = lastDirector(ctx.chat);
            if (pending || (anchor && anchor.record !== record)) throw new Error('The Codex changed. Review the latest records.');
            for (const change of patch.changes ?? []) {
                if (change.combined && change.sourceId && change.targetId) {
                    const list = compute().world[change.kind];
                    if (!list.some(n => n.id === change.sourceId && n.name === change.from)
                        || !list.some(n => n.id === change.targetId && n.name === change.name)) {
                        throw new Error('Profiles changed. Review the latest records.');
                    }
                }
                if (change.field !== '$observation') continue;
                const { world } = compute();
                const { choice, observation, name, target } = change.value;
                const item = world.unresolved?.find(item => item.id === observation);
                if (!item || !['assign', 'dismiss', 'create'].includes(choice)
                    || (choice === 'assign' && (!item.targets.includes(target) || !world.npcs.some(n => n.id === target && n.name === name)))
                    || (choice === 'create' && world.npcs.some(n => profileKey(n.name) === profileKey(name)))) {
                    throw new Error('Observation changed. Reopen the Codex.');
                }
            }
            if (patch.undoMerge) {
                const undo = record?.mergeUndo?.at(-1);
                if (!undo || !anchor) throw new Error('This merge is no longer the latest change.');
                const restored = { swipe: record.swipe, changes: record.changes.slice(0, undo.length),
                    pins: undo.pins, edits: undo.edits, mergeUndo: record.mergeUndo.slice(0, -1) };
                try {
                    await saveRecord(ctx, ctx.chat[index], 'wbu_director', restored);
                } finally { refresh(); }
                return;
            }
        }
        if (!message) {
            // No timeline yet. Use the same baseline as older chats.
            const before = ctx.chatMetadata.wbu_codex;
            const next = { ...before, edits: structuredClone(before?.edits ?? {}), pins: { ...before?.pins } };
            applyDirector(next, patch);
            if (patch.changes?.length) next.changes = [...(before?.changes ?? []), ...patch.changes];
            ctx.chatMetadata.wbu_codex = next;
            try {
                if (await (ctx.saveMetadata ? ctx.saveMetadata() : ctx.saveChat()) === false) throw new Error('Settings save failed.');
            } catch (error) {
                if (ctx.chatMetadata.wbu_codex === next) ctx.chatMetadata.wbu_codex = before;
                throw error;
            } finally {
                refresh();
            }
            return;
        }
        const previous = activeRecord(message, 'wbu_director');
        const record = { ...previous, swipe: message.swipe_id };
        if (merging) {
            // Reuse the existing change log, retaining only the overwritten
            // pin and lock maps for this message. Never snapshot the chat.
            record.mergeUndo = [...(previous?.mergeUndo ?? []), {
                length: previous?.changes?.length ?? 0, pins: previous?.pins, edits: previous?.edits,
            }].slice(-20);
        } else delete record.mergeUndo;
        // A guarded merge carries its own overrides. Keep later edits on
        // the same message in order so an undo or stale merge cannot move
        // its pins and locks independently of the profile data.
        const scoped = merging && patch.changes.every(c => c.overrides && c.sourceId && c.targetId);
        const ordered = !scoped && (patch.pins || patch.edits) && previous?.changes?.some(c => c.overrides);
        const changes = [...(previous?.changes ?? [])];
        if (ordered) changes.push({ field: '$overrides', overrides: { pins: patch.pins, edits: patch.edits } });
        if (patch.changes?.length) changes.push(...patch.changes);
        if (changes.length) record.changes = changes;
        if (!scoped && !ordered && patch.pins) record.pins = { ...previous?.pins, ...patch.pins };
        if (!scoped && !ordered && patch.edits) {
            record.edits = { ...previous?.edits };
            for (const kind of ['npcs', 'locations']) {
                if (patch.edits[kind]) record.edits[kind] = { ...record.edits[kind], ...patch.edits[kind] };
            }
        }
        try {
            await saveRecord(ctx, message, 'wbu_director', record);
        } finally {
            refresh();
        }
    }

    // Do not inject a stale or unlimited prompt while an asynchronous
    // tokenizer is running. Generation waits for the matching calculation.
    function publish(end = getContext().chat.length - 1, measureAgain = false, latest) {
        const id = ++revision;
        const ctx = getContext();
        const options = getOptions(ctx);
        const send = data => {
            if (id !== revision) return;
            preview = data;
            setPrompt(data.text);
        };
        if (!options.enabled || !options.inject) return send({ text: '' });
        const mentions = recentText(ctx.chat, end, 2, options.mode).map(m => m.text).join('\n');
        const { world } = latest ?? compute(end);
        const full = buildWorldPrompt(world, mentions, options);
        if (!options.tokenBudget || !full) return send({ text: full });
        if (!measureAgain && budgetCache?.full === full && budgetCache.limit === options.tokenBudget) {
            return send(budgetCache.result);
        }
        send({ text: '', counting: true });
        const counter = ctx.getTokenCountAsync ?? ctx.getTokenCount;
        return budgetedPrompt(world, mentions, options, counter?.bind(ctx)).then(result => {
            if (id !== revision) return;
            budgetCache = { full, limit: options.tokenBudget, result };
            send(result);
            renderState();
        });
    }

    function refresh() {
        const options = getOptions(getContext());
        const latest = options.enabled ? compute() : null;
        publish(undefined, false, latest);
        renderState(options, latest);
    }

    function renderState(options = getOptions(getContext()), latest = options.enabled ? compute() : null) {
        render(options, latest?.world ?? null, status, Boolean(pending), latest?.lastTracked ?? -1, batch,
            latest?.priorHud, latest?.lastHud, retryIndex(), latest?.missing.length);
    }

    function reset() {
        epoch++;
        batch = budgetCache = null;
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        retry = null;
        pending = null;
        status = '';
        cache.current = null;
        refresh();
    }

    function run(task) {
        const token = epoch;
        status = 'Writing…';
        pending = Promise.resolve().then(async () => {
            if (epoch !== token) return;
            try {
                const result = await task(() => epoch === token);
                if (epoch === token) status = result || '';
            } catch (error) {
                if (epoch === token) status = (getOptions(getContext()).hudOnly ? 'HUD' : 'Codex') + ' error · ' + error.message;
            } finally {
                if (epoch === token) {
                    batch = null;
                    pending = null;
                    refresh();
                }
            }
        });
        refresh();
        return pending;
    }

    function update(index) {
        if (pending) return pending;
        const ctx = getContext();
        const options = getOptions(ctx);
        if (!options.enabled) return;
        const chat = ctx.chat;
        index ??= retryIndex();
        if (index === undefined) {
            index = chat.length - 1;
            while (index >= 0 && (chat[index].is_user || !trackerText(chat, index))) index--;
        }
        return run(current => track(index, current));
    }

    async function track(index, current, catchingUp = false) {
        const ctx = getContext();
        const chat = ctx.chat;
        const options = getOptions(ctx);
        if (options.hudOnly && !hudKeys(options).length) return 'Choose tools in HUD → Setup first.';
        const message = chat[index];
        if (!message || message.is_user || !trackerText(chat, index)) {
            return 'No story reply to read yet.';
        }
        const chatId = sourceKey(ctx);
        const text = message.mes;
        const swipeId = message.swipe_id;
        const sources = getSources();
        const recent = historyFor(chat, index, sources.updateHistory, false, options.mode);
        function unchanged() {
            const now = getContext();
            return sourceKey(now) === chatId && now.chat[index] === message
                && message.mes === text && message.swipe_id === swipeId
                && JSON.stringify(historyFor(now.chat, index, sources.updateHistory, false, options.mode)) === JSON.stringify(recent);
        }
        const attempt = { index, message, chatId, text, swipeId };
        try {
            return await processReply();
        } catch (error) {
            if (current() && unchanged()) retry = attempt;
            throw error;
        }

        async function processReply() {
            const profile = getProfile('update');
            const lore = sources.updateLore === 'off' ? undefined
                : await loreFor(sources.updateLore, sources.books, recent, '', loadBook);
            if (!current() || !unchanged()) return;
            const before = compute(index, index).world;
            const messages = buildTrackerRequest(before, recent, options, lore);
            const { update, truncated } = await request(ctx, messages, options, profile);
            if (!current() || !unchanged()) return;
            const existing = storedUpdate(message, options);
            const missingHud = hudKeys(options).length && !update.hud;
            const missingTime = hudKeys(options).includes('time') && !update.hud?.time;
            const empty = !update.identities?.length && !update.hud && !update.scene && !update.alife && !update.npcs?.length && !update.locations?.length && !update.news?.length;
            if (truncated || (missingHud && (catchingUp || existing)) || (missingTime && existing?.hud?.time) || (empty && existing)) {
                retry = attempt;
                const reason = truncated ? 'Incomplete reply.' : missingHud ? 'The model omitted the HUD.'
                    : missingTime ? 'No exact clock returned.' : 'Empty update.';
                return reason + ' Retry message ' + (index + 1) + '.';
            }
            // Only the extension can opt records into explicit identity linking.
            if (!options.hudOnly) {
                update.identityVersion = 1;
                // Save the preference on this report so changing it cannot
                // retroactively merge or split profiles on earlier turns.
                if (options.reviewMerges) update.reviewMerges = true;
            }
            const record = makeStored(message, update);
            const key = options.hudOnly ? 'wbu_hud' : 'wbu_codex';
            await saveRecord(getContext(), message, key, record);
            if (!current() || !unchanged()) return;
            if (retry?.index === index) retry = null;
            if (notify && !catchingUp && options.hudConfig?.notify !== false) {
                const changes = differences(before, compute(index).world, options);
                const labels = new Set(changes.filter(c => c.kind === 'npcs' || c.kind === 'locations').map(c => c.name));
                for (const { kind, field } of changes) {
                    if (kind === 'hud' && !ASSISTANTS.includes(field) && !VISUALS.includes(field)
                        && !options.hudConfig?.hidden?.includes(field)) labels.add(toolName(field, options));
                }
                if (labels.size) notify([...labels].slice(0, 4).join(' · ') + (labels.size > 4 ? ' +' + (labels.size - 4) : ''));
            }
            if (missingHud) {
                retry = attempt;
                return 'Codex updated. The model omitted the HUD. Retry Update.';
            }
            if (missingTime && !catchingUp) return 'No new clock reported. Set story time in Edit values.';
            return 'Updated';
        }
    }

    function timeline() {
        const { chat } = getContext();
        const { history, missing } = compute();
        return { history: history.map(index => {
            const message = chat[index];
            return { index, swipe: message.swipes?.length > 1 ? (message.swipe_id ?? 0) + 1 : 0 };
        }).reverse(), missing: [...missing] };
    }

    function historyAt(index) {
        const ctx = getContext();
        const options = { ...getOptions(ctx) };
        if (!compute().history.includes(index)) return [];
        // Inspect a standalone report even if returning to the codex hid the panel.
        if (activeRecord(ctx.chat[index], 'wbu_hud')) options.hud = true;
        const before = replayWorld(ctx.chat, { end: index - 1, options, pins: options.pins, edits: options.edits });
        const after = replayWorld(ctx.chat, { end: index, options, pins: options.pins, edits: options.edits, skipDirectorAt: index });
        return differences(before.world, after.world, options);
    }

    // One observation per missing reply preserves exact rewind points. Only
    // the selected batch is authorised, never newly arriving messages.
    function catchUp(limit) {
        const ctx = getContext();
        if (pending || !getOptions(ctx).enabled || !Number.isInteger(limit) || limit < 1) return;
        const queue = timeline().missing.slice(0, limit);
        if (!queue.length) return;
        const id = sourceKey(ctx);
        const snapshot = ctx.chat.map(m => [m, m?.mes, m?.swipe_id]);
        batch = { done: 0, total: queue.length, stop: false };
        const job = batch;
        function valid() {
            const now = getContext();
            return sourceKey(now) === id && getOptions(now).enabled && now.chat.length === snapshot.length
                && snapshot.every(([m, text, swipe], i) => now.chat[i] === m && m?.mes === text && m?.swipe_id === swipe);
        }
        return run(async current => {
            for (const index of queue) {
                if (job.stop) break;
                if (!current() || !valid()) return 'Chat changed. Catch-up stopped.';
                if (storedUpdate(ctx.chat[index], getOptions(ctx))) continue;
                status = 'Catch-up · ' + (job.done + 1) + '/' + job.total + ' · Message ' + (index + 1);
                renderState();
                const result = await track(index, () => current() && valid(), true);
                if (!result) return 'Chat changed. Catch-up stopped.';
                if (result !== 'Updated') return result;
                job.done++;
                if (!current() || !valid()) return 'Chat changed. Catch-up stopped.';
                refresh();
            }
            return (job.stop ? 'Stopped · ' : 'Caught up · ') + job.done + ' of ' + job.total + ' replies processed.';
        });
    }

    function stopCatchUp() {
        if (!batch) return;
        batch.stop = true;
        status = 'Stopping after this request…';
        renderState();
    }

    function received(id, type) {
        refresh();
        const ctx = getContext();
        const index = Number(id);
        const message = ctx.chat[index];
        const token = epoch;
        if (type === 'first_message' || !getOptions(ctx).enabled || !message || message.is_user) return;
        const chatId = sourceKey(ctx);
        clearTimeout(timers.get(index));
        timers.set(index, setTimeout(async () => {
            timers.delete(index);
            while (pending && token === epoch) await pending;
            const now = getContext();
            const options = getOptions(now);
            if (token !== epoch || sourceKey(now) !== chatId || !options.enabled || !options.frequency || now.chat[index] !== message
                || (options.hudOnly && !hudKeys(options).length)
                || (index !== now.chat.length - 1 && !now.groupId) || storedUpdate(message, options) || !trackerText(now.chat, index)) return;
            const { lastTracked, repliesSince } = compute(index);
            if (lastTracked < 0 || repliesSince >= options.frequency) await update(index);
        }, 50));
    }

    async function intercept(_chat, _size, _abort, type) {
        const ctx = getContext();
        const token = epoch;
        const options = getOptions(ctx);
        if (!options.enabled || !options.inject) return publish();
        const redo = ['swipe', 'regenerate'].includes(type) && !ctx.chat.at(-1)?.is_user;
        if (pending && !redo && type !== 'quiet') {
            let timeout;
            try {
                await Promise.race([pending, new Promise(resolve => { timeout = setTimeout(resolve, 30000); })]);
            } finally {
                clearTimeout(timeout);
            }
        }
        if (token === epoch) await publish(ctx.chat.length - (redo ? 2 : 1), true);
    }

    async function draft(kind, brief) {
        if (pending) throw new Error('Wait for the current update to finish.');
        const ctx = getContext();
        const token = epoch;
        const chatId = sourceKey(ctx);
        const options = getOptions(ctx);
        if (!options.enabled) throw new Error('Enable the companion for this chat first.');
        if (options.hudOnly) throw new Error('Turn off HUD only before creating profiles.');
        const profile = getProfile(kind);
        const sources = getSources();
        const history = chat => historyFor(chat, chat.length - 1, sources.draftHistory, true, options.mode);
        const excerpts = history(ctx.chat);
        const checkCurrent = () => {
            const now = getContext();
            if (token !== epoch || sourceKey(now) !== chatId || JSON.stringify(history(now.chat)) !== JSON.stringify(excerpts)) {
                throw new Error('The chat or context settings changed. Draft again.');
            }
        };
        const lore = await loreFor(sources.draftLore, sources.books, excerpts, brief, loadBook);
        checkCurrent();
        const messages = buildDraftRequest(kind, brief, compute().world, options, excerpts, lore);
        const { update } = await request(ctx, messages, { ...options, hud: false }, profile);
        checkCurrent();
        const entry = update[kind][0];
        if (!entry) throw new Error('No draft received. Try a more specific brief.');
        return entry;
    }

    return { refresh, reset, update, received, intercept, compute, prompt: () => preview.text,
        preview: () => preview, timeline, historyAt, catchUp, stopCatchUp, draft, directorOptions, saveDirector };
}
