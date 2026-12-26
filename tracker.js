import { hudKeys } from './hudData.js';
import { historyFor, loreFor, sourceKey, SOURCE_DEFAULTS } from './context.js';
import { makeStored, readTrackerReply, recentText, replayWorld, storedUpdate, trackerText } from './core.js';
import { buildDraftRequest, buildTrackerRequest, buildWorldPrompt } from './prompt.js';

export const DEFAULTS = {
    hud: false, hudSetup: 'directorFancy', hudTools: [],
    enabled: false, paused: false, frequency: 1, inject: true, alife: false, nemesis: false, news: false,
};

export function chatSettings(context, keepEnabled = false) {
    const options = { ...DEFAULTS, ...context.chatMetadata?.wbu_codex };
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
    if (!result.update) throw new Error('The model returned no usable codex JSON. Check the connection or retry.');
    return result;
}

export function createTracker({ getContext, getOptions = chatSettings, getProfile, getSources = () => SOURCE_DEFAULTS, loadBook, setPrompt, render }) {
    const cache = {};
    let epoch = 0;
    let pending = null;
    let status = '';
    let timer;

    function compute(end) {
        const ctx = getContext();
        const options = getOptions(ctx);
        return replayWorld(ctx.chat ?? [], { end, options, pins: options.pins, edits: options.edits, cache });
    }

    function prompt(end = getContext().chat.length - 1) {
        const ctx = getContext();
        const options = getOptions(ctx);
        if (!options.enabled || !options.inject) return '';
        const mentions = recentText(ctx.chat, end, 2).map(m => m.text).join('\n');
        const { world } = compute(end);
        return buildWorldPrompt(world, mentions, options);
    }

    function refresh() {
        const options = getOptions(getContext());
        setPrompt(prompt());
        const latest = options.enabled ? compute() : null;
        render(options, latest?.world ?? null, status, Boolean(pending), latest?.lastTracked ?? -1);
    }

    function reset() {
        epoch++;
        clearTimeout(timer);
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
                if (epoch === token) status = 'Codex error · ' + error.message;
            } finally {
                if (epoch === token) {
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
        if (index === undefined) {
            index = chat.length - 1;
            while (index >= 0 && (chat[index].is_user || !trackerText(chat, index))) index--;
        }
        const message = chat[index];
        if (!message || message.is_user || !trackerText(chat, index)) {
            status = 'No story reply to read yet.';
            refresh();
            return;
        }
        const chatId = sourceKey(ctx);
        const text = message.mes;
        const swipeId = message.swipe_id;
        const sources = getSources();
        const recent = historyFor(chat, index, sources.updateHistory);
        function unchanged() {
            const now = getContext();
            return sourceKey(now) === chatId && now.chat[index] === message
                && message.mes === text && message.swipe_id === swipeId
                && JSON.stringify(historyFor(now.chat, index, sources.updateHistory)) === JSON.stringify(recent);
        }
        return run(async current => {
            const profile = getProfile('update');
            const lore = sources.updateLore === 'off' ? undefined
                : await loreFor(sources.updateLore, sources.books, recent, '', loadBook);
            if (!current() || !unchanged()) return;
            const messages = buildTrackerRequest(compute(index - 1).world, recent, options, lore);
            const { update, truncated } = await request(ctx, messages, options, profile);
            if (!current() || !unchanged()) return;
            const now = getContext();
            message.extra ??= {};
            const stored = makeStored(message, update);
            const swipe = message.swipe_info?.[swipeId];
            if (swipe) swipe.extra ??= {};
            const targets = new Set([message.extra]);
            if (swipe) targets.add(swipe.extra);
            const previous = new Map();
            for (const extra of targets) {
                previous.set(extra, extra.wbu_codex);
                extra.wbu_codex = stored;
            }
            try {
                await now.saveChat();
            } catch (error) {
                // Keep the last successful version if persistence fails, unless
                // another update has already replaced this one.
                for (const [extra, prior] of previous) {
                    if (extra.wbu_codex !== stored) continue;
                    if (prior === undefined) delete extra.wbu_codex;
                    else extra.wbu_codex = prior;
                }
                throw error;
            }
            if (truncated) return 'Partial reply saved. Retry for a full update.';
            if (hudKeys(options).length && !update.hud) return 'Codex updated. The model omitted the HUD. Retry Update.';
            return 'Updated';
        });
    }

    function received(id, type) {
        refresh();
        const ctx = getContext();
        const index = Number(id);
        const message = ctx.chat[index];
        const token = epoch;
        if (type === 'first_message' || !getOptions(ctx).enabled || !message || message.is_user) return;
        const chatId = sourceKey(ctx);
        clearTimeout(timer);
        timer = setTimeout(async () => {
            if (pending) await pending;
            const now = getContext();
            const options = getOptions(now);
            if (token !== epoch || sourceKey(now) !== chatId || !options.enabled || !options.frequency || now.chat[index] !== message
                || index !== now.chat.length - 1 || storedUpdate(message) || !trackerText(now.chat, index)) return;
            const { lastTracked, repliesSince } = compute();
            if (lastTracked < 0 || repliesSince >= options.frequency) await update(index);
        }, 50);
    }

    async function intercept(_chat, _size, _abort, type) {
        const ctx = getContext();
        const token = epoch;
        const options = getOptions(ctx);
        if (!options.enabled || !options.inject) return setPrompt('');
        const redo = ['swipe', 'regenerate'].includes(type) && !ctx.chat.at(-1)?.is_user;
        if (pending && !redo && type !== 'quiet') {
            let timeout;
            try {
                await Promise.race([pending, new Promise(resolve => { timeout = setTimeout(resolve, 30000); })]);
            } finally {
                clearTimeout(timeout);
            }
        }
        if (token === epoch) setPrompt(prompt(ctx.chat.length - (redo ? 2 : 1)));
    }

    async function draft(kind, brief) {
        if (pending) throw new Error('Wait for the current update to finish.');
        const ctx = getContext();
        const token = epoch;
        const chatId = sourceKey(ctx);
        const options = getOptions(ctx);
        if (!options.enabled) throw new Error('Enable the codex for this chat first.');
        const profile = getProfile(kind);
        const sources = getSources();
        const history = chat => historyFor(chat, chat.length - 1, sources.draftHistory, true);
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

    return { refresh, reset, update, received, intercept, compute, prompt, draft };
}
