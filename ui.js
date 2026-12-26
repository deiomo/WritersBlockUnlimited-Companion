import { fieldsFor, relatedNotes } from './prompt.js';
import { nameKey } from './text.js';
import { PROFILES, LABELS, LISTS, SCALES, SIMULATION, formText, profileNames, profileText } from './profiles.js';
import { normalizeUpdate, normalizeProfile, overrideKey } from './core.js';

function el(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

function button(label, action, className = '') {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
}

export function renderBar(world, status, busy, open, update) {
    let bar = document.getElementById('wbu-bar');
    if (!world) return bar?.remove();
    if (!bar) {
        bar = el('div', 'wbu-actions');
        bar.id = 'wbu-bar';
        document.getElementById('form_sheld')?.prepend(bar);
    }
    const scene = world.scene;
    const where = [scene?.chapter, scene?.location, scene?.time].filter(Boolean).join(' · ');
    const summary = el('span', 'wbu-summary', where || world.npcs.length + ' characters · ' + world.locations.length + ' locations');
    summary.title = summary.textContent;
    const refresh = button('Update', update);
    refresh.disabled = busy;
    bar.replaceChildren(button('Codex', open, 'wbu-primary'), summary, el('small', '', status), refresh);
}

const labels = {
    npcs: 'Characters', locations: 'Locations', news: 'News', alife: 'A-Life',
    ...LABELS, online: 'On scene', offline: 'Off screen',
};
const label = key => labels[key] || key[0].toUpperCase() + key.slice(1);

function note(parent, key, value) {
    if (!value?.length) return;
    parent.append(el('dt', '', label(key)), el('dd', '', Array.isArray(value) ? value.join('\n') : value));
}

function groups(kind, options) {
    const result = [...PROFILES[kind]];
    const enabled = SIMULATION.filter(key => options[key]);
    if (enabled.length) result.push(['Possible developments', 'simulation', enabled]);
    return result;
}

function editor(pane, { kind, entry, options, draft, save, cancel }) {
    const form = el('form', 'wbu-editor');
    const hint = el('small', '', 'Changes take priority from this point forward. Clear a field to let the tracker write it again.');
    const fields = fieldsFor(kind, options);
    const inputs = {};
    const error = el('div', 'wbu-error');
    error.setAttribute('role', 'alert');
    const submit = el('button', 'wbu-primary', 'Save entry');
    submit.type = 'submit';
    const actions = el('div', 'wbu-actions');
    actions.append(submit, button('Cancel', cancel));
    form.append(el('h3', '', entry ? 'Edit ' + entry.name : kind === 'npcs' ? 'New character' : 'New location'), hint);
    if (!entry) {
        const brief = el('textarea', 'text_pole');
        brief.placeholder = kind === 'npcs' ? 'A night porter who collects overheard apologies' : 'A tidal library reached only at low water';
        brief.setAttribute('aria-label', 'Writing brief');
        brief.maxLength = 2000;
        const write = button('Draft from brief', async () => {
            if (!brief.value.trim()) return brief.focus();
            write.disabled = submit.disabled = true;
            write.textContent = 'Writing…';
            error.textContent = '';
            try {
                const result = await draft(kind, brief.value.trim());
                for (const key of fields) inputs[key].value = formText(result[key]);
            } catch (err) {
                error.textContent = err.message;
            } finally {
                write.disabled = submit.disabled = false;
                write.textContent = 'Draft from brief';
            }
        });
        form.append(brief, write, el('small', '', 'Drafting replaces the fields below. Review before saving.'));
    }
    form.append(error);
    for (const [title, tag, keys] of groups(kind, options)) {
        const group = el('fieldset', 'wbu-group');
        group.append(el('legend', '', title));
        if (tag === 'simulation') group.append(el('small', '', 'These notes guide optional developments. They stay outside the Workbench profile.'));
        for (const key of keys) {
            const row = el('label', '', keys.length === 1 && tag !== 'simulation' ? '' : label(key));
            const single = ['name', 'fullName', 'aliases', 'age', 'race', 'role', 'tone', 'type', 'keys', 'partOf', 'contains'];
            const input = el(key === 'scale' ? 'select' : single.includes(key) ? 'input' : 'textarea', 'text_pole');
            input.setAttribute('aria-label', label(key));
            if (key === 'scale') {
                input.append(new Option('Unspecified', ''), ...SCALES.map(scale => new Option(scale, scale)));
            } else {
                if (key === 'name') input.maxLength = 60;
                else if (!LISTS.has(key) && key !== 'notes') input.maxLength = 600;
                if (LISTS.has(key)) input.placeholder = 'One per line, up to eight lines';
                if (key === 'aliases' || key === 'keys') input.placeholder = 'Separate with commas';
            }
            input.value = formText(entry?.[key]);
            input.required = key === 'name';
            input.readOnly = key === 'name' && Boolean(entry);
            inputs[key] = input;
            row.append(input);
            group.append(row);
        }
        form.append(group);
    }
    form.append(actions);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const raw = Object.fromEntries(fields.map(key => [key, inputs[key].value.trim()]));
        const clean = normalizeUpdate({ [kind]: [raw] }, options)?.[kind][0];
        if (!clean) {
            error.textContent = 'Enter a valid name.';
            return pane.scrollTo(0, 0);
        }
        try {
            submit.disabled = true;
            await save(clean, fields.filter(key => raw[key] !== formText(entry?.[key])));
        } catch (err) {
            submit.disabled = false;
            error.textContent = err.message;
            pane.scrollTo(0, 0);
        }
    });
    pane.replaceChildren(form);
    pane.scrollTop = 0;
}

export function openCodex({ getWorld, getOptions, change, draft, getPrompt }) {
    const dialog = el('dialog');
    dialog.id = 'wbu-codex';
    const head = el('header', 'wbu-actions');
    const position = el('small', 'wbu-position');
    position.title = 'Edits and pins follow the latest message and swipe. Removing that message restores earlier changes.';
    head.append(el('h2', '', 'Story codex'), position, button('Close', () => dialog.close()));
    const tabs = el('div', 'wbu-actions wbu-tabs');
    const layout = el('div', 'wbu-layout');
    const sidebar = el('div', 'wbu-sidebar');
    const search = el('input', 'text_pole');
    search.type = 'search';
    search.placeholder = 'Search entries';
    search.setAttribute('aria-label', search.placeholder);
    const list = el('div', 'wbu-list');
    const pane = el('div', 'wbu-pane');
    const add = button('+ New', () => edit(null));
    sidebar.append(search, add, list);
    layout.append(sidebar, pane);
    dialog.append(head, tabs, layout);
    let kind = 'npcs';
    let selected = '';
    let editing = false;

    function reportError(error) {
        toastr.error('Could not save the codex change. ' + error.message);
    }

    function edit(entry) {
        const options = getOptions();
        editing = true;
        sidebar.hidden = tabs.hidden = true;
        editor(pane, { kind, entry, options, draft, cancel: draw,
            async save(clean, changed) {
                const key = (entry && overrideKey(entry, options.edits?.[kind])) || nameKey(clean.name);
                if (!entry && getWorld()[kind].some(item => profileNames(item).some(n => nameKey(n) === key))) {
                    throw new Error('That name already exists. Edit the existing entry or choose another name.');
                }
                const previous = options.edits?.[kind]?.[key];
                const patch = normalizeProfile(kind, previous) ?? { name: clean.name };
                for (const field of changed) {
                    if (clean[field]) patch[field] = clean[field];
                    else delete patch[field];
                }
                if (entry && !changed.length) return draw();
                const release = entry && Object.keys(patch).length === 1 && Object.keys(previous ?? {}).length > 1;
                await change({ edits: { [kind]: { [key]: release ? null : patch } } }, options.anchor);
                selected = nameKey(clean.name);
                search.value = '';
                draw();
            },
        });
    }

    function draw() {
        editing = false;
        const world = getWorld();
        const options = getOptions();
        position.textContent = options.position;
        const keys = ['npcs', 'locations'];
        if (options.news) keys.push('news');
        if (options.alife) keys.push('alife');
        tabs.hidden = false;
        tabs.replaceChildren(...keys.map(key => {
            const title = label(key) + (key === 'alife' ? '' : ' · ' + world[key].length);
            const tab = button(title, () => {
                kind = key;
                selected = search.value = '';
                draw();
            });
            tab.setAttribute('aria-pressed', String(key === kind));
            return tab;
        }));
        const context = button('Story context', () => {
            kind = 'context';
            draw();
        });
        context.setAttribute('aria-pressed', String(kind === 'context'));
        tabs.append(context);
        pane.replaceChildren();
        pane.scrollTop = 0;
        sidebar.hidden = kind === 'alife' || kind === 'context';
        if (kind === 'context') {
            const text = options.inject ? getPrompt() || 'No continuity notes yet.' : 'Sharing is off for this chat.';
            pane.append(el('h3', '', 'Notes for the next reply'), el('p', 'wbu-context', text));
            return;
        }
        const notes = el('dl');
        if (kind === 'alife') {
            pane.append(el('h3', '', 'Possible developments'), notes);
            for (const [key, values] of Object.entries(world.alife ?? {})) note(notes, key, values);
            if (!notes.children.length) pane.append('No activity yet.');
            return;
        }
        add.hidden = kind === 'news';
        const query = search.value.trim().toLowerCase();
        const fields = fieldsFor(kind, options);
        const entries = world[kind].filter(item => fields.some(key => formText(item[key]).toLowerCase().includes(query)))
            .sort((a, b) => Number(!!b.major) - Number(!!a.major) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        const entry = entries.find(e => nameKey(e.name) === selected) ?? entries[0];
        selected = nameKey(entry?.name);
        list.replaceChildren(...entries.map(item => {
            const pick = button((item.major ? '★ ' : '') + item.name, () => {
                selected = nameKey(item.name);
                draw();
            });
            pick.setAttribute('aria-pressed', String(item === entry));
            return pick;
        }));
        if (!entry) {
            pane.append(el('p', '', query ? 'No matches.' : kind === 'news' ? 'No reports yet.' : 'Update from a story reply or choose + New to write an entry.'));
            return;
        }
        pane.append(el('h3', '', entry.name));
        const actions = el('div', 'wbu-actions');
        if (kind === 'npcs') {
            const pinned = overrideKey(entry, options.pins);
            actions.append(el('small', '', entry.major ? 'Major' : 'Minor'));
            for (const tier of pinned ? [null] : ['major', 'minor']) {
                actions.append(button(tier ? 'Pin ' + tier : 'Unpin', () => {
                    change({ pins: { [pinned ?? selected]: tier } }, options.anchor).catch(reportError);
                }));
            }
        }
        if (kind !== 'news') {
            const copy = button('Copy profile', async () => {
                const text = profileText(kind, entry);
                try {
                    await navigator.clipboard.writeText(text);
                    copy.textContent = 'Copied';
                } catch {
                    const output = el('textarea', 'text_pole');
                    output.readOnly = true;
                    output.value = text;
                    output.setAttribute('aria-label', 'Workbench profile text');
                    actions.after(output);
                    output.select();
                }
            });
            actions.append(button('Edit', () => edit(entry)), copy);
            const edited = overrideKey(entry, options.edits?.[kind]);
            if (edited) {
                actions.append(button('Undo edits', () => {
                    if (!confirm('Remove your saved version? Only automatically tracked details will remain.')) return;
                    change({ edits: { [kind]: { [edited]: null } } }, options.anchor).catch(reportError);
                }));
            }
        }
        pane.append(actions);
        if (kind === 'news') {
            pane.append(notes);
            for (const key of fields) if (key !== 'name') note(notes, key, entry[key]);
            return;
        }
        const related = relatedNotes(entry, world, options);
        for (const [title, tag, keys] of groups(kind, options)) {
            const filled = keys.filter(key => key !== 'name' && entry[key]?.length);
            if (!filled.length) continue;
            const group = el('section', 'wbu-group');
            group.append(el('h4', '', title));
            if (tag === 'simulation') group.append(el('small', '', 'Possible moves only. Excluded from copied profiles.'));
            const details = el('dl');
            for (const key of filled) {
                if (keys.length === 1 && tag !== 'simulation') {
                    group.append(el('div', 'wbu-value', formText(entry[key])));
                } else note(details, key, entry[key]);
            }
            if (details.children.length) group.append(details);
            pane.append(group);
        }
        if (related.activity || related.news) {
            const group = el('section', 'wbu-group');
            group.append(el('h4', '', 'Related world notes'), notes);
            note(notes, 'A-Life possibilities', related.activity);
            note(notes, 'news', related.news);
            pane.append(group);
        }
    }
    search.addEventListener('input', draw);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    draw();
    dialog.showModal();
    return { refresh: () => { if (!editing && dialog.open) draw(); }, close: () => dialog.close() };
}
