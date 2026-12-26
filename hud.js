import { ASSISTANTS, LABELS, SETUPS, TRACKERS, hudKeys, setupFor } from './hudData.js';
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
        parent.append(el('span', 'wh-muted', value ? 'None reported' : 'No report yet'));
    } else if (key === 'poses') {
        parent.append(drawPoses(value));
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

function controls(parent, options, change, busy) {
    const label = el('label', 'wh-label', 'Complete tracker');
    const select = el('select');
    for (const [id, [title]] of Object.entries(SETUPS)) select.add(new Option(title, id));
    select.value = Object.hasOwn(SETUPS, options.hudSetup) ? options.hudSetup : 'directorFancy';
    select.disabled = busy;
    select.addEventListener('change', () => change({ hudSetup: select.value }));
    label.append(select);
    parent.append(label, el('p', 'wh-muted', 'Changes apply on the next update. Included fields are checked automatically.'));
    const tools = new Set(Array.isArray(options.hudTools) ? options.hudTools : []);
    for (const [title, keys] of [['Standalone trackers', TRACKERS], ['Writing assistants', ASSISTANTS]]) {
        parent.append(el('h4', '', title));
        const choices = el('div', 'wh-choices');
        for (const key of keys) {
            const row = el('label');
            const input = el('input');
            const included = setupFor(options)[1].includes(key);
            input.type = 'checkbox';
            input.checked = included || tools.has(key);
            input.disabled = busy || included;
            input.addEventListener('change', () => {
                if (input.checked) tools.add(key);
                else tools.delete(key);
                change({ hudTools: [...tools] });
            });
            row.append(input, LABELS[key]);
            choices.append(row);
        }
        parent.append(choices);
    }
    parent.append(el('p', 'wh-muted', options.inject
        ? 'Trackers guide your next reply. Writing assistants and Pose Visuals stay in the HUD.'
        : 'Continuity sharing is off. All reports stay in the HUD.'));
}

function reports(parent, tab, options, hud, expanded) {
    const ideas = tab === 'ideas';
    const keys = hudKeys(options).filter(key => ASSISTANTS.includes(key) === ideas);
    if (!keys.length) {
        parent.append(el('p', 'wh-muted', ideas ? 'Choose writing assistants in Setup.' : 'Choose a tracker in Setup.'));
        return;
    }
    if (ideas) parent.append(el('p', 'wh-muted', 'Suggestions only. Copy any idea to use in your next direction.'));
    if (!keys.some(k => hud[k] !== undefined)) {
        parent.append(el('p', 'wh-muted', 'Use Update to read the latest story reply.'));
        return;
    }
    const compact = !ideas && ['directorFancy', 'roleplayFancy', 'essentialsFancy'].includes(options.hudSetup);
    const scene = compact ? ['chapter', 'day', 'location', 'date', 'time', 'weather'].filter(k => keys.includes(k) && hud[k]) : [];
    if (scene.length) {
        const banner = el('section', 'wh-scene');
        if (hud.chapter || hud.day) banner.append(el('small', '', hud.chapter || hud.day));
        if (hud.location) banner.append(el('strong', '', hud.location));
        banner.append(el('div', '', [hud.date, hud.time, hud.weather].filter(Boolean).join(' · ')));
        parent.append(banner);
    }
    for (const key of keys) {
        if (scene.includes(key)) continue;
        const fold = ideas || ['subtext', 'internal', 'pregnancy', 'activity'].includes(key);
        const section = el(fold ? 'details' : 'section', 'wh-report');
        section.append(el(fold ? 'summary' : 'h4', '', LABELS[key]));
        if (fold) {
            section.open = expanded.get(key) ?? (ideas && key === keys[0]);
            section.addEventListener('toggle', () => {
                if (section.isConnected) expanded.set(key, section.open);
            });
        }
        renderValue(section, key, hud[key]);
        parent.append(section);
    }
}

export function createHud({ change, update, position, savePosition }) {
    const panel = el('aside');
    panel.id = 'wbu-hud';
    panel.setAttribute('aria-label', 'Writer’s Block Unlimited HUD');
    const header = el('header');
    const handle = el('div', 'wh-handle');
    handle.tabIndex = 0;
    handle.title = 'Drag or use arrow keys to move';
    handle.append(el('span', 'wh-brand', 'WBU'), el('strong', '', 'Director’s desk'));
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
        const { options, world, busy, status, index } = last;
        const scroll = content.scrollTop;
        const focus = content.contains(document.activeElement) ? document.activeElement.closest('label')?.textContent : null;
        if (!panel.isConnected) document.body.append(panel);
        panel.classList.toggle('wh-mini', minimized);
        minimize.textContent = minimized ? '+' : '−';
        minimize.title = minimized ? 'Expand HUD' : 'Minimize HUD';
        minimize.setAttribute('aria-label', minimize.title);
        refresh.disabled = busy;
        refresh.textContent = busy ? 'Writing…' : 'Update';
        const labels = { trackers: 'Trackers', ideas: 'Assistants', setup: 'Setup' };
        tabs.replaceChildren(...Object.entries(labels).map(([key, label]) => {
            const item = button(label, () => show(key));
            item.setAttribute('aria-pressed', String(key === tab));
            return item;
        }));
        content.replaceChildren();
        if (tab === 'setup') controls(content, options, change, busy);
        else reports(content, tab, options, world.hud ?? {}, expanded);
        if (focus) {
            const label = [...content.querySelectorAll('label')].find(row => row.textContent === focus);
            label?.querySelector('input, select')?.focus({ preventScroll: true });
        }
        content.scrollTop = scroll;
        footer.textContent = status && status !== 'Updated' ? status : index >= 0 ? 'Last update · message ' + (index + 1) : 'Waiting for a story reply';
        place(position());
    }

    function clear() {
        panel.remove();
        content.replaceChildren();
        expanded.clear();
        last = null;
        tab = 'trackers';
        minimized = false;
    }

    function render(options, world, status, busy, index) {
        if (!world || !options.hud) return clear();
        last = { options, world, status, busy, index };
        draw();
    }

    return { render, clear, setup: () => show('setup'), resetPosition: () => { savePosition(null); place(null); } };
}
