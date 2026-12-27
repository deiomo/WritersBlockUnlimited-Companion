import { ASSISTANTS, LABELS, THEMES, TRACKER_GROUPS, VISUALS, customTools, orderedKeys, toolName, trackerSummary, hudConfiguration } from './hudData.js';
import { appearance, editValues, manageTools, namedSetups } from './hudControls.js';
import { drawVisuals } from './visuals.js';
import { drawPoses } from './poses.js';

function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(text, action, title = '') {
    const node = el('button', '', text);
    node.type = 'button';
    node.addEventListener('click', action);
    if (title) {
        node.title = title;
        node.setAttribute('aria-label', title);
    }
    return node;
}

function pitch(parent, title, body) {
    const block = el('div', 'wh-pitch');
    const heading = el('div', 'wh-row');
    const copy = button('Copy', async () => {
        try {
            await navigator.clipboard.writeText(body);
            copy.textContent = 'Copied';
        } catch {
            const input = el('textarea', 'text_pole');
            input.value = body;
            input.readOnly = true;
            block.append(input);
            input.select();
        }
    }, 'Copy ' + title);
    heading.append(el('strong', '', title), copy);
    block.append(heading, el('p', '', body));
    parent.append(block);
}

function renderValue(parent, key, value) {
    if (!value || (Array.isArray(value) && !value.length)) {
        const empty = key === 'objects' ? 'No in-world objects in this scene' : 'None reported';
        parent.append(el('span', 'wh-muted', value ? empty : 'No report yet'));
    } else if (key === 'poses') {
        parent.append(Array.isArray(value) ? drawPoses(value) : drawVisuals(value, true));
    } else if (key === 'objects') {
        parent.append(drawVisuals(value));
    } else if (key === 'health') {
        for (const row of value) {
            const line = el('div', 'wh-row');
            line.append(el('span', '', [row.name, row.status].filter(Boolean).join(' · ')));
            if (row.percent !== null) {
                line.append(el('b', '', row.percent + '%'));
                const bar = el('progress');
                bar.max = 100;
                bar.value = row.percent;
                bar.setAttribute('aria-label', row.name);
                parent.append(line, bar);
            } else parent.append(line);
        }
    } else if (key === 'threads') {
        for (const item of value) {
            parent.append(el('p', '', item.thread));
            if (item.payoff) pitch(parent, 'Possible payoff', item.payoff);
        }
    } else if (key === 'brainstorm') {
        value.forEach((item, i) => pitch(parent, 'Seed ' + (i + 1), item));
    } else if (key === 'plot' || key === 'chaos') {
        for (const [part, body] of Object.entries(value)) pitch(parent, LABELS[part], body);
    } else if (Array.isArray(value)) {
        const list = el('ul');
        for (const item of value) list.append(el('li', '', item));
        parent.append(list);
    } else {
        parent.append(el('p', '', value));
    }
}

// All theme artwork is local and decorative.
const marks = {
    midnight: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z M16 2v6m-3-3h6 M21 8v4m-2-2h4',
    spotlight: 'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z M4 3v4M2 5h4 M19 17v4m-2-2h4',
    aurora: 'M2 17 8 8l5 7 4-6 5 8M2 21h20M11 5l1-3 1 3 3 1-3 1-1 3-1-3-3-1Z',
    evergreen: 'M5 18C0 8 11 6 21 3c0 11-4 20-16 15Zm-2 4 12-12M9 16v-5m2 3h5',
};

function mark(theme) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', marks[theme]);
    svg.append(path);
    return svg;
}

function controls(parent, options, change, busy, setups, saveSetups) {
    const actions = el('div', 'wh-actions');
    actions.append(button('Manage trackers', () => manageTools(options, change)),
        button('Appearance', () => appearance(options, change)),
        button('Saved setups', () => namedSetups(options, change, setups, saveSetups)));
    for (const item of actions.children) item.disabled = busy;
    parent.append(actions);
    const themes = el('fieldset', 'wh-themes');
    themes.append(el('legend', 'wh-label', 'Themes'));
    const grid = el('div', 'wh-theme-grid');
    for (const [id, name] of Object.entries(THEMES)) {
        const row = el('label', 'wh-theme');
        row.dataset.swatch = id;
        const input = el('input');
        input.type = 'radio';
        input.name = 'wbu-hud-theme';
        input.value = id;
        input.checked = options.hudTheme === id;
        input.addEventListener('change', () => {
            if (input.checked) change({ hudTheme: id });
        });
        row.append(mark(id), name, input);
        grid.append(row);
    }
    themes.append(grid, el('p', 'wh-muted', 'Switch styles anytime. Your tools stay selected.'));
    parent.append(themes);
    const tools = new Set(options.hudTools);
    const custom = customTools(options).map(tool => tool.id);
    const groups = [...TRACKER_GROUPS, ...(custom.length ? [['Custom trackers', custom]] : []), ['Visuals', VISUALS], ['Writing assistants', ASSISTANTS]];
    for (const [title, keys] of groups) {
        const heading = el('h4', '', title);
        heading.append(el('span', 'wh-count', keys.filter(key => tools.has(key)).length + ' / ' + keys.length));
        parent.append(heading);
        const choices = el('div', 'wh-choices');
        for (const key of keys) {
            const row = el('label');
            const input = el('input');
            input.type = 'checkbox';
            input.value = key;
            input.checked = tools.has(key);
            input.disabled = busy;
            input.addEventListener('change', () => {
                if (input.checked) tools.add(key);
                else tools.delete(key);
                change({ hudTools: [...tools] });
            });
            if (key === 'objects') row.className = 'wh-wide';
            row.append(input, toolName(key, options));
            choices.append(row);
        }
        parent.append(choices);
    }
    parent.append(el('p', 'wh-muted', options.inject
        ? 'Use Manage trackers to choose which trackers guide replies. Assistants and visuals stay in the HUD.'
        : 'Continuity sharing is off. All reports stay in the HUD.'));
}

function delta(parent, before, after) {
    if (before == null || after == null || JSON.stringify(before) === JSON.stringify(after)) return;
    if (Array.isArray(before) && Array.isArray(after) && after.some(row => row?.name)) {
        for (const row of after) {
            const old = before.find(item => item.name === row.name);
            if (old?.percent != null && row.percent != null && old.percent !== row.percent) {
                parent.append(el('small', 'wh-delta', row.name + ' · ' + old.percent + '% → ' + row.percent + '%'));
            }
        }
        return;
    }
    const shorten = text => text.length > 65 ? text.slice(0, 64) + '…' : text;
    parent.append(el('small', 'wh-delta', shorten(trackerSummary(before)) + ' → ' + shorten(trackerSummary(after))));
}

function sceneBanner(parent, scene, hud, prior) {
    const banner = el('section', 'wh-scene');
    const heading = [];
    if (scene.includes('chapter')) heading.push(hud.chapter);
    if (scene.includes('day')) heading.push(/^day\b/i.test(hud.day) ? hud.day : LABELS.day + ' ' + hud.day);
    if (heading.length) banner.append(el('small', '', heading.join('  ·  ')));
    if (scene.includes('location')) banner.append(el('strong', '', hud.location));
    const meta = el('div', 'wh-scene-meta');
    for (const key of ['date', 'time', 'weather']) {
        if (!scene.includes(key)) continue;
        const tile = el('div');
        tile.append(el('span', '', LABELS[key]), hud[key]);
        meta.append(tile);
    }
    if (meta.children.length) banner.append(meta);
    for (const key of scene) delta(banner, prior?.[key], hud[key]);
    parent.append(banner);
}

function reports(parent, tab, options, hud, expanded, setup, prior, edit, busy) {
    const ideas = tab === 'ideas';
    const config = hudConfiguration(options);
    const active = orderedKeys(options).filter(key => ASSISTANTS.includes(key) === ideas);
    const keys = active.filter(key => !config.hidden.includes(key));
    if (!ideas && active.some(k => !VISUALS.includes(k))) {
        const actions = el('div', 'wh-actions');
        const editButton = button('Edit values', edit);
        editButton.disabled = busy;
        actions.append(editButton);
        if (active.includes('time') && !hud.time && keys.includes('time')) actions.append(el('small', 'wh-muted', 'Set story time or use Update'));
        parent.append(actions);
    }
    if (!keys.length) {
        const empty = el('div', 'wh-empty');
        empty.append(mark(options.hudTheme), el('strong', '', active.length ? 'All reports hidden' : ideas ? 'Choose your assistants' : 'Choose your trackers'),
            el('p', 'wh-muted', ideas ? 'Pick the writing tools you want to use.' : 'Pick what to follow, from the setting to hunger and thirst.'),
            button('Open Setup', setup));
        parent.append(empty);
        return;
    }
    if (ideas) parent.append(el('p', 'wh-muted', 'Suggestions only. Copy any idea to use in your next direction.'));
    if (!keys.some(k => hud[k] !== undefined)) {
        parent.append(el('p', 'wh-muted', 'Use Update to read the latest story reply.'));
        return;
    }
    const scene = ideas || config.order.length ? [] : ['chapter', 'day', 'location', 'date', 'time', 'weather'].filter(k => keys.includes(k) && hud[k]);
    if (scene.length) sceneBanner(parent, scene, hud, prior);
    const reports = el('div', 'wh-reports');
    parent.append(reports);
    for (const key of keys) {
        if (scene.includes(key)) continue;
        const fold = ideas || ['subtext', 'internal', 'pregnancy', 'activity'].includes(key);
        const section = el(fold ? 'details' : 'section', 'wh-report');
        section.dataset.tool = key;
        section.append(el(fold ? 'summary' : 'h4', '', toolName(key, options)));
        if (!ideas && !VISUALS.includes(key)) delta(section, prior?.[key], hud[key]);
        if (fold) {
            section.open = expanded.get(key) ?? (ideas && key === keys[0]);
            section.addEventListener('toggle', () => {
                if (section.isConnected) expanded.set(key, section.open);
            });
        }
        renderValue(section, key, hud[key]);
        reports.append(section);
    }
}

export function createHud({ change, update, position, savePosition, save, director, setups, saveSetups }) {
    const panel = el('aside');
    panel.id = 'wbu-hud';
    panel.setAttribute('aria-label', 'Writer’s Block Unlimited HUD');
    const header = el('header');
    const handle = el('div', 'wh-handle');
    handle.tabIndex = 0;
    handle.title = 'Drag or use arrow keys to move';
    const emblem = el('span', 'wh-brand');
    const title = el('div', 'wh-title');
    const caption = el('small');
    const heading = el('strong');
    title.append(caption, heading);
    handle.append(emblem, title);
    const refresh = button('Update', update, 'Update codex and HUD');
    const minimize = button('−', () => {
        minimized = !minimized;
        draw();
    });
    header.append(handle, refresh, minimize);
    const tabs = el('nav');
    const content = el('div', 'wh-body');
    const footer = el('footer');
    footer.setAttribute('role', 'status');
    panel.append(header, tabs, content, footer);
    const expanded = new Map();
    let tab = 'trackers';
    let minimized = false;
    let last;
    let drag;

    function setTheme(theme) {
        if (!Object.hasOwn(THEMES, theme)) theme = 'midnight';
        if (last) last.options = { ...last.options, hudTheme: theme };
        if (panel.dataset.theme === theme) return;
        panel.dataset.theme = theme;
        emblem.replaceChildren(mark(theme));
        caption.textContent = 'WBU / ' + THEMES[theme];
    }

    function place(point) {
        const maxX = Math.max(6, window.innerWidth - panel.offsetWidth - 6);
        const maxY = Math.max(6, window.innerHeight - panel.offsetHeight - 6);
        const x = Number.isFinite(point?.x) ? point.x : maxX - 10;
        const y = Number.isFinite(point?.y) ? point.y : 84;
        panel.style.left = Math.max(6, Math.min(maxX, x)) + 'px';
        panel.style.top = Math.max(6, Math.min(maxY, y)) + 'px';
    }

    function move(dx, dy) {
        place({ x: panel.offsetLeft + dx, y: panel.offsetTop + dy });
    }
    function remember() {
        savePosition({ x: panel.offsetLeft, y: panel.offsetTop });
    }
    handle.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        drag = { x: event.clientX - panel.offsetLeft, y: event.clientY - panel.offsetTop };
        handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
        if (drag) place({ x: event.clientX - drag.x, y: event.clientY - drag.y });
    });
    handle.addEventListener('lostpointercapture', () => {
        if (drag) remember();
        drag = null;
    });
    handle.addEventListener('keydown', event => {
        const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
        if (!step) return;
        event.preventDefault();
        move(...step);
        remember();
    });
    window.addEventListener('resize', () => { if (panel.isConnected) place(position()); });
    const observer = new ResizeObserver(() => { if (panel.isConnected && !drag) place(position()); });
    observer.observe(panel);

    function show(next) {
        tab = next;
        minimized = false;
        content.scrollTop = 0;
        draw();
    }

    function draw() {
        if (!last) return;
        const { options, world, busy, status, index, prior, retry } = last;
        const config = hudConfiguration(options);
        panel.style.setProperty('--wh-width', config.width + 'px');
        panel.style.setProperty('--wh-size', config.size + 'px');
        panel.style.opacity = config.opacity / 100;
        footer.hidden = config.hidden.includes('footer');
        if (config.hidden.includes(tab)) tab = 'setup';
        setTheme(options.hudTheme);
        heading.textContent = options.mode === 'roleplay' ? 'Player’s journal' : 'Director’s desk';
        const scroll = content.scrollTop;
        const focus = content.contains(document.activeElement) ? document.activeElement.value : null;
        if (!panel.isConnected) document.body.append(panel);
        panel.classList.toggle('wh-mini', minimized);
        minimize.textContent = minimized ? '+' : '−';
        minimize.title = minimized ? 'Expand HUD' : 'Minimize HUD';
        minimize.setAttribute('aria-label', minimize.title);
        refresh.disabled = busy || (options.hudOnly && !options.hudTools.length);
        refresh.title = options.hudOnly ? 'Update HUD' : 'Update codex and HUD';
        refresh.setAttribute('aria-label', refresh.title);
        refresh.textContent = busy ? 'Writing…' : retry == null ? 'Update' : 'Retry #' + (retry + 1);
        if (!busy && retry != null) refresh.setAttribute('aria-label', 'Retry message ' + (retry + 1));
        const labels = { trackers: 'Trackers', ideas: 'Assistants', setup: 'Setup' };
        tabs.replaceChildren(...Object.entries(labels).filter(([key]) => !config.hidden.includes(key)).map(([key, label]) => {
            const item = button(label, () => show(key));
            item.setAttribute('aria-pressed', String(key === tab));
            return item;
        }));
        content.replaceChildren();
        if (tab === 'setup') controls(content, options, change, busy, setups, saveSetups);
        else reports(content, tab, options, world.hud ?? {}, expanded, () => show('setup'), prior,
            () => editValues(options, world.hud ?? {}, save, director), busy);
        if (focus) {
            const input = [...content.querySelectorAll('input')].find(item => item.value === focus);
            input?.focus({ preventScroll: true });
        }
        content.scrollTop = scroll;
        footer.textContent = status && status !== 'Updated' ? status : index >= 0 ? 'Last update · message ' + (index + 1) : 'Waiting for a story reply';
        place(position());
    }

    function clear() {
        document.getElementById('wbu-tools')?.close();
        panel.remove();
        content.replaceChildren();
        expanded.clear();
        last = null;
        tab = 'trackers';
        minimized = false;
    }

    function render(options, world, status, busy, index, prior, retry) {
        if (!world || !(options.hud || options.hudOnly)) return clear();
        last = { options, world, status, busy, index, prior, retry };
        draw();
    }

    return { render, clear, setTheme, setup: () => show('setup'), resetPosition: () => { savePosition(null); place(null); } };
}
