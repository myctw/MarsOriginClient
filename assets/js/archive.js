// 檔案館 (archive.html):四個分頁用網址 # 切換;王國分頁用按鈕切換七座王國 (#kingdom-<王國>)
// 冒險者公會與大事紀的資料來自遊戲伺服器 GET /api/archive (src/service/archiveApi.js);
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
    const VIEWS = ['classes', 'kingdoms', 'guild', 'history'];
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
    const kingdomTabs = [...document.querySelectorAll('[data-kingdom-tab]')];
    const kingdoms = [...document.querySelectorAll('[data-kingdom]')];

    function selectKingdom(key, focus = false) {
        if (!kingdoms.some(k => k.dataset.kingdom === key)) key = DEFAULT_KINGDOM;
        for (const tab of kingdomTabs) {
            const on = tab.dataset.kingdomTab === key;
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
            if (on && focus) tab.focus();
        }
        for (const panel of kingdoms) panel.hidden = panel.dataset.kingdom !== key;
    }

    function parseHash() {
        const hash = decodeURIComponent(location.hash.slice(1));
        if (hash.startsWith('kingdom-')) return { view: 'kingdoms', kingdom: hash.slice(8) };
        return { view: VIEWS.includes(hash) ? hash : 'classes', kingdom: null };
    }

    let currentView = null;
    function route() {
        const { view, kingdom } = parseHash();
        for (const section of views) section.hidden = section.dataset.view !== view;
        for (const link of viewLinks) {
            if (link.dataset.viewLink === view) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
        if (view === 'kingdoms') selectKingdom(kingdom || kingdomTabs.find(t => t.getAttribute('aria-selected') === 'true')?.dataset.kingdomTab || DEFAULT_KINGDOM);
        if (view !== currentView) window.scrollTo({ top: 0, behavior: 'instant' });
        currentView = view;
    }

    kingdomTabs.forEach((tab, index) => {
        tab.addEventListener('click', () => {
            history.replaceState(null, '', `#kingdom-${tab.dataset.kingdomTab}`);
            selectKingdom(tab.dataset.kingdomTab);
        });
        tab.addEventListener('keydown', event => {
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            const next = kingdomTabs[(index + step + kingdomTabs.length) % kingdomTabs.length];
            history.replaceState(null, '', `#kingdom-${next.dataset.kingdomTab}`);
            selectKingdom(next.dataset.kingdomTab, true);
        });
    });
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

    function renderGuild(data) {
        const guild = data.guilds?.[0];
        if (!guild) return;
        const levels = guild.levels || [];
        const maxed = guild.level >= guild.maxLevel;
        const current = levels.find(l => l.level === guild.level);
        const next = levels.find(l => l.level === guild.level + 1);

        $('guildSummary').hidden = false;
        $('guildLevel').textContent = guild.level;
        $('guildLevelName').textContent = `${guild.name} Lv${guild.level}${current ? `「${current.name}」` : ''}`;
        $('guildNext').textContent = maxed ? '(已滿級)' : next ? `→ 下一級「${next.name}」` : '';
        const pct = maxed ? 100 : guild.need ? Math.min(100, Math.floor(guild.progress / guild.need * 100)) : 0;
        $('guildBarFill').style.width = `${pct}%`;
        const bar = $('guildBar');
        bar.setAttribute('aria-valuemax', String(maxed ? 1 : guild.need || 1));
        bar.setAttribute('aria-valuenow', String(maxed ? 1 : guild.progress || 0));
        $('guildProgressText').textContent = maxed
            ? '公會已經達到最高等級。'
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
                : `需要 ${fmt(info.need)} pt`;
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

    // 冒險者商會的擴充:帳號角色上限、寄物櫃格數、背包擴充 (付費擴充沒開放時標示「尚未開放」)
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
        $('serviceRoster').replaceChildren(
            row(['基本', `${s.roster.base} 個角色`, '免費']),
            ...s.roster.guild.map(g => row([`公會 Lv${g.level}`, `+${g.bonus} 個`, '全服公會等級'], 'is-free')),
            ...s.roster.expansion.map(e => row([`擴充第 ${e.step} 次`, '+1 個', paidNote || gold(e.fee)], closed ? 'is-closed' : 'is-paid'))
        );
        $('serviceLocker').replaceChildren(
            row(['基本', `${s.locker.base} 格`, '免費']),
            ...s.locker.guild.map(g => row([`公會 Lv${g.level}`, `+${g.bonus} 格`, '全服公會等級'], 'is-free')),
            row([`聲望「${s.locker.reputation.tier}」`, `+${s.locker.reputation.bonus} 格`, `帳號聲望 ${fmt(s.locker.reputation.min)}`], 'is-free'),
            ...s.locker.subscription.levels.map(l => row([`訂閱 Lv${l.level}`, `+${l.slots} 格`, paidNote || `${gold(l.fee)} / ${s.locker.subscription.periodDays} 天`], closed ? 'is-closed' : 'is-paid'))
        );
        $('serviceBag').replaceChildren(...s.bag.map(b => row([`第 ${b.tier} 階`, `+${b.slots} 格`, gold(b.fee)])));
        const status = $('servicesStatus');
        status.hidden = !closed;
        status.textContent = closed ? '帳號角色擴充與寄物櫃擴充訂閱尚未開放，開放時會在遊戲公告。' : '';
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

    load();
})();
