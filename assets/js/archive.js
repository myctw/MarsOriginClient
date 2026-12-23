// 檔案館 (archive.html):五個分頁用網址 # 切換;王國分頁用按鈕切換七座王國 (#kingdom-<王國>)
// 資料區:子分頁「地圖」(#map-<world|王國>)、「新手英雄」(#hero-<tank|int|str|dex>,內容讀 assets/data/heroes.json)、
//   各年度的節慶 (子分頁 y<年>,下一層 #fest-<年>-<節慶>;按鈕 data-fest<年>-tab)
// 冒險者公會與大事紀的資料來自遊戲伺服器 GET /api/archive (src/service/system/archiveApi.js);
// 連不上時改用 assets/data/archive.json (npm run build:web 產生:只有定義,等級為 0)
// 玩家名稱等伺服器資料一律用 textContent 寫入
(() => {
    'use strict';
    const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', ''];
    const isLocal = LOCAL_HOSTS.includes(location.hostname);
    // 本機才允許 ?api=/路徑 (同一個網站的路徑) 指定資料來源 (畫面測試用)
    const apiOverride = isLocal ? new URLSearchParams(location.search).get('api') : null;
    const API_URL = apiOverride && /^\/[^/]/.test(apiOverride)
        ? apiOverride
        : isLocal ? 'http://localhost:9999/api/archive' : 'https://wssmo.myctw.cc/api/archive';
    const FALLBACK_URL = './assets/data/archive.json';
    const TIMEOUT_MS = 8000;
    const HEROES_URL = './assets/data/heroes.json';
    const VIEWS = ['classes', 'kingdoms', 'guild', 'history', 'data'];
    const DEFAULT_KINGDOM = 'haliya';

    const $ = id => document.getElementById(id);
    const fmt = n => Number(n || 0).toLocaleString('zh-TW');
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    };

    // ---------- 分頁 ----------
    const views = [...document.querySelectorAll('[data-view]')];
    const viewLinks = [...document.querySelectorAll('[data-view-link]')];

    // 一組按鈕切換內容:按鈕 data-<name>-tab="<key>",內容 data-<name>="<key>";點選 / 方向鍵切換時把網址 # 換成 hashOf(key)
    function makeTabs(name, defaultKey, hashOf) {
        const tabs = [...document.querySelectorAll(`[data-${name}-tab]`)];
        const panels = [...document.querySelectorAll(`[data-${name}]`)];
        const keyOf = tab => tab.dataset[`${name}Tab`];
        const group = { current: defaultKey, onSelect: null };
        group.select = (key, focus = false) => {
            if (!panels.some(p => p.dataset[name] === key)) key = defaultKey;
            group.current = key;
            for (const tab of tabs) {
                const on = keyOf(tab) === key;
                tab.setAttribute('aria-selected', on ? 'true' : 'false');
                tab.tabIndex = on ? 0 : -1;
                if (on && focus) tab.focus();
            }
            for (const panel of panels) panel.hidden = panel.dataset[name] !== key;
            group.onSelect?.(key);
        };
        const choose = (key, focus) => {
            history.replaceState(null, '', `#${hashOf(key)}`);
            group.select(key, focus);
        };
        tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => choose(keyOf(tab)));
            tab.addEventListener('keydown', event => {
                const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
                if (!step) return;
                event.preventDefault();
                choose(keyOf(tabs[(index + step + tabs.length) % tabs.length]), true);
            });
        });
        return group;
    }

    const kingdomTabs = makeTabs('kingdom', DEFAULT_KINGDOM, key => `kingdom-${key}`);
    const mapTabs = makeTabs('map', 'world', key => `map-${key}`);
    const heroTabs = makeTabs('hero', 'tank', key => `hero-${key}`);
    // 各年度的節慶:子分頁 y<年>,裡面的節慶按鈕 data-fest<年>-tab (預設第一個)
    const festYears = [...document.querySelectorAll('[data-sub-tab^="y"]')].map(tab => tab.dataset.subTab.slice(1));
    // 資料區的子分頁 → 裡面那一組按鈕與網址 (#map-<key> / #hero-<key> / #fest-<年>-<key>);網址記住子分頁裡目前選的項目
    const SUB_GROUPS = { maps: { tabs: mapTabs, hash: key => `map-${key}` }, heroes: { tabs: heroTabs, hash: key => `hero-${key}` } };
    for (const year of festYears) {
        const first = document.querySelector(`[data-fest${year}-tab]`)?.getAttribute(`data-fest${year}-tab`);
        const hash = key => `fest-${year}-${key}`;
        SUB_GROUPS[`y${year}`] = { tabs: makeTabs(`fest${year}`, first, hash), hash };
    }
    const subGroup = key => SUB_GROUPS[key] || SUB_GROUPS.maps;
    const subTabs = makeTabs('sub', 'maps', key => subGroup(key).hash(subGroup(key).tabs.current));
    subTabs.onSelect = key => subGroup(key).tabs.select(subGroup(key).tabs.current);

    function parseHash() {
        const hash = decodeURIComponent(location.hash.slice(1));
        if (hash.startsWith('kingdom-')) return { view: 'kingdoms', kingdom: hash.slice(8) };
        if (hash.startsWith('map-')) return { view: 'data', sub: 'maps', item: hash.slice(4) };
        if (hash.startsWith('hero-')) return { view: 'data', sub: 'heroes', item: hash.slice(5) };
        const fest = hash.match(/^fest-(\d{4})-(\w+)$/);
        if (fest) return { view: 'data', sub: `y${fest[1]}`, item: fest[2] };
        if (SUB_GROUPS[hash]) return { view: 'data', sub: hash };
        return { view: VIEWS.includes(hash) ? hash : 'classes' };
    }

    let currentView = null;
    function route() {
        const { view, kingdom, sub, item } = parseHash();
        for (const section of views) section.hidden = section.dataset.view !== view;
        for (const link of viewLinks) {
            if (link.dataset.viewLink === view) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
        if (view === 'kingdoms') kingdomTabs.select(kingdom || kingdomTabs.current);
        if (view === 'data') {
            if (item && SUB_GROUPS[sub]) SUB_GROUPS[sub].tabs.current = item;
            subTabs.select(sub || subTabs.current);
        }
        if (view !== currentView) window.scrollTo({ top: 0, behavior: 'instant' });
        currentView = view;
    }

    window.addEventListener('hashchange', route);
    route();
    // 網址帶 # 開啟時,瀏覽器載入完成後還會自己捲到該元素 (地圖圖片載入後版面會變):分頁一律從頂端開始
    window.addEventListener('load', () => window.scrollTo({ top: 0, behavior: 'instant' }), { once: true });

    // ---------- 資料 ----------
    async function fetchJson(url, timeout) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const res = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.json();
        } finally {
            clearTimeout(timer);
        }
    }

    let guildKey = null; // 有兩個以上的公會時目前選的那一個

    function renderGuildTabs(data) {
        const guilds = data.guilds || [];
        const tabs = $('guildTabs');
        tabs.hidden = guilds.length < 2;
        tabs.replaceChildren(...guilds.map(g => {
            const button = el('button', 'guild-tab', g.name);
            button.type = 'button';
            button.setAttribute('aria-pressed', String(g.key === guildKey));
            button.addEventListener('click', () => {
                guildKey = g.key;
                renderGuild(data);
                [...tabs.children].find(tab => tab.textContent === g.name)?.focus();
            });
            return button;
        }));
    }

    function renderGuild(data) {
        const guild = data.guilds?.find(g => g.key === guildKey) || data.guilds?.[0];
        if (!guild) return;
        guildKey = guild.key;
        renderGuildTabs(data);
        const levels = guild.levels || [];
        const maxed = guild.level >= guild.maxLevel;
        const current = levels.find(l => l.level === guild.level);
        const next = levels.find(l => l.level === guild.level + 1);

        $('guildSummary').hidden = false;
        $('guildLevel').textContent = guild.level;
        $('guildLevelName').textContent = `${guild.name} Lv${guild.level}${current ? `「${current.name}」` : ''}`;
        $('guildNext').textContent = maxed ? (guild.maxedText ? '' : '(已滿級)') : next ? `→ 下一級「${next.name}」` : '';
        const pct = maxed ? 100 : guild.need ? Math.min(100, Math.floor(guild.progress / guild.need * 100)) : 0;
        $('guildBarFill').style.width = `${pct}%`;
        const bar = $('guildBar');
        bar.setAttribute('aria-valuemax', String(maxed ? 1 : guild.need || 1));
        bar.setAttribute('aria-valuenow', String(maxed ? 1 : guild.progress || 0));
        $('guildProgressText').textContent = maxed
            ? (guild.maxedText || '公會已經達到最高等級。')
            : `升級進度 ${fmt(guild.progress)} / ${fmt(guild.need)} pt${data.live ? `・共 ${fmt(guild.contributors)} 位冒險者貢獻` : ''}`;

        const list = $('guildLevels');
        list.replaceChildren(...levels.map(info => {
            const li = el('li');
            if (!info.unlocked) li.classList.add('is-locked');
            if (info.level === guild.level) li.classList.add('is-current');
            if (info.level === guild.level + 1) li.classList.add('is-next');
            li.append(el('span', 'gl-level', `Lv${info.level}`), el('span', 'gl-name', info.name));
            const status = info.unlocked
                ? (info.reachedAt ? `${String(info.reachedAt).slice(0, 10)} 開放` : '已開放')
                : info.need === null ? '尚未開放' : `需要 ${fmt(info.need)} pt`;
            li.append(el('span', 'gl-status', `${info.unlocked ? '✔ ' : ''}${status}`), el('span', 'gl-perk', info.perk));
            return li;
        }));

        const rep = data.reputations?.find(r => r.key === guild.key) || data.reputations?.[0];
        $('repTiers').replaceChildren(...(rep?.tiers || []).map(t => {
            const tr = el('tr');
            tr.append(el('th', null, t.name), el('td', null, fmt(t.min)), el('td', null, t.perk));
            tr.firstChild.scope = 'row';
            return tr;
        }));

        const rank = $('guildRank');
        const ranking = guild.ranking || [];
        rank.replaceChildren(...ranking.map(r => {
            const li = el('li');
            li.append(el('span', 'gr-rank', `${r.rank}.`), el('span', 'gr-name', r.name), el('span', 'gr-points', `${fmt(r.points)} pt`));
            return li;
        }));
        $('rankNote').textContent = !data.live
            ? '連上遊戲伺服器後才能顯示貢獻排行。'
            : !ranking.length
                ? '還沒有人完成公會任務，成為第一位貢獻者吧！'
                : guild.contributors > ranking.length
                    ? `完成公會任務得到的貢獻 pt 會列入排行。這裡列出前 ${ranking.length} 名 (共 ${fmt(guild.contributors)} 人)，完整排行請在遊戲裡輸入 guild rank。`
                    : '完成公會任務得到的貢獻 pt 會列入排行。';
    }

    // 冒險者商會的擴充:寄物櫃格數、背包擴充 (付費擴充沒開放時標示「尚未開放」)
    function renderServices(data) {
        const s = data.services;
        if (!s) return;
        const closed = s.enabled === false;
        const paidNote = closed ? '尚未開放' : '';
        const row = (cells, className) => {
            const tr = el('tr', className);
            cells.forEach((text, i) => tr.append(el(i ? 'td' : 'th', null, text)));
            tr.firstChild.scope = 'row';
            return tr;
        };
        const gold = n => `${fmt(n)} 金幣`;
        $('serviceLocker').replaceChildren(
            row(['基本', `${s.locker.base} 格`, '免費']),
            ...s.locker.guild.map(g => row([`公會 Lv${g.level}`, `+${g.bonus} 格`, '冒險者公會等級'], 'is-free')),
            row([`聲望「${s.locker.reputation.tier}」`, `+${s.locker.reputation.bonus} 格`, `帳號聲望 ${fmt(s.locker.reputation.min)}`], 'is-free'),
            ...s.locker.subscription.levels.map(l => row([`訂閱 Lv${l.level}`, `+${l.slots} 格`, paidNote || `${gold(l.fee)} / ${s.locker.subscription.periodDays} 天`], closed ? 'is-closed' : 'is-paid'))
        );
        $('serviceBag').replaceChildren(...s.bag.map(b => row([`第 ${b.tier} 階`, `+${b.slots} 格`, gold(b.fee)])));
        const status = $('servicesStatus');
        status.hidden = !closed;
        status.textContent = closed ? '寄物櫃擴充訂閱尚未開放，開放時會在遊戲公告。' : '';
    }

    function renderHistory(data) {
        const events = (data.history || []).map((event, index) => ({ ...event, index }))
            .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.index - a.index);
        $('historyList').replaceChildren(...events.map(event => {
            const li = el('li', event.type === 'guild' ? 'is-guild' : null);
            li.append(el('time', 'tl-date', event.date));
            li.lastChild.dateTime = String(event.date).replace(/\//g, '-');
            const text = el('p');
            if (event.type === 'guild') text.append(el('span', 'tl-badge', '公會'));
            text.append(document.createTextNode(event.text));
            if (/^https:\/\//.test(event.url || '')) {
                const link = el('a', 'tl-link', /youtube\.com|youtu\.be/.test(event.url) ? '觀看影片' : '連結');
                link.href = event.url;
                link.rel = 'noopener noreferrer';
                link.target = '_blank';
                text.append(link);
            }
            li.append(text);
            return li;
        }));
    }

    function setStatus(text, isError = false) {
        for (const id of ['guildStatus', 'historyStatus']) {
            const node = $(id);
            node.textContent = text;
            node.classList.toggle('is-error', isError);
        }
    }

    async function load() {
        try {
            const data = await fetchJson(API_URL, TIMEOUT_MS);
            renderGuild(data);
            renderServices(data);
            renderHistory(data);
            const at = data.updatedAt ? new Date(data.updatedAt) : null;
            setStatus(at && !Number.isNaN(at.getTime())
                ? `最新資料 (${at.toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })})`
                : '');
        } catch {
            try {
                const data = await fetchJson(FALLBACK_URL, TIMEOUT_MS);
                renderGuild(data);
                renderServices(data);
                renderHistory(data);
                setStatus('暫時連不上遊戲伺服器：下面是公會等級與聲望的說明，目前等級、排行與最新大事請稍後再來看。', true);
            } catch {
                setStatus('暫時無法讀取資料，請稍後再試。', true);
            }
        }
    }

    // 資料區 → 新手英雄:四類的說明 (intro) 與裝備表 (部位、名稱、出處);id 為 null 的部位顯示「空」
    const SOURCE_CLASS = { 商店: 'is-shop', 掉落: 'is-drop', 菁英掉落: 'is-elite', 首領掉落: 'is-boss', 世界事件王: 'is-event' };
    function renderHeroes(data) {
        const roles = new Map((data.roles || []).map(r => [r.key, r]));
        for (const panel of document.querySelectorAll('[data-hero]')) {
            const role = roles.get(panel.dataset.hero);
            const intro = panel.querySelector('.hero-intro');
            const paragraphs = (role?.intro || []).filter(t => typeof t === 'string' && t.trim());
            intro.replaceChildren(...(paragraphs.length
                ? paragraphs.map(t => el('p', null, t))
                : [el('p', 'hero-pending', '說明整理中，敬請期待。')]));
            panel.querySelector('.hero-gear tbody').replaceChildren(...(role?.gear || []).map(g => {
                const tr = el('tr', g.id ? null : 'is-empty');
                tr.append(el('th', null, g.slot));
                tr.firstChild.scope = 'row';
                const name = el('td', null, g.id ? g.name : '空');
                if (g.id && g.note) name.append(el('span', 'hg-note', g.note));
                const source = el('td');
                if (!g.id) source.textContent = '—';
                for (const s of g.sources || []) {
                    const line = el('span', 'hg-src', `${s.area}・${s.npc}`);
                    line.append(el('span', `hg-type ${SOURCE_CLASS[s.type] || ''}`, s.type));
                    source.append(line);
                }
                tr.append(name, source);
                return tr;
            }));
        }
        $('heroesStatus').textContent = data.updated ? `資料更新：${data.updated}` : '';
    }

    async function loadHeroes() {
        try {
            renderHeroes(await fetchJson(HEROES_URL, TIMEOUT_MS));
        } catch {
            $('heroesStatus').textContent = '暫時無法讀取資料，請稍後再試。';
            $('heroesStatus').classList.add('is-error');
        }
    }

    load();
    loadHeroes();
})();
