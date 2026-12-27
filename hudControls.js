import { TRACKERS, clockTime, toolName, hudSetup, hudSchema, orderedKeys, cleanHud } from './hudData.js';

function el(tag, text = '', cls = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    return node;
}

function button(label, action, title) {
    const node = el('button', label);
    node.type = 'button';
    node.addEventListener('click', action);
    if (title) node.setAttribute('aria-label', node.title = title);
    return node;
}

function field(title, value, type = 'text', max = 440) {
    const input = el(type === 'list' ? 'textarea' : 'input', '', 'text_pole');
    if (type !== 'list') input.type = type;
    input.value = value ?? '';
    input.maxLength = max;
    input.placeholder = title;
    input.setAttribute('aria-label', title);
    return input;
}

function check(title, checked, action) {
    const node = el('input');
    node.type = 'checkbox';
    node.setAttribute('aria-label', title);
    node.checked = checked;
    node.onchange = () => action(node.checked);
    return node;
}

function modal(title) {
    const dialog = el('dialog');
    dialog.id = 'wbu-tools';
    dialog.setAttribute('aria-label', title);
    const close = () => dialog.close();
    const head = el('header');
    head.append(el('h2', title), button('Close', close));
    const body = el('div', '', 'wh-scroll');
    const actions = el('footer');
    const error = el('div');
    error.setAttribute('role', 'alert');
    dialog.append(head, body, error, actions);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    const show = () => dialog.showModal();
    return { body, actions, close, show, error };
}

function healthEditor(parent, values) {
    const list = el('div');
    function add(value = {}) {
        const row = el('div', '', 'wh-health');
        const percent = field('Health %', value.percent, 'number');
        percent.min = 0;
        percent.max = 100;
        row.append(field('Name', value.name), percent, field('Condition', value.status),
            button('×', () => row.remove(), 'Remove health row'));
        list.append(row);
    }
    for (const value of values ?? []) add(value);
    if (!list.childElementCount) add();
    parent.append(list, button('+ Add character', () => add()));
    return () => {
        const result = [];
        for (const row of list.children) {
            const [name, percent, status] = row.querySelectorAll('input');
            if (!name.value.trim() && !percent.value && !status.value.trim()) continue;
            if (!name.value.trim() || (!percent.value && !status.value.trim()) || !percent.checkValidity()) {
                throw new Error('Each health row needs a name and either a condition or a percentage from 0 to 100.');
            }
            result.push({ name: name.value, percent: percent.value, status: status.value });
        }
        return result;
    };
}

const tracker = key => TRACKERS.includes(key) || key.startsWith('custom_');

export function editValues(options, hud, save, director) {
    const { body, actions, show, close, error } = modal('Edit tracker values');
    const schema = hudSchema(options);
    const { position, anchor } = director();
    body.append(el('p', position + ' · Changes follow this message and swipe. Future updates can change these values.'));
    const read = new Map();
    for (const key of orderedKeys(options).filter(tracker)) {
        const name = toolName(key, options);
        const group = el('section');
        body.append(group);
        group.append(el('strong', name));
        if (key === 'health') {
            read.set(key, healthEditor(group, hud[key]));
            continue;
        }
        const list = Array.isArray(schema[key]);
        const input = field(name, list ? hud[key]?.join('\n') : hud[key], list ? 'list' : 'text', list ? 7100 : 440);
        if (list) group.append(el('small', 'One item per line'));
        if (key === 'time') {
            input.placeholder = '6:02 PM';
            group.append(el('small', 'Enter story time, e.g. 6:02 AM or 18:02.'));
        }
        group.append(input);
        read.set(key, () => {
            const raw = input.value.trim();
            if (key === 'time' && raw && !clockTime(raw)) throw new Error('Enter a valid story time, e.g. 6:02 PM.');
            if (list) return raw.split('\n').map(line => line.trim()).filter(Boolean);
            return raw;
        });
    }
    const saveButton = button('Save values', async () => {
        try {
            const changes = [];
            for (const [key, get] of read) {
                const raw = get();
                if (!raw.length && hud[key] == null) continue;
                const value = cleanHud({ [key]: raw }, options)?.[key] ?? null;
                if (Array.isArray(raw) && (value?.length !== raw.length || raw.some(item => typeof item === 'string' && item.length > 440))) {
                    throw new Error('Check ' + toolName(key, options) + ' for duplicates, too many rows or long lines.');
                }
                if (JSON.stringify(value) !== JSON.stringify(hud[key] ?? null)) changes.push({ kind: 'hud', field: key, value });
            }
            saveButton.disabled = true;
            if (changes.length) await save({ changes }, anchor);
            close();
        } catch (problem) {
            saveButton.disabled = false;
            error.textContent = problem.message;
        }
    });
    actions.append(saveButton);
    show();
}

export function manageTools(options, change) {
    const { body, actions, show, close, error } = modal('Manage trackers');
    const draft = { ...options, ...hudSetup(options) };
    const config = draft.hudConfig;
    const hidden = new Set(config.hidden);
    const muted = new Set(config.muted);
    const table = el('div', '', 'wh-settings-grid');
    function draw() {
        const keys = orderedKeys(draft).filter(tracker);
        table.replaceChildren(...['Tracker', 'Show', 'Guide', 'Order'].map(label => el('small', label)));
        if (!keys.length) table.replaceChildren(el('span', 'Select trackers in Setup or add one below.', 'wh-all'));
        for (const [i, key] of keys.entries()) {
            const title = toolName(key, draft);
            const toggle = (set, on) => on ? set.delete(key) : set.add(key);
            const move = delta => {
                [keys[i], keys[i + delta]] = [keys[i + delta], keys[i]];
                config.order = keys;
                draw();
            };
            const order = el('div', '', 'wh-pair');
            const up = button('↑', () => move(-1), 'Move ' + title + ' up');
            const down = button('↓', () => move(1), 'Move ' + title + ' down');
            up.disabled = !i;
            down.disabled = i === keys.length - 1;
            order.append(up, down);
            table.append(el('span', title), check('Show ' + title, !hidden.has(key), on => toggle(hidden, on)),
                check('Guide with ' + title, !muted.has(key), on => toggle(muted, on)), order);
        }
    }
    body.append(el('p', 'Show displays a tracker in the HUD. Guide shares its value with the story AI. The update AI still maintains selected trackers.'),
        table);
    if (!options.inject) body.append(el('p', 'Sharing is off in Extensions. Guide takes effect when you turn it on.'));
    const custom = el('div');
    function customRows() {
        custom.replaceChildren();
        for (const item of config.custom) {
            const row = el('section');
            const name = field('Tracker name', item.label, 'text', 40);
            const rule = field('What to track', item.rule, 'text', 250);
            name.oninput = () => { item.label = name.value; draw(); };
            rule.oninput = () => { item.rule = rule.value; };
            row.append(name, rule, button('Remove', () => {
                config.custom = config.custom.filter(tool => tool !== item);
                draft.hudTools = draft.hudTools.filter(key => key !== item.id);
                customRows();
                draw();
            }));
            custom.append(row);
        }
    }
    const add = button('+ Custom tracker', () => {
        if (config.custom.length >= 30) { error.textContent = 'Up to 30 custom trackers.'; return; }
        const id = 'custom_' + Date.now().toString(36);
        config.custom.push({ id, label: '', rule: '' });
        draft.hudTools.push(id);
        customRows();
        draw();
        custom.lastChild.querySelector('input').focus();
    });
    body.append(el('h3', 'Custom trackers'), el('p', 'Give each a name and a short instruction, like “Mana” and “Remaining mana out of 100”.'),
        custom, add);
    actions.append(button('Save trackers', () => {
        const names = new Set(TRACKERS.map(key => toolName(key, options).toLowerCase()));
        for (const item of config.custom) {
            const key = item.label.trim().toLowerCase();
            if (!key || names.has(key) || !item.rule.trim()) {
                error.textContent = 'Use a unique name and an instruction for each custom tracker.';
                return;
            }
            names.add(key);
        }
        config.hidden = [...hidden];
        config.muted = [...muted];
        change(hudSetup(draft));
        close();
    }));
    customRows();
    draw();
    show();
}

export function appearance(options, change) {
    const { body, actions, show, close } = modal('HUD appearance');
    const config = hudSetup(options).hudConfig;
    for (const [key, label, min, max, unit] of [['width', 'Width', 290, 650, 'px'], ['size', 'Text size', 12, 22, 'px'], ['opacity', 'Opacity', 40, 100, '%']]) {
        const row = el('label', label);
        const slider = field(label, config[key], 'range');
        slider.min = min;
        slider.max = max;
        slider.value = config[key];
        const value = el('strong', config[key] + unit);
        slider.oninput = () => {
            config[key] = Number(slider.value);
            value.textContent = config[key] + unit;
        };
        row.append(value, slider);
        body.append(row);
    }
    body.append(el('h3', 'Show in the HUD'));
    const hidden = new Set(config.hidden);
    for (const [title, keys] of [['Trackers', ['trackers']], ['Assistants', ['ideas']], ['Pose Visuals', ['poses']], ['HTML In World Objects', ['objects']], ['Status bar', ['footer']]]) {
        const row = el('label', title);
        row.append(check(title, !hidden.has(keys[0]), on => on ? hidden.delete(keys[0]) : hidden.add(keys[0])));
        body.append(row);
    }
    const toast = el('label', 'Show brief update notifications');
    toast.append(check('Show brief update notifications', config.notify, on => { config.notify = on; }));
    body.append(toast);
    actions.append(button('Reset defaults', () => {
        change({ hudConfig: { ...config, width: 372, opacity: 100, size: 14, notify: true, hidden: config.hidden.filter(tracker) } });
        close();
    }), button('Apply', () => {
        change({ hudConfig: { ...config, hidden: [...hidden] } });
        close();
    }));
    show();
}

export function namedSetups(options, change, setups, saveSetups) {
    const { body, actions, show, close, error } = modal('Saved setups');
    body.append(el('p', 'Reuse selected tools, custom instructions, sharing choices and appearance across chats. Story values, connections and lorebook access stay separate.'));
    const name = field('Setup name', '', 'text', 50);
    const list = el('div');
    let saved = [...setups()];
    function draw() {
        list.replaceChildren();
        for (const item of saved) {
            const row = el('div', '', 'wh-saved');
            row.append(el('strong', item.name), button('Load', () => {
                change(hudSetup(item));
                close();
            }), button('Delete', () => {
                if (!confirm('Delete the saved setup “' + item.name + '”?')) return;
                saved = saved.filter(s => s !== item);
                saveSetups(saved);
                draw();
            }));
            list.append(row);
        }
    }
    actions.append(button('Save setup', () => {
        const label = name.value.trim();
        if (!label) { error.textContent = 'Enter a name for this setup.'; return; }
        const other = saved.filter(item => item.name.toLowerCase() !== label.toLowerCase());
        if (other.length < saved.length && !confirm('Replace the saved setup “' + label + '”?')) return;
        saved = [...other, { name: label, ...hudSetup(options) }];
        saveSetups(saved);
        name.value = error.textContent = '';
        draw();
    }));
    body.append(list, name);
    draw();
    show();
}
