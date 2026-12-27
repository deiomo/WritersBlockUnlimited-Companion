import { eventSource, event_types, extension_prompt_roles, extension_prompt_types, saveSettingsDebounced } from '../../../../script.js';
import { extension_settings, getContext } from '../../../extensions.js';
import { chatSettings, createTracker } from './tracker.js';
import { createHud } from './hud.js';
import { createSettings } from './settings.js';
import { openCodex, renderBar } from './ui.js';

const KEY = 'wbu_codex';
const keepEnabled = () => extension_settings[KEY]?.keepEnabled === true;
const getOptions = (ctx = getContext()) => chatSettings(ctx, keepEnabled());
let popup;
let root;

async function listBooks() {
    const ctx = getContext();
    if (typeof ctx.getWorldInfoNames === 'function') return ctx.getWorldInfoNames();
    return (await import('../../../world-info.js')).world_names;
}

async function loadBook(name) {
    const ctx = getContext();
    if (typeof ctx.loadWorldInfo === 'function') return ctx.loadWorldInfo(name);
    return (await import('../../../world-info.js')).loadWorldInfo(name);
}

const preferences = createSettings({
    getContext, settings: extension_settings, save: saveSettingsDebounced, listBooks,
    reset: () => tracker.reset(),
});

function change(patch) {
    const ctx = getContext();
    if (!ctx.chatMetadata || !ctx.getCurrentChatId()) return;
    const { hudTheme, hudTools } = getOptions(ctx);
    const next = { ...ctx.chatMetadata[KEY], hudTheme, hudTools, ...patch };
    delete next.hudSetup;
    ctx.chatMetadata[KEY] = next;
    preferences.rememberChanges(patch);
    if (Object.hasOwn(patch, 'hudOnly')) {
        popup?.close();
        popup = null;
        preferences.chatChanged();
    }
    Promise.resolve().then(() => ctx.saveMetadata ? ctx.saveMetadata() : ctx.saveChat()).then(result => {
        if (result === false) throw new Error('Settings save failed.');
    }).catch(error => toastr.error('Could not save companion settings or edits. ' + error.message));
    // Appearance can change even while a codex update is in flight.
    if (Object.keys(patch).length === 1 && patch.hudTheme) hud.setTheme(patch.hudTheme);
    else tracker.reset();
}

function open() {
    if (!getOptions().enabled) return;
    popup?.close();
    popup = openCodex({
        getWorld: () => tracker.compute().world, getOptions: tracker.directorOptions,
        change: tracker.saveDirector, configure: change, draft: tracker.draft, getPreview: tracker.preview,
        timeline: tracker.timeline, historyAt: tracker.historyAt,
    });
}

const hud = createHud({
    change, update: () => tracker.update(),
    director: () => tracker.directorOptions(),
    save: (patch, anchor) => tracker.saveDirector(patch, anchor),
    setups: () => extension_settings[KEY]?.hudSetups ?? [],
    saveSetups(hudSetups) {
        extension_settings[KEY] = { ...extension_settings[KEY], hudSetups };
        saveSettingsDebounced();
    },
    position: () => extension_settings[KEY]?.hudPosition,
    savePosition(hudPosition) {
        extension_settings[KEY] = { ...extension_settings[KEY], hudPosition };
        saveSettingsDebounced();
    },
});

const tracker = createTracker({
    getContext, getOptions,
    getProfile: preferences.getProfile,
    getSources: preferences.getSources,
    loadBook,
    setPrompt: text => getContext().setExtensionPrompt(KEY, text, extension_prompt_types.IN_CHAT, 1, false, extension_prompt_roles.SYSTEM),
    notify(summary) {
        document.getElementById('wbu-notice')?.remove();
        const notice = document.createElement('div');
        notice.id = 'wbu-notice';
        notice.setAttribute('role', 'status');
        notice.textContent = 'Updated · ' + summary;
        document.body.append(notice);
        setTimeout(() => notice.remove(), 3600);
    },
    render(options, world, status, busy, lastTracked, batch, prior, lastHud, retry, remaining) {
        if (!root) return;
        preferences.sync();
        const across = keepEnabled();
        root.querySelector('#wbu-keep-enabled').checked = across;
        root.querySelector('#wbu-local-enable').hidden = across;
        root.querySelector('#wbu-local-pause').hidden = !across;
        const active = Boolean(getContext().getCurrentChatId());
        for (const input of root.querySelectorAll('[data-setting]')) {
            const value = options[input.dataset.setting];
            input.disabled = !active;
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value;
        }
        root.querySelector('#wbu-controls').hidden = !options.enabled;
        if (!options.enabled) {
            popup?.close();
            popup = null;
        }
        const only = options.hudOnly;
        const needsTools = only && !options.hudTools.length;
        root.querySelector('[data-action="open"]').textContent = only ? 'HUD history' : 'Open codex';
        root.querySelector('[data-action="update"]').textContent = retry == null ? 'Update now' : 'Retry message ' + (retry + 1);
        root.querySelector('[data-action="update"]').disabled = busy || needsTools;
        root.querySelector('#wbu-hud-switch').hidden = only;
        root.querySelector('#wbu-hud-help').hidden = only;
        root.querySelector('#wbu-only-help').textContent = needsTools
            ? 'Open HUD Setup and select tools to begin. No AI requests run until you choose a tool.'
            : 'Use trackers, writing assistants and visuals without running the codex. Saved profiles and world systems stay paused.';
        root.querySelector('#wbu-simulation').hidden = only;
        root.querySelector('#wbu-share-help').textContent = only
            ? 'Trackers with Guide checked can influence the story. Preview the notes in HUD history → Story context.'
            : 'Send relevant codex notes and tracker details to the story AI. Preview them in Codex → Story context.';
        root.querySelector('#wbu-notify').checked = options.hudConfig?.notify !== false;
        root.querySelector('#wbu-notify').disabled = busy;
        root.querySelector('#wbu-status').textContent = active ? status : 'Open a chat to use the companion.';
        root.querySelector('#wbu-mode-help').textContent = options.mode === 'roleplay'
            ? 'Your messages count as character speech and actions. Use OOC: for an aside.'
            : 'Your messages guide the scene. Updates follow what happens in the story.';
        root.querySelector('#wbu-budget').hidden = !options.inject;
        updateBatchControls(options.enabled, busy || needsTools, status, batch, remaining);
        if (needsTools) root.querySelector('#wbu-missing').textContent = 'Select HUD tools before catching up.';
        root.querySelector('#wbu-hud-controls').hidden = !(options.hud || only);
        hud.render(options, world, status, busy, lastHud >= 0 ? lastHud : lastTracked, prior, retry);
        renderBar(world, status, busy || needsTools, open, () => tracker.update(), only, retry, options);
        popup?.refresh();
    },
});

function batchSize() {
    const remaining = tracker.timeline().missing.length;
    return Math.min(remaining, Number(root.querySelector('#wbu-batch').value) || remaining);
}

function updateBatchControls(enabled, busy, status, batch, remaining) {
    if (!enabled) return;
    const start = root.querySelector('[data-action="catch-up"]');
    const stop = root.querySelector('[data-action="stop-batch"]');
    const progress = root.querySelector('#wbu-progress');
    const select = root.querySelector('#wbu-batch');
    const count = Math.min(remaining, Number(select.value) || remaining);
    root.querySelector('#wbu-missing').textContent = remaining ? remaining + (remaining === 1 ? ' reply' : ' replies') + ' without an update' : 'All caught up';
    root.querySelector('#wbu-batch-status').textContent = status;
    start.textContent = count ? 'Start · ' + count + (count === 1 ? ' AI request' : ' AI requests') : 'No missing replies';
    start.hidden = Boolean(batch);
    select.disabled = start.disabled = busy || !remaining;
    stop.hidden = progress.hidden = !batch;
    if (batch) {
        progress.max = batch.total;
        progress.value = batch.done;
        stop.disabled = batch.stop;
    }
}

async function applyCharacterDefaults() {
    try {
        if (!await preferences.inherit()) return;
        preferences.chatChanged();
        tracker.reset();
    } catch (error) {
        toastr.error('Could not save this character’s settings in the new chat. ' + error.message);
    }
}

async function init() {
    const response = await fetch(new URL('./settings.html', import.meta.url));
    if (!response.ok) throw new Error('Could not load WBU Companion settings.');
    document.getElementById('extensions_settings').insertAdjacentHTML('beforeend', await response.text());
    root = document.getElementById('wbu-settings');
    preferences.bind(root);
    root.querySelector('#wbu-keep-enabled').addEventListener('change', event => {
        extension_settings[KEY] = { ...extension_settings[KEY], keepEnabled: event.target.checked };
        saveSettingsDebounced();
        tracker.reset();
    });
    for (const input of root.querySelectorAll('[data-setting]')) {
        input.addEventListener('change', () => {
            const setting = input.dataset.setting;
            if (input.type === 'number' && (!input.value || !input.checkValidity())) {
                input.value = getOptions()[setting];
                toastr.error('Enter a whole number between 0 and 100000.');
                return;
            }
            const value = input.type === 'checkbox' ? input.checked : input.value;
            change({ [setting]: input.type === 'checkbox' || setting === 'mode' ? value : Number(value) });
        });
    }
    root.querySelector('#wbu-notify').addEventListener('change', event => {
        change({ hudConfig: { ...getOptions().hudConfig, notify: event.target.checked } });
    });
    root.querySelector('#wbu-batch').addEventListener('change', tracker.refresh);
    root.querySelector('[data-action="stop-batch"]').addEventListener('click', tracker.stopCatchUp);
    root.querySelector('[data-action="catch-up"]').addEventListener('click', () => {
        const count = batchSize();
        if (count && confirm('Process ' + count + ' earlier ' + (count === 1 ? 'reply' : 'replies') + ' using up to ' + count
            + (count === 1 ? ' AI request?' : ' AI requests?') + ' Your provider may charge for each request.')) tracker.catchUp(count);
    });
    root.querySelector('[data-action="open"]').addEventListener('click', open);
    root.querySelector('[data-action="update"]').addEventListener('click', () => tracker.update());
    root.querySelector('[data-action="hud-setup"]').addEventListener('click', hud.setup);
    root.querySelector('[data-action="hud-reset"]').addEventListener('click', hud.resetPosition);
    globalThis.wbuCodexInterceptor = tracker.intercept;
    eventSource.on(event_types.CHAT_CHANGED, () => {
        popup?.close();
        popup = null;
        document.getElementById('wbu-notice')?.remove();
        hud.clear();
        preferences.chatChanged();
        tracker.reset();
        // With no greeting, SillyTavern only emits CHAT_CHANGED.
        if (getContext().chat?.length === 0) return applyCharacterDefaults();
    });
    if (event_types.CHAT_CREATED) eventSource.on(event_types.CHAT_CREATED, applyCharacterDefaults);
    if (event_types.CHAT_RENAMED) eventSource.on(event_types.CHAT_RENAMED, preferences.moveChat);
    if (event_types.CHARACTER_RENAMED) eventSource.on(event_types.CHARACTER_RENAMED, preferences.moveCard);
    if (event_types.CHARACTER_DELETED) eventSource.on(event_types.CHARACTER_DELETED, data => preferences.moveCard(data?.character?.avatar));
    eventSource.on(event_types.MESSAGE_RECEIVED, tracker.received);
    for (const name of ['MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SWIPE_DELETED']) {
        if (event_types[name]) eventSource.on(event_types[name], tracker.reset);
    }
    for (const name of ['MESSAGE_UPDATED', 'MESSAGE_SWIPED', 'MORE_MESSAGES_LOADED',
        'CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED']) {
        if (event_types[name]) eventSource.on(event_types[name], tracker.refresh);
    }
    tracker.refresh();
}

jQuery(init);
