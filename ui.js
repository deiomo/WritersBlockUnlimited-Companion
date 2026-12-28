import { observationRows } from './observationUi.js';
import { fieldsFor, relatedNotes } from './prompt.js';
import { STATES, LIFE_STATES, suggestions } from './identity.js';
import { profileKey } from './text.js';
import { PROFILES, LABELS, LISTS, SCALES, SIMULATION, formText, profileNames, profileText } from './profiles.js';
import { editProfile, locksFor, mergePlan, mergeBatch } from './continuity.js';
import { drawVisuals } from './visuals.js';
import { drawPoses } from './poses.js';
import { profileFile, worldInfoFile, importPlan, download } from './library.js';
import { LABELS as HUD_LABELS, toolName, clockTime } from './hudData.js';
import { normalizeProfile, overrideKey, MANUAL_LIST_LIMIT, MANUAL_NOTES_LIMIT } from './core.js';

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

export function renderBar(world, status, busy, open, update, hudOnly, retry, options) {
    let bar = document.getElementById('wbu-bar');
    if (!world) return bar?.remove();
    if (!bar) {
        bar = el('div', 'wbu-actions');
        bar.id = 'wbu-bar';
        document.getElementById('form_sheld')?.prepend(bar);
    }
    const scene = hudOnly ? world.hud : world.scene;
    const visible = key => !(options.hudConfig?.hidden ?? []).includes(key);
    const where = [visible('chapter') && scene?.chapter, visible('location') && scene?.location,
        visible('time') && (world.hud?.time || clockTime(scene?.time))].filter(Boolean).join(' · ');
    const summary = el('span', 'wbu-summary', where || (hudOnly ? 'HUD only'
        : world.npcs.length + ' characters · ' + world.locations.length + ' locations'));
    summary.title = summary.textContent;
    const refresh = button(retry == null ? 'Update' : 'Retry #' + (retry + 1), update);
    refresh.disabled = busy;
    bar.replaceChildren(button(hudOnly ? 'HUD history' : 'Codex', open, 'wbu-primary'), summary, el('small', '', status), refresh);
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
    const hint = el('small', '', 'Lock a field to keep its value during updates. Your edits lock automatically. Uncheck Lock to let the AI update it again.');
    const existing = locksFor(kind, entry, options);
    const locks = {};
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
                for (const key of fields) {
                    inputs[key].value = formText(result[key]);
                    if (locks[key]) locks[key].checked = Boolean(inputs[key].value);
                }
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
            const input = el(['scale', 'lifeState'].includes(key) ? 'select' : single.includes(key) ? 'input' : 'textarea', 'text_pole');
            input.setAttribute('aria-label', label(key));
            if (key === 'lifeState') {
                input.append(new Option('Unspecified', ''), ...LIFE_STATES.map(state => new Option(label(state), state)));
            } else if (key === 'scale') {
                input.append(new Option('Unspecified', ''), ...SCALES.map(scale => new Option(scale, scale)));
            } else {
                if (key === 'name') input.maxLength = 60;
                else if (!LISTS.has(key) && !['notes', 'aliases', 'keys'].includes(key)) input.maxLength = 600;
                if (key === 'notes') input.maxLength = MANUAL_NOTES_LIMIT;
                if (LISTS.has(key)) input.placeholder = 'One per line';
                if (key === 'bonds') input.placeholder = 'One per line, e.g. Mara — trusts her after the rescue';
                if (key === 'aliases' || key === 'keys') input.placeholder = 'Separate with commas';
            }
            input.value = formText(entry?.[key]);
            input.required = key === 'name';
            input.readOnly = key === 'name' && Boolean(entry);
            inputs[key] = input;
            row.append(input);
            const block = el('div', 'wbu-property');
            block.append(row);
            if (key !== 'name') {
                const toggle = el('label', 'wbu-lock');
                const lock = el('input');
                lock.type = 'checkbox';
                lock.checked = Object.hasOwn(existing, key);
                lock.setAttribute('aria-label', 'Lock ' + label(key));
                let explicit = false;
                lock.addEventListener('change', () => { explicit = true; });
                input.addEventListener('input', () => {
                    if (!explicit) lock.checked = Boolean(input.value.trim());
                });
                toggle.append(lock, 'Lock');
                block.append(toggle);
                locks[key] = lock;
            }
            group.append(block);
        }
        form.append(group);
    }
    form.append(actions);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const raw = Object.fromEntries(fields.map(key => [key, inputs[key].value.trim()]));
        const clean = normalizeProfile(kind, raw, options);
        for (const key of fields) {
            const items = LISTS.has(key) ? raw[key].split(/\n/) : ['keys', 'aliases'].includes(key) ? raw[key].split(/[,;\n]/) : [];
            if (items.filter(item => item.trim()).length > MANUAL_LIST_LIMIT) {
                error.textContent = label(key) + ' allows up to ' + MANUAL_LIST_LIMIT + ' items.';
                return pane.scrollTo(0, 0);
            }
        }
        if (!clean) {
            error.textContent = 'Enter a valid name.';
            return pane.scrollTo(0, 0);
        }
        try {
            submit.disabled = true;
            const locked = new Set(Object.keys(locks).filter(key => locks[key].checked));
            await save(clean, fields, locked);
        } catch (err) {
            submit.disabled = false;
            error.textContent = err.message;
            pane.scrollTo(0, 0);
        }
    });
    pane.replaceChildren(form);
    pane.scrollTop = 0;
}

export function openCodex({ getWorld, getOptions, change, configure, draft, getPreview, timeline, historyAt }) {
    const hudOnly = getOptions().hudOnly;
    const dialog = el('dialog');
    dialog.id = 'wbu-codex';
    const head = el('header', 'wbu-actions');
    const position = el('small', 'wbu-position');
    position.title = 'Edits and pins follow the latest message and swipe. Removing that message restores earlier changes.';
    head.append(el('h2', '', hudOnly ? 'HUD history' : 'Story codex'), position, button('Close', () => dialog.close()));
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
    const filter = el('select', 'text_pole wbu-filter');
    filter.setAttribute('aria-label', 'Filter characters');
    for (const title of ['Current', 'Active', 'Recurring', 'Background', 'Missing', 'Deceased', 'Archived', 'All']) {
        filter.append(new Option(title === 'Current' ? 'All except archived' : title, title));
    }
    filter.addEventListener('change', () => { selected = ''; draw(); });
    sidebar.append(search, add, filter, list);
    layout.append(sidebar, pane);
    dialog.append(head, tabs, layout);
    let kind = hudOnly ? 'history' : 'npcs';
    let selected = '';
    let editing = false;
    let historyIndex;

    function reportError(error) {
        toastr.error('Could not save the change. ' + error.message);
    }

    function edit(entry) {
        const options = getOptions();
        editing = true;
        sidebar.hidden = tabs.hidden = true;
        editor(pane, { kind, entry, options, draft, cancel: draw,
            async save(clean, fields, locked) {
                const key = profileKey(clean.name);
                if (!entry && getWorld()[kind].some(item => profileNames(item).some(n => profileKey(n) === key))) {
                    throw new Error('That name already exists. Edit the existing entry or choose another name.');
                }
                const patch = editProfile(kind, entry, clean, fields, locked, options);
                await change(patch, options.anchor);
                selected = profileKey(clean.name);
                search.value = '';
                draw();
            },
        });
    }

    function reviewFields(review, target, source, take, conflicts, combined, index) {
        review.append(el('p', 'wbu-budget-note', 'Keep ' + target.name + ' · Combine with ' + source.name));
        if (conflicts.length) review.append(el('p', '', 'Choose which value to keep for each conflict. Locked fields stay locked.'));
        for (const { field, a, b, locked, otherLocked } of conflicts) {
            if (otherLocked && !locked) take.add(field);
            const group = el('fieldset', 'wbu-group');
            group.append(el('legend', '', label(field)));
            for (const [entry, value] of [[target, a], [source, b]]) {
                const row = el('label', 'wbu-choice');
                const pick = el('input');
                pick.type = 'radio';
                pick.name = 'merge-' + index + '-' + field;
                pick.checked = entry === (take.has(field) ? source : target);
                pick.addEventListener('change', () => entry === source ? take.add(field) : take.delete(field));
                const protectedValue = entry === target ? locked : otherLocked;
                row.append(pick, entry.name + (protectedValue ? ' (locked)' : '') + ' · ' + (value || 'Empty'));
                group.append(row);
            }
            review.append(group);
        }
        const details = el('dl');
        for (const [field, value] of Object.entries(combined)) {
            if (field !== 'name' && !conflicts.some(c => c.field === field) && formText(value) !== formText(target[field])) {
                note(details, field, value);
            }
        }
        if (details.children.length) review.append(el('h4', '', 'Combined details'), details);
    }

    function duplicateReview(world, options) {
        editing = true;
        tabs.hidden = true;
        const rows = [];
        const message = el('p', 'wbu-error');
        message.setAttribute('role', 'status');
        const cancel = button('Cancel', draw);
        const list = el('div');
        for (const category of ['npcs', 'locations']) {
            const seen = new Set();
            for (const entry of world[category]) {
                seen.add(entry);
                for (const { other, reason } of suggestions(entry, world[category], category)) {
                    if (seen.has(other)) continue;
                    const group = el('fieldset', 'wbu-group');
                    const check = el('input');
                    check.type = 'checkbox';
                    const title = el('label', 'wbu-choice');
                    title.append(check, entry.name + ' + ' + other.name);
                    const pick = el('select', 'text_pole');
                    pick.setAttribute('aria-label', 'Name to keep for ' + entry.name + ' and ' + other.name);
                    for (const item of [entry, other]) pick.append(new Option('Keep ' + item.name));
                    const separate = button('Keep separate', async () => {
                        try {
                            await change({ changes: [{ kind: category, name: entry.name, field: '$separate', value: other.id }] }, options.anchor);
                            draw();
                        } catch (error) { message.textContent = error.message; }
                    });
                    group.append(title, el('small', '', label(category) + ' · ' + reason), pick, separate);
                    list.append(group);
                    rows.push({ check, read: () => ({ kind: category, take: new Set(),
                        target: pick.selectedIndex ? other : entry, source: pick.selectedIndex ? entry : other }) });
                }
            }
        }
        const review = button('Review selected', () => {
            const selected = rows.filter(r => r.check.checked).map(r => r.read());
            if (!selected.length) { message.textContent = 'Select a pair to review.'; return; }
            try {
                mergeBatch(getWorld(), selected, getOptions());
                const summary = el('div');
                selected.forEach(({ kind, target, source, take }, index) => {
                    const { conflicts, combined } = mergePlan(kind, target, source, options, take);
                    reviewFields(summary, target, source, take, conflicts, combined, index);
                });
                const submit = button('Confirm merge (' + selected.length + ')', async () => {
                    submit.disabled = true;
                    try {
                        await change(mergeBatch(getWorld(), selected, getOptions()), options.anchor);
                        draw();
                    } catch (error) {
                        message.textContent = error.message;
                        submit.disabled = false;
                    }
                }, 'wbu-primary');
                message.textContent = '';
                pane.replaceChildren(summary, message, submit, button('Back', show), cancel);
                pane.scrollTop = 0;
            } catch (error) { message.textContent = error.message; }
        });
        review.disabled = options.busy || !rows.length;
        function show() {
            pane.replaceChildren(el('h3', '', 'Possible duplicates · ' + rows.length),
                el('p', '', 'Select each profile once. Review field choices before saving. Keep separate saves immediately.'),
                list, message, review, cancel);
            pane.scrollTop = 0;
        }
        show();
    }

    function merge(target, world, options, proposed) {
        editing = true;
        sidebar.hidden = tabs.hidden = true;
        const select = el('select', 'text_pole');
        select.setAttribute('aria-label', 'Duplicate profile');
        const sources = world[kind].filter(item => item !== target).sort((a, b) => a.name.localeCompare(b.name));
        select.append(new Option('Choose a duplicate…', ''), ...sources.map((e, i) => new Option(e.name, String(i))));
        const review = el('div');
        const actions = el('div', 'wbu-actions wbu-merge-actions');
        const take = new Set();
        const plan = () => mergePlan(kind, target, sources[select.value], options, take);
        const submit = button('Merge profiles', async () => {
            submit.disabled = true;
            try {
                const patch = mergeBatch(getWorld(), [{ kind, target, source: sources[select.value], take }], getOptions());
                await change(patch, options.anchor);
                search.value = '';
                selected = profileKey(target.name);
                draw();
            } catch (error) {
                submit.disabled = false;
                reportError(error);
            }
        }, 'wbu-primary');
        submit.disabled = true;
        actions.append(submit, button('Cancel', draw));
        select.addEventListener('change', () => {
            review.replaceChildren();
            take.clear();
            submit.disabled = !select.value;
            if (submit.disabled) return;
            const { combined, conflicts, overflow, block } = plan();
            if (overflow || block) {
                submit.disabled = true;
                review.append(el('p', 'wbu-error', block || 'The combined profile exceeds the list or notes limit. Shorten the entries before merging.'));
                return;
            }
            const source = sources[select.value];
            reviewFields(review, target, source, take, conflicts, combined, 0);
        });
        if (proposed && sources.includes(proposed)) {
            select.value = String(sources.indexOf(proposed));
            select.dispatchEvent(new Event('change'));
        }
        pane.replaceChildren(el('h3', '', 'Merge into ' + target.name), el('p', '',
            'The other name will point to this profile. This change follows the current message and swipe.'), select, review, actions);
        pane.scrollTop = 0;
    }

    function identityEditor(entry, world, options) {
        editing = true;
        sidebar.hidden = tabs.hidden = true;
        const form = el('form', 'wbu-editor');
        const link = entry.identity;
        const input = (title, value, maxLength) => {
            const row = el('label', '', title);
            const node = el('input', 'text_pole');
            node.maxLength = maxLength;
            node.value = value ?? '';
            row.append(node);
            form.append(row);
            return node;
        };
        const status = el('select', 'text_pole');
        status.setAttribute('aria-label', 'Identity status');
        for (const key of STATES) status.append(new Option(label(key), key));
        status.value = link?.status ?? 'confirmed';
        form.append(el('h3', '', 'Identity · ' + entry.name), el('p', '', 'A confirmed name becomes the profile title. The old name still finds this entry. Other states record a claim without merging profiles.'),
            el('strong', '', 'Identity status'), status);
        const name = input(kind === 'locations' ? 'Revealed place name' : 'Revealed or claimed name', link?.name, 60);
        const evidence = input('Evidence or reason', link?.evidence, 350);
        const people = input('Who knows this? Separate names with commas', link?.knownBy.join(', '), 600);
        const check = el('input');
        check.type = 'checkbox';
        check.checked = link?.public ?? false;
        const publicRow = el('label', 'wbu-choice');
        publicRow.append(check, 'Common knowledge');
        const sync = () => {
            people.disabled = check.checked || status.value === 'unknown';
            name.required = status.value !== 'unknown';
            check.disabled = status.value === 'unknown';
        };
        check.onchange = status.onchange = sync;
        sync();
        const error = el('p', 'wbu-error');
        error.setAttribute('role', 'alert');
        const actions = el('div', 'wbu-actions');
        const save = el('button', 'wbu-primary', 'Save identity');
        save.type = 'submit';
        actions.append(save, button('Cancel', draw));
        form.append(publicRow, el('small', '', 'Leave the witness list empty for a private identity. Changes follow ' + options.position + '.'), error, actions);
        form.onsubmit = async event => {
            event.preventDefault();
            const key = profileKey(name.value);
            const confirmed = status.value === 'confirmed';
            if (!key && status.value !== 'unknown') {
                error.textContent = 'Enter a name.';
                return;
            }
            if (confirmed && world[kind].some(row => row !== entry && profileNames(row).some(n => profileKey(n) === key))) {
                error.textContent = 'That name belongs to another entry. Use Merge duplicate to review the two profiles first.';
                return;
            }
            const value = { name: name.value.trim(), status: status.value, knownBy: people.value.split(','),
                public: check.checked, evidence: evidence.value.trim() };
            save.disabled = true;
            try {
                await change({ changes: [{ kind, name: entry.name, field: '$identity', value }] }, options.anchor);
                selected = confirmed ? key : profileKey(entry.name);
                search.value = '';
                draw();
            } catch (problem) {
                save.disabled = false;
                error.textContent = problem.message;
            }
        };
        pane.replaceChildren(form);
        pane.scrollTop = 0;
    }

    function identityDetails(entry, world, options) {
        const when = at => at < 0 ? 'Before chat' : 'Message ' + (at + 1);
        const link = entry.identity;
        const summary = el('section', 'wbu-bio');
        const row = el('div', 'wbu-badges');
        for (const text of [entry.archived && 'Archived', entry.relevance, link && label(link.status)]) {
            if (text) row.append(el('span', '', text));
        }
        if (row.children.length) summary.append(row);
        const dates = ['First recorded · ' + when(entry.firstSeen)];
        if (entry.lastSeen != null && entry.lastSeen !== entry.firstSeen) dates.push('Last seen · ' + when(entry.lastSeen));
        summary.append(el('small', '', dates.join('   /   ')));
        if (link) {
            const details = el('div', 'wbu-reveal');
            const confirmed = link.status === 'confirmed';
            const text = confirmed ? (link.from === link.name ? link.name : link.from + ' → ' + link.name)
                : [label(link.status), link.name].filter(Boolean).join(' · ');
            details.append(el('strong', '', text), el('small', '', (confirmed ? 'Revealed · ' : 'Recorded · ') + when(link.at)));
            if (link.evidence) details.append(el('div', '', link.evidence));
            if (link.status !== 'unknown') details.append(el('small', '', link.public ? 'Common knowledge'
                : link.knownBy.length ? 'Known by ' + link.knownBy.join(', ') : 'Private · No witnesses recorded'));
            summary.append(details);
        }
        pane.append(summary);
        for (const { other, reason } of suggestions(entry, world[kind], kind).slice(0, 5)) {
            const card = el('div', 'wbu-match');
            const actions = el('div', 'wbu-actions');
            const review = button('Review merge', () => merge(entry, world, options, other));
            const separate = button('Keep separate', () => {
                change({ changes: [{ kind, name: entry.name, field: '$separate', value: other.id }] }, options.anchor).catch(reportError);
            });
            separate.disabled = review.disabled = options.busy;
            actions.append(review, separate);
            card.append(el('strong', '', 'Possible match · ' + other.name), el('small', '', reason), actions);
            pane.append(card);
        }
        if (!entry.events?.length) return;
        const history = el('details', 'wbu-development');
        history.append(el('summary', '', 'Development history · ' + entry.events.length));
        for (const item of [...entry.events].reverse()) {
            const group = el('div', 'wbu-event');
            const details = [item.before, item.after || 'Cleared'].filter(Boolean).join(' → ');
            group.append(el('small', '', when(item.at) + ' · ' + label(item.field)), el('div', '', details));
            if (item.reason) group.append(el('small', '', item.reason));
            history.append(group);
        }
        pane.append(history);
    }

    function showHistory(world, options) {
        const { history } = timeline();
        pane.append(el('h3', '', 'Update history'));
        if (!history.length) {
            pane.append(el('p', '', 'No AI updates on this timeline yet. Use Update or catch up on earlier replies in Extensions.'));
            return;
        }
        historyIndex ??= history[0].index;
        if (!history.some(item => item.index === historyIndex)) historyIndex = history[0].index;
        const select = el('select', 'text_pole');
        select.setAttribute('aria-label', 'Update to inspect');
        for (const { index, swipe } of history) {
            select.append(new Option('Message ' + (index + 1) + (swipe ? ' · Swipe ' + swipe : ''), index));
        }
        select.value = String(historyIndex);
        select.addEventListener('change', () => {
            historyIndex = Number(select.value);
            draw();
        });
        pane.append(select, el('p', '', 'Changes from this AI update. Revert restores the earlier value on your current message. Later updates can change it again.'));
        const changes = historyAt(historyIndex);
        const display = value => {
            if (value == null) return 'Empty';
            if (Array.isArray(value)) return value.length ? value.map(display).join('\n') : 'Empty list';
            if (typeof value === 'object') return Object.entries(value).filter(([, v]) => v != null)
                .map(([key, v]) => (HUD_LABELS[key] ?? label(key)) + ' · ' + display(v)).join('\n');
            return String(value);
        };
        if (!changes.length) pane.append(el('p', '', 'No changes to active fields.'));
        for (const item of changes) {
            const { kind: section, field, name, before, after } = item;
            const group = el('section', 'wbu-group');
            const title = name ? label(section) + ' · ' + name : ({ hud: 'HUD', scene: 'Scene', alife: 'A-Life' })[section];
            const caption = field === '$entry' ? (before ? 'Removed profile' : 'New profile')
                : section === 'scene' ? HUD_LABELS[field] ?? label(field)
                    : section === 'hud' ? toolName(field, options) : label(field);
            group.append(el('h4', '', title + ' · ' + caption));
            const previous = el('div', 'wbu-diff');
            const showValue = value => {
                if (section === 'hud' && value?.length) {
                    if (field === 'poses') return Array.isArray(value) ? drawPoses(value) : drawVisuals(value, true);
                    if (field === 'objects') return drawVisuals(value);
                }
                return el('div', '', display(value));
            };
            previous.append(el('small', '', 'Before'), showValue(before), el('small', '', 'After'), showValue(after));
            group.append(previous);
            const current = name ? world[section].find(e => profileKey(e.name) === profileKey(name)) : world[section];
            const locks = name && section !== 'news' ? locksFor(section, current, options) : {};
            const whole = field === '$entry';
            const locked = whole ? current && overrideKey(current, options.edits?.[section]) : Object.hasOwn(locks, field);
            const renamed = name && !current && world[section].some(e => profileNames(e).some(n => profileKey(n) === profileKey(name)));
            const restored = whole ? Boolean(current) === Boolean(before)
                : JSON.stringify(current?.[field] ?? null) === JSON.stringify(before);
            if (field === 'name' && section !== 'news') group.append(el('small', '', 'Use Update identity to correct a revealed name.'));
            else if (renamed) group.append(el('small', '', 'This name now belongs to a different profile.'));
            else if (locked) group.append(el('small', '', 'Locked · Unlock in Edit first.'));
            else if (restored) group.append(el('small', '', 'Already at earlier value'));
            else if (name && !current && !whole) group.append(el('small', '', 'Profile no longer present'));
            else {
                const undo = button(whole && !before ? 'Remove profile' : 'Revert', async () => {
                    if (!confirm('Restore the earlier value for ' + title + ' · ' + caption + ' on ' + options.position +
                        '? This replaces its current value, including any later changes.')) return;
                    undo.disabled = true;
                    const scroll = pane.scrollTop;
                    try {
                        await change({ changes: [{ kind: section, name: current?.name ?? name, field, value: before }] }, options.anchor);
                        pane.scrollTop = scroll;
                    } catch (error) {
                        undo.disabled = false;
                        reportError(error);
                    }
                });
                undo.disabled = options.busy;
                group.append(undo);
            }
            pane.append(group);
        }
    }

    function showLibrary(world, options) {
        for (const merge of world.suspendedMerges ?? []) {
            pane.append(el('p', 'wbu-error', 'Message ' + (merge.at + 1) + ' · Merge paused for ' +
                merge.from + ' and ' + merge.name + '. The original profiles changed. Review the pair again.'));
        }
        if (world.unresolved?.length) {
            pane.append(el('h3', '', 'Unresolved names'), ...observationRows(world, async value => {
                await change({ changes: [{ kind: 'npcs', name: value.name, field: '$observation', value }] }, options.anchor);
                draw();
            }, 'menu_button'));
        }
        const mode = el('label', 'wbu-choice');
        const manual = el('input');
        manual.type = 'checkbox';
        manual.checked = Boolean(options.reviewMerges);
        manual.disabled = options.busy;
        manual.addEventListener('change', () => configure({ reviewMerges: manual.checked }));
        mode.append(manual, 'Require review before new tracker reports combine existing profiles');
        pane.append(mode);
        const review = button('Review duplicates', () => duplicateReview(world, options));
        review.disabled = options.busy;
        pane.append(review);
        if (options.undoMerge) {
            const undo = button(options.undoMerge, async () => {
                if (!confirm('Undo the most recent manual merge or batch? Later tracker updates will replay.')) return;
                undo.disabled = true;
                try {
                    await change({ undoMerge: true }, options.anchor);
                    draw();
                } catch (error) { reportError(error); undo.disabled = false; }
            });
            undo.disabled = options.busy;
            pane.append(undo);
        }
        const actions = el('div', 'wbu-actions');
        const file = el('input');
        file.type = 'file';
        file.accept = 'application/json,.json';
        file.hidden = true;
        const info = el('p');
        info.setAttribute('role', 'status');
        const load = button('Import profiles', () => file.click());
        load.disabled = options.busy;
        file.addEventListener('change', async () => {
            const selected = file.files[0];
            if (!selected) return;
            file.value = '';
            try {
                if (selected.size > 25000000) throw new Error('Select a file under 25 MB.');
                const data = JSON.parse(await selected.text());
                if (!file.isConnected) return;
                const { changes, skipped } = importPlan(data, world, options);
                const summary = skipped + ' skipped due to duplicates, ignored names or invalid entries.';
                if (!changes.length) {
                    info.textContent = 'No new profiles. ' + summary;
                    return;
                }
                const count = changes.length + (changes.length === 1 ? ' profile' : ' profiles');
                if (!confirm('Add ' + count + ' to ' + options.position + '? ' + summary)) return;
                load.disabled = true;
                await change({ changes }, options.anchor);
                const status = pane.querySelector('[role=status]');
                if (status) status.textContent = count + ' imported. ' + summary;
            } catch (error) {
                info.textContent = error.message;
                load.disabled = false;
            }
        });
        actions.append(load, file,
            button('Export profiles', () => download('WBU profiles', profileFile(world))),
            button('Export lorebook', () => download('WBU World Info', worldInfoFile(world))));
        pane.append(el('h3', '', 'Move profiles between chats'),
            el('p', '', 'Export characters and locations to a WBU file, or download a lorebook for SillyTavern World Info. Imports only add new names to this message.'),
            actions, info, el('h3', '', 'Ignored in this chat'),
            el('p', '', 'Hide matching profiles and skip future updates for these names. Remove a name to show earlier entries again. Mentions in the story and lorebooks can still appear.'));
        for (const category of ['npcs', 'locations']) {
            const rows = options.ignored?.[category] ?? [];
            const input = el('input', 'text_pole');
            input.placeholder = category === 'npcs' ? 'Character name' : 'Location name';
            input.setAttribute('aria-label', input.placeholder);
            input.maxLength = 60;
            const save = names => configure({ ignored: { ...options.ignored, [category]: names } });
            const line = el('form', 'wbu-actions wbu-ignore');
            const add = button('Ignore', () => {
                if (profileKey(input.value) && !rows.some(n => profileKey(n) === profileKey(input.value))) save([...rows, input.value.trim()]);
            });
            add.disabled = options.busy;
            line.addEventListener('submit', event => { event.preventDefault(); add.click(); });
            line.append(input, add);
            pane.append(el('h4', '', label(category)), line);
            const list = el('div', 'wbu-actions');
            for (const name of rows) {
                const item = button(name + ' ×', () => save(rows.filter(n => n !== name)));
                item.title = 'Stop ignoring ' + name;
                item.disabled = options.busy;
                list.append(item);
            }
            pane.append(list);
        }
    }

    function draw() {
        editing = false;
        const world = getWorld();
        const options = getOptions();
        position.textContent = options.position;
        const keys = hudOnly ? [] : ['npcs', 'locations'];
        if (!hudOnly && options.news) keys.push('news');
        if (!hudOnly && options.alife) keys.push('alife');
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
        const history = button('History', () => {
            kind = 'history';
            historyIndex = undefined;
            draw();
        });
        history.setAttribute('aria-pressed', String(kind === 'history'));
        tabs.append(history, context);
        if (!hudOnly) {
            const manage = button(world.unresolved?.length ? 'Manage · ' + world.unresolved.length + ' unresolved' : 'Manage', () => { kind = 'manage'; draw(); });
            manage.setAttribute('aria-pressed', String(kind === 'manage'));
            tabs.append(manage);
        }
        pane.replaceChildren();
        pane.scrollTop = 0;
        sidebar.hidden = ['alife', 'context', 'history', 'manage'].includes(kind);
        if (kind === 'manage') return showLibrary(world, options);
        if (kind === 'history') {
            showHistory(world, options);
            return;
        }
        if (kind === 'context') {
            const info = getPreview();
            pane.append(el('h3', '', 'Notes for the next reply'));
            if (options.inject && options.tokenBudget && info.used != null) {
                const count = info.estimated ? info.used + ' bytes (tokenizer unavailable)' : info.used + ' tokens';
                pane.append(el('p', 'wbu-budget-note', count + ' · Limit ' + options.tokenBudget + ' tokens' +
                    (info.trimmed ? ' · Some notes omitted' : '')));
            }
            const text = !options.inject ? 'Sharing is off for this chat.' : info.counting ? 'Counting tokens…'
                : info.text || (info.trimmed ? 'Increase the budget to fit continuity notes.' : 'No continuity notes yet.');
            pane.append(el('p', 'wbu-context', text));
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
        filter.hidden = kind !== 'npcs';
        const query = search.value.trim().toLowerCase();
        const fields = fieldsFor(kind, options);
        const entries = world[kind].filter(item => {
            if (kind === 'npcs') {
                if (filter.value === 'Current' && item.archived && !query) return false;
                if (filter.value === 'Archived' && !item.archived) return false;
                if (!['Current', 'Archived', 'All'].includes(filter.value) && item.relevance !== filter.value) return false;
            }
            return fields.some(key => formText(item[key]).toLowerCase().includes(query))
                || [item.identity?.from, item.identity?.name, item.identity?.status, item.relevance].some(s => s?.toLowerCase().includes(query));
        })
            .sort((a, b) => Number(!!b.major) - Number(!!a.major) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        const entry = entries.find(e => profileKey(e.name) === selected) ?? entries[0];
        selected = profileKey(entry?.name);
        list.replaceChildren(...entries.map(item => {
            const pick = button((item.major ? '★ ' : '') + item.name, () => {
                selected = profileKey(item.name);
                draw();
            });
            pick.setAttribute('aria-pressed', String(item === entry));
            return pick;
        }));
        if (!entry) {
            pane.append(el('p', '', query || (kind === 'npcs' && filter.value !== 'Current') ? 'No matches.' : kind === 'news' ? 'No reports yet.' : 'Update from a story reply or choose + New to write an entry.'));
            return;
        }
        pane.append(el('h3', '', entry.name));
        const actions = el('div', 'wbu-actions');
        if (kind === 'npcs') {
            const pinned = overrideKey(entry, options.pins, world.npcs);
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
            const identity = button('Update identity', () => identityEditor(entry, world, options));
            identity.disabled = options.busy;
            actions.append(identity);
            if (kind === 'npcs') {
                const archive = button(entry.archived ? 'Restore' : 'Archive', () => {
                    change({ changes: [{ kind, name: entry.name, field: '$archive', value: !entry.archived }] }, options.anchor).catch(reportError);
                });
                archive.disabled = options.busy;
                actions.append(archive);
            }
            if (world[kind].length > 1) actions.append(button('Merge duplicate', () => merge(entry, world, options)));
            const ignore = button('Ignore', () => {
                if (!confirm('Hide ' + entry.name + ' and skip its profile in this chat? You can undo this in Manage.')) return;
                const names = [...(options.ignored?.[kind] ?? []), entry.name];
                configure({ ignored: { ...options.ignored, [kind]: names } });
            });
            ignore.disabled = options.busy;
            actions.append(ignore);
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
        identityDetails(entry, world, options);
        const locked = Object.keys(locksFor(kind, entry, options)).filter(key => fields.includes(key));
        if (locked.length) pane.append(el('p', 'wbu-budget-note', 'Locked · ' + locked.map(label).join(', ')));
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
