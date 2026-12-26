import { connectionFor, sourceKey, SOURCE_DEFAULTS } from './context.js';

const INHERIT = '__wbu_inherit__';
const KEY = 'wbu_codex';

// Search titles locally. Typing never reads entries or changes permissions.
export function searchText(value) {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function bookFilter(query, selectedOnly) {
    const words = searchText(query).split(/\s+/);
    return (title, checked) => (!selectedOnly || checked) && words.every(word => title.includes(word));
}

// Describe the same inputs that historyFor and loreFor pass to the model.
export function sourceHelp(sources) {
    const updates = sources.updateLore !== 'off';
    const drafts = sources.draftLore !== 'off';
    const readers = updates && drafts ? 'Updates and new profiles use the same books.'
        : updates ? 'Only codex and HUD updates use these books.' : 'Only new profiles use these books.';
    function describe(mode, matchText) {
        if (mode === 'matched') return 'Uses entries marked as constant, plus entries whose keywords match ' + matchText + '.';
        if (mode === 'enabled') return 'The AI can read enabled entries even without a keyword match. This can reveal spoilers.';
        return '';
    }
    return {
        caption: (updates || drafts) && !sources.books.length
            ? 'Select a lorebook or turn lorebook access off.'
            : 'Choose what the AI can read in this chat.',
        updates: describe(sources.updateLore, sources.updateHistory === 1 ? 'the latest reply' : 'the selected messages'),
        drafts: describe(sources.draftLore, sources.draftHistory ? 'your description or the selected messages' : 'your description'),
        readers: updates || drafts ? readers : '',
    };
}

export function createSettings({ getContext, settings, save, listBooks, reset }) {
    const profiles = () => settings.connectionManager?.profiles ?? [];
    const values = () => settings[KEY] ?? {};
    const getProfile = task => connectionFor(task, values(), profiles());
    const getSources = () => ({ ...SOURCE_DEFAULTS, ...values().sources?.[sourceKey(getContext())] });
    let root;
    let bookRequest = 0;
    let bookRows = [];
    let search, selectedOnly, clearSearch;

    function saveSources(patch) {
        const ctx = getContext();
        if (!ctx.getCurrentChatId()) return;
        const sources = { ...values().sources, [sourceKey(ctx)]: { ...getSources(), ...patch } };
        settings[KEY] = { ...values(), sources };
        save();
        reset();
    }

    function fillProfiles() {
        for (const select of root.querySelectorAll('[data-profile]')) {
            const key = select.dataset.profile;
            const id = values()[key] ?? (key === 'profile' ? '' : INHERIT);
            select.replaceChildren();
            if (key !== 'profile') select.add(new Option('Same as codex updates', INHERIT));
            select.add(new Option('Current story connection', ''));
            for (const p of profiles()) select.add(new Option(p.name, p.id));
            if (id && id !== INHERIT && !profiles().some(p => p.id === id)) {
                select.add(new Option('Unavailable profile', id));
            }
            select.value = id;
        }
    }

    function filterBooks() {
        const matches = bookFilter(search.value, selectedOnly.checked);
        const selected = getSources().books.length;
        let visible = 0;
        for (const { row, title, input } of bookRows) {
            const show = matches(title, input.checked);
            if (row.hidden !== !show) row.hidden = !show;
            if (show) visible++;
        }
        clearSearch.hidden = !search.value;
        root.querySelector('#wbu-book-count').textContent = visible + ' shown · ' + selected + ' selected';
        root.querySelector('#wbu-no-books').textContent = visible || !bookRows.length ? ''
            : selectedOnly.checked && !selected ? 'No books selected. Turn off Selected only to browse.'
            : selectedOnly.checked ? 'No selected books match your search.' : 'No lorebooks match your search.';
    }

    function resetList() {
        bookRows = [];
        root.querySelector('#wbu-books').replaceChildren();
        root.querySelector('#wbu-book-count').textContent = '';
        root.querySelector('#wbu-no-books').textContent = '';
    }

    async function refreshBooks() {
        const token = ++bookRequest;
        const list = root.querySelector('#wbu-books');
        const status = root.querySelector('#wbu-book-status');
        const chat = sourceKey(getContext());
        resetList();
        status.textContent = 'Loading books…';
        let available = new Set();
        let error = '';
        try {
            available = new Set((await listBooks()).filter(name => typeof name === 'string' && name));
        } catch {
            error = 'Could not list World Info books. Refresh the list to retry.';
        }
        if (token !== bookRequest || sourceKey(getContext()) !== chat) return;
        function showStatus() {
            const books = getSources().books;
            status.textContent = error || (books.some(name => !available.has(name))
                ? 'An unavailable book is selected. Uncheck it or refresh the list.'
                : !available.size ? 'No World Info books found.' : books.length ? '' : 'Select at least one book.');
        }
        const selected = new Set(getSources().books);
        const fragment = document.createDocumentFragment();
        for (const name of new Set([...selected, ...available])) {
            const row = document.createElement('label');
            row.className = 'checkbox_label';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = selected.has(name);
            input.addEventListener('change', () => {
                if (sourceKey(getContext()) !== chat || token !== bookRequest) return;
                const books = new Set(getSources().books);
                if (input.checked) books.add(name);
                else books.delete(name);
                saveSources({ books: [...books] });
                showStatus();
                filterBooks();
            });
            const title = document.createElement('span');
            title.textContent = name + (available.has(name) ? '' : ' (unavailable)');
            row.append(input, title);
            bookRows.push({ row, input, title: searchText(name) });
            fragment.append(row);
        }
        list.append(fragment);
        showStatus();
        filterBooks();
    }

    function sync() {
        if (!root) return;
        const sources = getSources();
        for (const input of root.querySelectorAll('[data-source]')) input.value = sources[input.dataset.source];
        const help = sourceHelp(sources);
        root.querySelector('#wbu-context-caption').textContent = help.caption;
        root.querySelector('#wbu-update-lore').textContent = help.updates;
        root.querySelector('#wbu-draft-lore').textContent = help.drafts;
        root.querySelector('#wbu-book-use').textContent = help.readers;
        root.querySelector('#wbu-choose-books').hidden = !help.readers;
    }

    function loadIfOpen() {
        if (!root.querySelector('#wbu-choose-books').hidden && root.querySelector('#wbu-context').open) refreshBooks();
    }

    function bind(container) {
        root = container;
        search = root.querySelector('#wbu-book-query');
        selectedOnly = root.querySelector('#wbu-selected-only');
        clearSearch = root.querySelector('[data-action="clear-search"]');
        function applyFilters() {
            root.querySelector('#wbu-books').scrollTop = 0;
            filterBooks();
        }
        search.addEventListener('input', applyFilters);
        selectedOnly.addEventListener('change', applyFilters);
        clearSearch.addEventListener('click', () => {
            search.value = '';
            applyFilters();
            search.focus();
        });
        search.addEventListener('keydown', event => {
            if (event.key === 'Escape' && search.value) {
                event.preventDefault();
                event.stopPropagation();
                clearSearch.click();
            }
        });
        fillProfiles();
        root.querySelector('#wbu-connections').addEventListener('toggle', fillProfiles);
        root.querySelector('.inline-drawer-toggle').addEventListener('click', fillProfiles);
        for (const select of root.querySelectorAll('[data-profile]')) {
            select.addEventListener('change', () => {
                const next = { ...values() };
                if (select.value === INHERIT) delete next[select.dataset.profile];
                else next[select.dataset.profile] = select.value;
                settings[KEY] = next;
                save();
                reset();
            });
        }
        for (const select of root.querySelectorAll('[data-source]')) {
            const key = select.dataset.source;
            const history = key.endsWith('History');
            if (history) {
                if (key === 'draftHistory') select.add(new Option('No chat messages', '0'));
                for (const n of [1, 3, 6, 12, 24, 50, 100]) {
                    const title = n === 1 ? (key === 'updateHistory' ? 'Latest reply only' : 'Latest message') : 'Last ' + n + ' messages';
                    select.add(new Option(title, String(n)));
                }
            } else {
                select.add(new Option('No entries', 'off'));
                select.add(new Option('Keyword matches', 'matched'));
                select.add(new Option('Any enabled entry', 'enabled'));
            }
            select.addEventListener('change', () => {
                saveSources({ [key]: history ? Number(select.value) : select.value });
                if (!history) loadIfOpen();
            });
        }
        root.querySelector('#wbu-context').addEventListener('toggle', loadIfOpen);
        root.querySelector('[data-action="reload"]').addEventListener('click', refreshBooks);
        sync();
    }

    function chatChanged() {
        bookRequest++;
        search.value = '';
        selectedOnly.checked = false;
        clearSearch.hidden = true;
        resetList();
        root.querySelector('#wbu-book-status').textContent = '';
        sync();
        loadIfOpen();
    }
    return { bind, sync, chatChanged, getProfile, getSources };
}
