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
    const saving = ctx.saveMetadata ? ctx.saveMetadata() : ctx.saveChat();
    Promise.resolve(saving).catch(error => toastr.error('Could not save codex settings or edits. ' + error.message));
    // Appearance can change even while a codex update is in flight.
    if (Object.keys(patch).length === 1 && patch.hudTheme) hud.setTheme(patch.hudTheme);
    else tracker.reset();
}

function open() {
    if (!getOptions().enabled) return;
    popup?.close();
    popup = openCodex({
        getWorld: () => tracker.compute().world, getOptions: tracker.directorOptions,
        change: tracker.saveDirector, draft: tracker.draft, getPrompt: tracker.prompt,
    });
}

const hud = createHud({
    change, update: () => tracker.update(),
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
    render(options, world, status, busy, lastTracked) {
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
        root.querySelector('[data-action="update"]').disabled = busy;
        root.querySelector('#wbu-status').textContent = active ? status : 'Open a chat to use the codex.';
        root.querySelector('#wbu-hud-controls').hidden = !options.hud;
        hud.render(options, world, status, busy, lastTracked);
        renderBar(world, status, busy, open, () => tracker.update());
        popup?.refresh();
    },
});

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
        input.addEventListener('change', () => change({
            [input.dataset.setting]: input.type === 'checkbox' ? input.checked : Number(input.value),
        }));
    }
    root.querySelector('[data-action="open"]').addEventListener('click', open);
    root.querySelector('[data-action="update"]').addEventListener('click', () => tracker.update());
    root.querySelector('[data-action="hud-setup"]').addEventListener('click', hud.setup);
    root.querySelector('[data-action="hud-reset"]').addEventListener('click', hud.resetPosition);
    globalThis.wbuCodexInterceptor = tracker.intercept;
    eventSource.on(event_types.CHAT_CHANGED, () => {
        popup?.close();
        popup = null;
        hud.clear();
        preferences.chatChanged();
        tracker.reset();
    });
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
