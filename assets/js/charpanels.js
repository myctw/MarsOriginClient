// 角色面板:技能學習 (train)、技能 (spell)、稱號 (title)、線上名單 (who)、角色狀態 (score,手機版)、貨幣兌換 (currency)、聲望 (reputation)、活動 (activity)。由 index.html 在 gamepanels.js 之後載入
// 使用 gamepanels.js 的 GP_PANELS、gpEl、gpSend、gpOpenPanel、gpClosePanel、gpSetTab、gpCommandButton、gpFormat
// 與 game.js 的 $、inputBox、appendOutput。和其他遊戲面板共用「同時只開一個」的規則 (加進 GP_PANELS)
// 按鈕送出的都是原本的文字指令 (會回顯);伺服器資料見 src/service/ui/trainUi.js、spellUi.js、titleUi.js、whoUi.js、currencyUi.js、reputationUi.js、activityUi.js
// 伺服器的文字一律以 textContent 顯示

Object.assign(GP_PANELS, { train: $('trainPanel'), spell: $('spellPanel'), title: $('titlePanel'), who: $('whoPanel'), score: $('statusPanel'), currency: $('currencyPanel'), reputation: $('reputationPanel'), riddle: $('riddlePanel'), activity: $('activityPanel') });

function cpRequest(key, action) {
    if (gpSend(key, { action })) return true;
    appendOutput('<span class="c-red">尚未連線，請稍候重新連線或重新整理頁面。</span>\n');
    return false;
}

// 一張卡片:標題列 (名稱 + 徽章 + 靠右的 headRight) + 說明 + 按鈕
function cpCard({ title, badges = [], meta = '', lines = [], actions = [], headRight = [], className = '' }) {
    const card = gpEl('li', `gp-item gp-card ${className}`.trim());
    const head = gpEl('div', 'gp-quest-head');
    head.append(title instanceof Node ? title : gpEl('h3', 'gp-quest-title', title));
    for (const badge of badges.filter(Boolean)) head.append(gpEl('span', `gp-badge ${badge[1] || ''}`.trim(), badge[0]));
    if (meta) head.append(gpEl('span', 'gp-item-meta', meta));
    const right = headRight.filter(Boolean);
    if (right.length) {
        const box = gpEl('span', 'gp-head-right');
        box.append(...right);
        head.append(box);
    }
    card.append(head);
    for (const line of lines.filter(Boolean)) card.append(gpEl('p', line[1] || 'gp-quest-content', line[0]));
    const buttons = actions.filter(Boolean);
    if (buttons.length) {
        const row = gpEl('div', 'gp-actions');
        row.append(...buttons);
        card.append(row);
    }
    return card;
}

// 稱號名稱:深色底的標籤,套用稱號顏色 (白色、黃色的稱號在羊皮紙底上看不見)
function cpTitleChip(name, color) {
    const chip = gpEl('span', 'gp-title-chip', `[${name}]`);
    chip.style.color = color || '#fff';
    return chip;
}

// ============================================================
// 技能學習
// ============================================================
function renderTrainPanel(data) {
    $('trainPanelSub').textContent = `${data.trainer} · 持有 ${gpFormat(data.gold)} 金幣${data.discount ? `　${data.discount}` : ''}`;
    const spells = data.spells || [];
    // 還沒學的在前面 (能學的最前),已學會的放後面
    const order = spell => (spell.learned ? 2 : spell.action?.disabled ? 1 : 0);
    const sorted = spells.map((spell, index) => ({ spell, index }))
        .sort((a, b) => order(a.spell) - order(b.spell) || a.index - b.index).map(entry => entry.spell);
    $('trainList').replaceChildren(...sorted.map(spell => cpCard({
        title: `${spell.cnName}(${spell.name})`,
        badges: [[`Lv${spell.level}`], spell.learned ? ['已學會', 'is-done'] : null],
        meta: spell.learned ? `熟練 ${spell.proficiency}` : `學費 ${gpFormat(spell.fee)} 金幣`,
        lines: [[spell.description]],
        actions: [spell.action ? gpCommandButton(spell.action, 'is-primary') : null],
        className: spell.learned ? 'is-learned' : ''
    })));
    $('trainEmpty').hidden = spells.length > 0;
}

function updateTrainPanel(data) {
    if (data.action === 'close') return gpClosePanel('train');
    if (data.action === 'update' && GP_PANELS.train.hidden) return;
    renderTrainPanel(data);
    if (data.action === 'open') gpOpenPanel('train');
}

gpOnClose.train = () => gpSend('train', { action: 'close' });

// ============================================================
// 技能 (spell + spell help)
// ============================================================
// 每個技能兩行:名稱 + 消耗 / 冷卻 / 目標 / 熟練 + 靠右的快捷鍵 1~5 (hotbar.js),下一行說明
// 上方是快捷鍵設定 (hotbar.js renderHotbarEditor);快捷鍵資料更新時 hotbar.js 不帶參數重畫 (沿用上次的技能資料)
let spellPanelData = null;
function renderSpellPanel(data = spellPanelData) {
    spellPanelData = data;
    renderHotbarEditor();
    const spells = data?.spells || [];
    $('spellList').replaceChildren(...spells.map(spell => {
        const facts = [];
        if (spell.cost) facts.push(`消耗${spell.cost.resource} ${spell.cost.value}`);
        if (spell.cooldown) facts.push(`冷卻 ${spell.cooldown} 回合${spell.remaining ? `（剩 ${spell.remaining}）` : ''}`);
        if (spell.target && !spell.passive) facts.push(`目標：${spell.target}`);
        facts.push(`熟練 ${spell.proficiency}`);
        return cpCard({
            title: `${spell.cnName}(${spell.name})`,
            badges: [spell.passive ? ['被動', 'is-passive'] : null],
            meta: facts.join(' · '),
            headRight: [spell.passive ? null : hotbarAssignButtons(spell.id)],
            lines: [[spell.description]]
        });
    }));
    $('spellEmpty').hidden = spells.length > 0;
}

function updateSpellPanel(data) {
    if (data.action === 'update' && GP_PANELS.spell.hidden) return;
    renderSpellPanel(data);
    if (data.action === 'open') gpOpenPanel('spell');
}

function openSpellPanel() {
    cpRequest('spell', 'open');
}

gpOnClose.spell = () => gpSend('spell', { action: 'close' });

// ============================================================
// 稱號
// ============================================================
const titleState = { data: null, tab: 'owned' };

function renderTitlePanel() {
    const d = titleState.data || { owned: [], all: [], off: null };
    gpSetTab(GP_PANELS.title, titleState.tab);
    $('titleCountOwned').textContent = d.owned.length ? `(${d.owned.length})` : '';
    // 佩戴中時放「不使用稱號」:網頁版在標題列 (關閉按鈕左邊),手機版在清單最下面 (兩個分頁都有)
    const offAtBottom = isMobileLayout();
    $('titleOffSlot').replaceChildren(...(d.off && !offAtBottom ? [gpCommandButton(d.off, 'is-danger')] : []));

    // 每個稱號兩行:稱號 + 標記 + 靠右的佩戴按鈕,下一行效果 (所有稱號另有取得方式)
    const list = titleState.tab === 'owned' ? d.owned : d.all;
    $('titleList').replaceChildren(...list.map(title => cpCard({
        title: cpTitleChip(title.name, title.color),
        badges: [title.active ? ['佩戴中', 'is-done'] : null, titleState.tab === 'all' && title.owned ? ['已擁有', 'is-done'] : null, title.discontinued ? ['絕版', 'is-discontinued'] : null],
        headRight: [titleState.tab === 'owned' && title.action ? gpCommandButton(title.action, 'is-primary') : null],
        lines: [[`效果：${title.stats}`], titleState.tab === 'all' ? [`取得方式：${title.description}`, 'gp-quest-hint'] : null],
        className: title.active ? 'is-active' : ''
    })));
    if (d.off && offAtBottom) {
        const row = gpEl('li', 'cp-title-off');
        row.append(gpCommandButton(d.off, 'is-danger'));
        $('titleList').append(row);
    }
    const empty = { owned: '你還沒有任何稱號，看看「所有稱號」的取得方式吧', all: '目前沒有任何稱號' };
    $('titleEmpty').hidden = list.length > 0;
    $('titleEmpty').textContent = titleState.data ? empty[titleState.tab] : '讀取中…';
}

function updateTitlePanel(data) {
    if (data.action === 'open') titleState.tab = data.owned.length ? 'owned' : 'all';
    else if (GP_PANELS.title.hidden) return;
    titleState.data = data;
    renderTitlePanel();
    if (data.action === 'open') gpOpenPanel('title');
}

function openTitlePanel() {
    cpRequest('title', 'open');
}

gpOnClose.title = () => gpSend('title', { action: 'close' });

// ============================================================
// 線上名單
// ============================================================
// tab:'online' 線上名單 (預設)、'room' 房間名單 (同房間的玩家,含自己)
const whoState = { expanded: '', tab: 'online', data: null };

// 密語:把 whisper <名字> 放進輸入框,讓玩家接著打內容 (關閉名單,游標移到最後)
function cpFillInput(text) {
    gpClosePanel('who');
    inputBox.value = text;
    inputBox.focus({ preventScroll: true });
    inputBox.setSelectionRange(text.length, text.length);
}

// 一列:名字與位置,最右邊是「密語」(像行囊的「使用」「穿戴」);同一個房間的玩家點名字展開「查看」「邀請組隊」
function whoRow(player) {
    const item = gpEl('li', `gp-item gp-who-row${player.self ? ' is-self' : ''}`);
    const line = gpEl('div', 'gp-item-head gp-who-line');
    const more = player.actions ? [player.actions.look, player.actions.invite, player.actions.kick].filter(Boolean) : [];
    // 沒有可展開的操作 (自己、不在同一個房間) 時名字不是按鈕
    const head = gpEl(more.length ? 'button' : 'div', 'gp-item-main gp-who-main');
    if (more.length) head.type = 'button';
    const name = gpEl('span', 'gp-item-name');
    if (player.title) name.append(cpTitleChip(player.title.name, player.title.color), ' ');
    name.append(richText(`${player.coloredCnName ?? player.cnName}(${player.name})`));
    if (player.self) name.append(gpEl('span', 'gp-badge is-done', '你'));
    else if (player.teammate) name.append(gpEl('span', 'gp-badge is-done', '隊友'));
    if (player.hero) name.append(gpEl('span', 'gp-badge is-hero', '英雄'));
    const meta = gpEl('span', 'gp-item-meta', `Lv${player.level} ${player.className} · ${player.area} - ${player.room}${player.sameRoom && !player.self ? '（同一個房間）' : ''}`);
    head.append(name, meta);
    line.append(head);
    item.append(line);
    if (player.actions?.whisper) {
        const whisper = gpEl('button', 'gp-btn is-primary', player.actions.whisper.label);
        whisper.type = 'button';
        whisper.addEventListener('click', () => cpFillInput(player.actions.whisper.fill));
        line.append(whisper);
    }
    if (!more.length) return item;
    const actions = gpEl('div', 'gp-actions gp-who-actions');
    // 移出隊伍要再按一次確認 (confirm),用紅色按鈕
    actions.append(...more.map(action => gpCommandButton(action, action.confirm ? 'is-danger' : '')));
    actions.hidden = whoState.expanded !== player.name;
    head.setAttribute('aria-expanded', String(!actions.hidden));
    head.addEventListener('click', () => {
        const open = actions.hidden;
        GP_PANELS.who.querySelectorAll('.gp-who-actions').forEach(el => { el.hidden = true; });
        GP_PANELS.who.querySelectorAll('.gp-who-main').forEach(el => el.setAttribute('aria-expanded', 'false'));
        actions.hidden = !open;
        head.setAttribute('aria-expanded', String(open));
        whoState.expanded = open ? player.name : '';
    });
    item.append(actions);
    return item;
}

function renderWhoPanel() {
    const data = whoState.data || { players: [], total: 0, heroes: 0 };
    const players = data.players || [];
    const roomPlayers = players.filter(player => player.sameRoom);
    gpSetTab(GP_PANELS.who, whoState.tab);
    $('whoCountOnline').textContent = `(${players.length})`;
    $('whoCountRoom').textContent = `(${roomPlayers.length})`;
    const list = whoState.tab === 'room' ? roomPlayers : players;
    $('whoPanelSub').textContent = whoState.tab === 'room'
        ? `這個房間有 ${roomPlayers.length} 位玩家 · 點名字可以查看、邀請組隊`
        : `線上 ${data.total} 位玩家，其中 ${data.heroes} 位是英雄 · 同一個房間的玩家點名字可以查看、邀請組隊`;
    $('whoList').replaceChildren(...list.map(whoRow));
    $('whoEmpty').hidden = list.length > 0;
    $('whoEmpty').textContent = whoState.data ? '目前沒有玩家' : '讀取中…';
}

function updateWhoPanel(data) {
    if (data.action === 'update' && GP_PANELS.who.hidden) return;
    // 打開時回到預設的線上名單;重新整理保留目前的分頁
    if (data.action === 'open') {
        whoState.expanded = '';
        whoState.tab = 'online';
    }
    whoState.data = data;
    renderWhoPanel();
    $('whoRefresh').disabled = false;
    if (data.action === 'open') gpOpenPanel('who');
}

gpOnClose.who = () => gpSend('who', { action: 'close' });

function openWhoPanel() {
    cpRequest('who', 'open');
}

// ============================================================
// 社交 (快捷列「社交」):子頁面「名單」「聲望」「留言」,上方共用 .cp-social-nav (同時只開一個)
// 名單、聲望是 gp 面板;留言是 bulletin.js 的留言板看板 (送 board 指令,伺服器回 { type: 'bulletin' } 才打開)
// ============================================================
const SOCIAL_GP_PANELS = ['who', 'reputation'];
const SOCIAL_SUBPAGE_OPEN = { who: () => openWhoPanel(), reputation: () => openReputationPanel(), board: () => sendMessage('board', { silent: true }) };

function isSocialSubpageOpen(key) {
    return key === 'board' ? !bulletinPanel.hidden : !GP_PANELS[key].hidden;
}

function openSocialSubpage(key = 'who') {
    if (isSocialSubpageOpen(key)) return;
    // 切到名單 / 聲望時關掉看板;切到留言時等看板真的打開才關名單 / 聲望 (戰鬥中 board 會被拒絕,原畫面留著)
    if (key !== 'board' && !bulletinPanel.hidden) closeBulletinPanel();
    SOCIAL_SUBPAGE_OPEN[key]?.();
}

// 留言板看板打開時 (bulletin.js openBulletinPanel 呼叫) 關掉名單、聲望
function closeSocialGpPanels() {
    SOCIAL_GP_PANELS.forEach(name => gpClosePanel(name));
}

// ============================================================
// 角色 (快捷列「狀態」;資料見 src/service/ui/statusUi.js)
// 子頁面「角色」「稱號」「貨幣」是三個面板,上方共用 .cp-char-nav,點了打開對應的面板 (同時只開一個)
// ============================================================
const statusState = { data: null };
const CHAR_SUBPAGE_OPEN = { status: () => openStatusPanel(), title: () => openTitlePanel(), currency: () => openCurrencyPanel() };
const CHAR_SUBPAGE_PANEL = { status: 'score', title: 'title', currency: 'currency' };

// 一組「名稱:數值」的格子 (items: [{ label, value, note? }]);className 'is-wide' 讓每格寬一點 (金幣要放得下百萬位數)
function cpStatGrid(items, className = '') {
    const grid = gpEl('dl', `gp-stat-grid ${className}`.trim());
    for (const item of items) {
        const cell = gpEl('div', 'gp-stat');
        cell.append(gpEl('dt', '', item.label), gpEl('dd', '', item.value));
        if (item.note) cell.querySelector('dd').append(gpEl('span', 'gp-stat-note', item.note));
        grid.append(cell);
    }
    return grid;
}

// 數值 + 進度條 (生命 / 法力 / 體力、經驗)
function cpMeter(label, current, max, kind = '', off = false) {
    const row = gpEl('div', `gp-progress gp-meter ${kind ? `is-${kind}` : ''}${off ? ' is-off' : ''}`.trim());
    const bar = gpEl('span', 'gp-progress-bar');
    const fill = gpEl('i');
    fill.style.width = `${max > 0 ? Math.max(0, Math.min(100, current / max * 100)) : 0}%`;
    bar.append(fill);
    row.append(gpEl('span', 'gp-meter-label', label), bar, gpEl('span', 'gp-meter-value', `${gpFormat(current)} / ${gpFormat(max)}`));
    return row;
}

function cpSection(title, ...children) {
    const card = cpCard({ title, className: 'gp-status-card' });
    card.append(...children.filter(Boolean));
    return card;
}

function formatRemaining(seconds) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${minutes > 0 ? `${minutes}分` : ''}${rest > 0 || minutes === 0 ? `${rest}秒` : ''}`;
}

function renderStatusSections(d) {
    const sections = [];
    sections.push(cpSection(d.resources.map(r => r.label).join(' / '), ...d.resources.map(r => cpMeter(r.inactive ? `${r.label} (未啟用)` : r.label, r.current, r.max, r.key, r.inactive === true))));
    sections.push(cpSection('屬性', cpStatGrid(d.attributes)));
    sections.push(cpSection('戰鬥', cpStatGrid([
        ...d.combat,
        ...d.rates.map(r => ({ label: r.label, value: r.value, note: r.rate !== undefined ? `${r.rate.toFixed(2)}%` : '' }))
    ])));
    const growth = [];
    if (d.exp) growth.push(cpMeter('經驗值', d.exp.current, d.exp.max, 'exp'));
    growth.push(cpStatGrid([
        ...(d.exp ? [{ label: '休息狀態', value: `${d.rest}%` }] : [{ label: '技能熟練點數', value: gpFormat(d.skillPoint) }]),
        { label: '金幣', value: gpFormat(d.gold) },
        { label: '飽食度', value: `${d.hunger}%` },
        { label: '口渴值', value: `${d.thirst}%` },
        { label: '貢獻值', value: gpFormat(d.diamond) }
    ], 'is-wide'));
    sections.push(cpSection('成長與補給', ...growth));
    if (d.bag) {
        const b = d.bag;
        const notes = gpEl('ul', 'gp-status-affects');
        notes.append(
            gpEl('li', '', b.next ? `下一階：+${b.next.slots} 格，${gpFormat(b.next.fee)} 金幣。${b.where}。` : `${b.where}。`),
            ...b.history.map(h => gpEl('li', '', `${h.at}　${h.source} +${h.slots}`))
        );
        sections.push(cpSection('背包', cpStatGrid([
            { label: '使用 / 上限', value: `${b.used} / ${b.max}` },
            { label: '基本', value: b.base },
            { label: '遊戲內容', value: `+${b.gifted}` },
            { label: '商會擴充', value: `+${b.bought}`, note: `${b.tier}/${b.maxTier} 階` }
        ], 'is-wide'), notes));
    }
    if (d.affects.length) {
        const list = gpEl('ul', 'gp-status-affects');
        list.append(...d.affects.map(a => gpEl('li', '', `${a.name}：影響${a.affect} ${a.value}，剩餘${formatRemaining(a.remaining)}`)));
        sections.push(cpSection('生效中的效果', list));
    }
    return sections;
}

function renderStatusPanel() {
    const d = statusState.data;
    setRichText($('statusPanelSub'), d ? `${d.coloredCnName ?? d.cnName}(${d.name}) · Lv${d.level} ${d.className}${d.hero ? ' · 英雄' : ''}` : '');
    $('statusList').replaceChildren(...(d ? renderStatusSections(d) : []));
    $('statusEmpty').hidden = Boolean(d);
}

function updateStatusPanel(data) {
    if (data.action === 'update' && GP_PANELS.score.hidden) return;
    statusState.data = data;
    renderStatusPanel();
    $('statusRefresh').disabled = false;
    if (data.action === 'open') gpOpenPanel('score');
}

gpOnClose.score = () => gpSend('score', { action: 'close' });

function openStatusPanel() {
    cpRequest('score', 'open');
}

// ============================================================
// 貨幣:左側所有貨幣 (點選切換),右側是該貨幣可兌換的商品 (game.js CURRENCY_EXCHANGE)
// 「兌換」送出文字指令 buy exchange <分頁> <編號> (會回顯);伺服器兌換後推送 update
// ============================================================
// expanded:展開說明的商品;walletExpanded:展開取得方式的貨幣 key (預設收合,重新整理保留)
const currencyState = { data: null, tab: CURRENCY_EXCHANGE[0]?.tab || '', pending: false, pendingTimer: null, expanded: new Set(), walletExpanded: new Set() };

function setCurrencyPending(pending) {
    currencyState.pending = pending;
    clearTimeout(currencyState.pendingTimer);
    // 伺服器沒有推送 update (例如戰鬥中指令被擋下) 時,1.5 秒後恢復按鈕
    if (pending) currencyState.pendingTimer = setTimeout(() => setCurrencyPending(false), 1500);
    GP_PANELS.currency.querySelectorAll('.cx-buy').forEach(button => { button.disabled = pending || button.dataset.blocked === '1'; });
}

function currencyBuyButton(item) {
    const button = gpEl('button', 'gp-btn is-primary cx-buy');
    button.type = 'button';
    // 「賭場代幣不足」:手機上只顯示「不足」(貨幣名稱放在 .cx-buy-prefix,CSS 隱藏),完整原因在 title
    const reason = item.disabled || '';
    if (reason.endsWith('不足') && reason.length > 2) button.append(gpEl('span', 'cx-buy-prefix', reason.slice(0, -2)), '不足');
    else button.textContent = reason || '兌換';
    button.dataset.blocked = item.disabled ? '1' : '';
    button.disabled = Boolean(item.disabled) || currencyState.pending;
    if (item.disabled) button.title = item.disabled;
    button.addEventListener('click', () => {
        if (currencyState.pending) return;
        sendMessage(item.cmd);
        setCurrencyPending(true);
    });
    return button;
}

function renderCurrencyPanel() {
    const d = currencyState.data;
    const tabs = d?.tabs || [];
    if (!tabs.some(tab => tab.tab === currencyState.tab)) currencyState.tab = tabs[0]?.tab || '';
    const current = tabs.find(tab => tab.tab === currencyState.tab);

    // 左側的貨幣就是分頁:點貨幣切換右側可兌換的商品 (沒有兌換商品的貨幣不能點)
    $('currencyWallet').replaceChildren(...(d?.currencies || []).map(c => {
        const tab = tabs.find(t => t.currencyKey === c.key);
        const selected = Boolean(tab) && tab === current;
        const card = cpCard({
            title: c.name,
            headRight: [gpEl('span', 'gp-price', gpFormat(c.amount))],
            lines: [c.hint ? [c.hint, 'gp-quest-hint'] : null],
            className: `gp-currency${tab ? ' cx-pick' : ''}${selected ? ' is-active' : ''}`
        });
        appendCurrencyDetails(card, c);
        if (!tab) return card;
        card.setAttribute('role', 'tab');
        card.setAttribute('aria-selected', String(selected));
        card.setAttribute('aria-controls', 'currencyGoods');
        card.tabIndex = 0;
        const pick = () => {
            currencyState.tab = tab.tab;
            renderCurrencyPanel();
            $('currencyWallet').querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
        };
        card.addEventListener('click', pick);
        card.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            pick();
        });
        return card;
    }));

    const items = current?.items || [];
    $('currencyGoods').replaceChildren(...items.map(item => gpItemRow(item, {
        key: item.key,
        expanded: currencyState.expanded,
        right: [gpEl('span', 'gp-price', gpFormat(item.price)), currencyBuyButton(item)]
    })));
    $('currencyEmpty').hidden = items.length > 0;
    $('currencyEmpty').textContent = d ? '這種貨幣目前沒有可兌換的商品' : '讀取中…';
}

// 貨幣的取得方式 (details):網頁版用「取得方式」按鈕展開 / 收合條列 (不會切換右側的商品);
// 手機版沒有按鈕,點貨幣卡片就展開 / 收合 (有兌換商品的貨幣同時切換商品)
function appendCurrencyDetails(card, c) {
    const details = c.details || [];
    if (!details.length) return;
    const open = currencyState.walletExpanded.has(c.key);
    const toggleDetails = () => {
        if (currencyState.walletExpanded.has(c.key)) currencyState.walletExpanded.delete(c.key);
        else currencyState.walletExpanded.add(c.key);
        renderCurrencyPanel();
    };
    if (isMobileLayout()) {
        card.classList.add('is-expandable');
        card.setAttribute('aria-expanded', String(open));
        card.addEventListener('click', toggleDetails);
    } else {
        const toggle = gpEl('button', 'gp-currency-toggle', open ? '收合' : '取得方式');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(open));
        toggle.addEventListener('click', event => {
            event.stopPropagation();
            toggleDetails();
        });
        toggle.addEventListener('keydown', event => event.stopPropagation());
        card.querySelector('.gp-quest-head').append(toggle);
    }
    const list = gpEl('ul', 'gp-currency-details');
    list.append(...details.map(text => gpEl('li', '', text)));
    list.hidden = !open;
    card.append(list);
}

function updateCurrencyPanel(data) {
    if (data.action === 'update' && GP_PANELS.currency.hidden) return;
    if (data.action === 'open') currencyState.expanded.clear();
    currencyState.data = data;
    setCurrencyPending(false);
    renderCurrencyPanel();
    if (data.action === 'open') gpOpenPanel('currency');
}

gpOnClose.currency = () => gpSend('currency', { action: 'close' });

function openCurrencyPanel() {
    cpRequest('currency', 'open');
}

// ============================================================
// 聲望 (快捷列「社交」的子頁面「聲望」;資料見 src/service/ui/reputationUi.js)
// ============================================================
// tab:'personal' 個人 (預設)、'global' 公會等級、'history' 大事紀
// subKeys:個人、公會等級分頁各自選的子分頁 (預設第一種);expanded:公會等級分頁展開全部等級的 key (預設只顯示目前與下一級)
const reputationState = { data: null, tab: 'personal', subKeys: { personal: '', global: '' }, expanded: new Set() };

function cpProgress(value, max, label) {
    const row = gpEl('div', 'gp-progress');
    const bar = gpEl('span', 'gp-progress-bar');
    const fill = gpEl('i');
    fill.style.width = `${max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100}%`;
    bar.append(fill);
    row.append(gpEl('span', '', label), bar);
    return row;
}

// 子分頁:個人分頁是聲望種類,公會等級分頁是公會;只有一種時不顯示
function renderReputationSub(list) {
    const nav = $('reputationSub');
    const { tab, subKeys } = reputationState;
    if (list.length && !list.some(rep => rep.key === subKeys[tab])) subKeys[tab] = list[0].key;
    nav.hidden = list.length < 2;
    if (nav.hidden) return nav.replaceChildren();
    nav.setAttribute('aria-label', tab === 'global' ? '公會' : '聲望種類');
    nav.replaceChildren(...list.map(rep => {
        const button = gpEl('button', 'gp-tab', rep.name);
        button.type = 'button';
        button.setAttribute('role', 'tab');
        button.dataset.sub = rep.key;
        button.setAttribute('aria-selected', String(rep.key === subKeys[tab]));
        button.addEventListener('click', () => {
            subKeys[tab] = rep.key;
            renderReputationPanel();
        });
        return button;
    }));
}

function renderReputationPersonal(list) {
    const cards = [];
    for (const rep of list.filter(r => r.key === reputationState.subKeys.personal)) {
        const head = cpCard({
            title: rep.name,
            badges: [[rep.tier || '尚無階級', rep.tier ? 'is-done' : '']],
            meta: `聲望 ${gpFormat(rep.rep)}`,
            className: 'gp-status-card'
        });
        head.append(rep.next
            ? cpProgress(rep.rep, rep.next.min, `距離「${rep.next.name}」還差 ${gpFormat(rep.next.min - rep.rep)}`)
            : gpEl('p', 'gp-quest-hint', '已達到最高階級'));
        head.append(gpEl('p', 'gp-quest-hint', `${rep.shared ? '帳號內的角色共享聲望' : '加入冒險者商會的帳號後,帳號內的角色共享聲望'};`
            + `${rep.dailySource},今天${rep.dailyClaimedBy ? `已由 ${rep.dailyClaimedBy} 領過` : '還沒領'}`));
        cards.push(head);
        for (const tier of rep.tiers) {
            cards.push(cpCard({
                title: tier.name,
                badges: [tier.reached ? ['已達成', 'is-done'] : null],
                meta: gpFormat(tier.min),
                lines: [[tier.perk]],
                className: tier.reached ? '' : 'is-locked'
            }));
        }
    }
    return cards;
}

function renderReputationGlobal(list) {
    const cards = [];
    for (const g of list.filter(r => r.key === reputationState.subKeys.global)) {
        const head = cpCard({ title: `${g.name} Lv${g.level}`, className: 'gp-status-card' });
        head.append(g.level >= g.maxLevel
            ? gpEl('p', 'gp-quest-hint', g.maxedText || '已達到最高等級')
            : cpProgress(g.progress, g.need, `升到 Lv${g.level + 1}:${gpFormat(g.progress)} / ${gpFormat(g.need)}`));
        head.append(gpEl('p', 'gp-quest-hint', g.myRank
            ? `你的貢獻:${gpFormat(g.myRank.points)} pt (第 ${g.myRank.rank} 名)`
            : '你還沒有貢獻;完成公會任務就會列入排行'));
        cards.push(head);
        const expanded = reputationState.expanded.has(g.key);
        const shown = expanded ? g.levels : g.levels.filter(level => level.level === g.level || level.level === g.level + 1);
        for (const level of shown) {
            const badge = level.unlocked
                ? [level.reachedAt ? `${level.reachedAt.slice(0, 10)} 開放` : '已開放', 'is-done']
                : [level.need === null ? '尚未開放' : `需要 ${gpFormat(level.need)} pt`];
            cards.push(cpCard({
                title: `Lv${level.level} ${level.name}`,
                badges: [badge],
                lines: [[level.perk]],
                className: `${level.unlocked ? '' : 'is-locked'}${level.level === g.level ? ' is-active' : ''}`.trim()
            }));
        }
        const hidden = g.levels.length - shown.length;
        if (expanded || hidden > 0) {
            const toggle = gpEl('button', 'gp-btn rp-toggle', expanded ? '收合其他等級' : `顯示全部等級 (另有 ${hidden} 級)`);
            toggle.type = 'button';
            toggle.setAttribute('aria-expanded', String(expanded));
            toggle.addEventListener('click', () => {
                if (expanded) reputationState.expanded.delete(g.key);
                else reputationState.expanded.add(g.key);
                renderReputationPanel();
            });
            const li = gpEl('li', 'rp-toggle-row');
            li.append(toggle);
            cards.push(li);
        }
        const rank = cpCard({ title: '貢獻排行', meta: g.ranking.length ? `共 ${g.ranking.length} 人` : '', className: 'gp-status-card' });
        if (g.ranking.length) {
            const ol = gpEl('ol', 'rp-rank');
            for (const r of g.ranking) {
                const li = gpEl('li', r.me ? 'is-self' : '');
                li.append(gpEl('span', 'rp-rank-no', `${r.rank}.`), gpEl('span', 'rp-rank-name', r.name), gpEl('span', 'rp-rank-pt', `${gpFormat(r.points)} pt`));
                ol.append(li);
            }
            rank.append(ol);
        } else {
            rank.append(gpEl('p', 'gp-quest-hint', '還沒有人完成公會任務'));
        }
        cards.push(rank);
    }
    return cards;
}

// 大事紀:新的在上面,日期在前;連結只接受 https (伺服器已過濾)
function renderReputationHistory(list) {
    return [...list].reverse().map(event => {
        const title = gpEl('h3', 'gp-quest-title');
        title.append(gpEl('span', 'rp-date', event.date), event.text);
        const card = cpCard({
            title,
            badges: [event.type === 'guild' ? ['公會', 'is-hero'] : null]
        });
        if (event.url) {
            const link = gpEl('a', 'rp-link', event.url);
            link.href = event.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            card.append(link);
        }
        return card;
    });
}

function renderReputationPanel() {
    const d = reputationState.data;
    gpSetTab(GP_PANELS.reputation, reputationState.tab);
    renderReputationSub(d?.[reputationState.tab === 'history' ? '' : reputationState.tab] || []);
    let items = [];
    if (d) {
        if (reputationState.tab === 'global') items = renderReputationGlobal(d.global || []);
        else if (reputationState.tab === 'history') items = renderReputationHistory(d.history || []);
        else items = renderReputationPersonal(d.personal || []);
    }
    $('reputationList').replaceChildren(...items);
    $('reputationEmpty').hidden = items.length > 0;
    $('reputationEmpty').textContent = d ? '沒有資料' : '讀取中…';
}

function updateReputationPanel(data) {
    if (data.action === 'update' && GP_PANELS.reputation.hidden) return;
    reputationState.data = data;
    renderReputationPanel();
    $('reputationRefresh').disabled = false;
    if (data.action === 'open') gpOpenPanel('reputation');
}

gpOnClose.reputation = () => gpSend('reputation', { action: 'close' });

function openReputationPanel() {
    cpRequest('reputation', 'open');
}

// ============================================================
// 活動 (快捷列「活動」,6 級以上;資料見 src/service/ui/activityUi.js、src/service/activityGuide.js)
// 建議冒險區域 (49 級以下才有)、本日活動進度、可接任務、可參加的活動 (不能參加的變灰)
// ============================================================
// hideLowQuests:「隱藏低等任務」(預設勾選,存在瀏覽器);lowQuestsOpen:折疊的低等任務是否展開 (重新整理畫面時保持)
const ACTIVITY_HIDE_LOW_KEY = 'mars.activityHideLowQuests';
const ACTIVITY_LOW_QUEST_GAP = 5; // 任務等級低於角色等級超過 5 級算低等任務 (每週任務各等級都能做,不折疊)
// lockedEventsOpen:等級不足的活動 (折疊) 是否展開
const activityState = { data: null, hideLowQuests: storageGet(ACTIVITY_HIDE_LOW_KEY) !== false, lowQuestsOpen: false, lockedEventsOpen: false };

function renderActivityAreas(areas) {
    const box = gpEl('div', 'ac-areas');
    box.append(...areas.map(area => gpEl('span', `ac-area${area.level === activityState.data.level ? ' is-match' : ''}`, `${area.name} Lv${area.level}`)));
    return cpSection('建議冒險區域', box);
}

// 最上面的每日 / 每週活躍度:進度條上標出寶箱門檻 (已領的打勾,滑過看寶箱內容);
// 下面條列每日 / 每週各階段的寶箱與今天的來源,已領取 / 已完成的槓掉
function activityTrack(label, track) {
    const row = gpEl('div', 'gp-activity-row');
    row.append(gpEl('span', 'gp-activity-label', label));
    const bar = gpEl('span', 'gp-activity-bar');
    const fill = gpEl('i');
    fill.style.width = `${Math.min(100, Math.round(track.points / Math.max(1, track.max) * 100))}%`;
    bar.append(fill);
    for (const chest of track.chests) {
        const mark = gpEl('span', `gp-activity-chest${chest.claimed ? ' is-claimed' : ''}`, chest.claimed ? '✔' : '🎁');
        mark.style.left = `${Math.round(chest.at / Math.max(1, track.max) * 100)}%`;
        mark.title = `階段${chest.stage}${chest.claimed ? ' (已領取)' : ''}：${chest.reward}`;
        mark.setAttribute('aria-label', mark.title);
        bar.append(mark);
    }
    row.append(bar, gpEl('span', 'gp-activity-value', `${track.points} / ${track.max}`));
    return row;
}

function activityChecklist(title, items) {
    const box = gpEl('div', 'gp-activity-group');
    const ul = gpEl('ul', 'gp-activity-list');
    for (const [text, done] of items) {
        const li = gpEl('li', done ? 'is-done' : '', text);
        if (done) li.setAttribute('aria-label', `${text} (已完成)`);
        ul.append(li);
    }
    box.append(gpEl('p', 'gp-activity-title', title), ul);
    return box;
}

function renderActivityMeter(meter) {
    if (!meter.eligible) return cpSection('活躍度', gpEl('p', 'gp-quest-hint', `${meter.minLevel} 級起累計每日 / 每週活躍度，達到門檻自動發放寶箱`));
    const box = gpEl('div', 'gp-activity');
    const lists = gpEl('div', 'gp-activity-lists');
    lists.append(
        activityChecklist('每日：', meter.daily.chests.map(c => [`階段${c.stage}：${c.reward}`, c.claimed])),
        activityChecklist('每週：', meter.weekly.chests.map(c => [`階段${c.stage}：${c.reward}`, c.claimed])),
        activityChecklist('今日：', meter.sources.map(s => [s.name, s.done]))
    );
    box.append(activityTrack('今日', meter.daily), activityTrack('本週', meter.weekly), lists);
    return cpSection('活躍度', box);
}

function renderActivityToday(list) {
    const ul = gpEl('ul', 'ac-rows');
    for (const item of list) {
        const li = gpEl('li', `ac-row${item.done ? ' is-done' : ''}`);
        const head = gpEl('div', 'ac-row-head');
        head.append(gpEl('span', 'ac-row-name', item.name), gpEl('span', `gp-badge${item.done ? ' is-done' : ''}`, item.done ? '完成' : '進行中'));
        li.append(head, gpEl('p', 'ac-row-text', item.text));
        if (item.hint) li.append(gpEl('p', 'gp-quest-hint', item.hint));
        ul.append(li);
    }
    return cpSection('本日活動進度', ul);
}

function activityQuestRows(list) {
    const ul = gpEl('ul', 'ac-rows');
    for (const quest of list) {
        const li = gpEl('li', 'ac-row');
        const head = gpEl('div', 'ac-row-head');
        head.append(gpEl('span', 'gp-badge', `Lv${quest.level}`), gpEl('span', 'ac-row-name', quest.title));
        const period = { daily: '每日', weekly: '每週' }[quest.period];
        if (period) head.append(gpEl('span', `gp-badge is-${quest.period}`, period));
        li.append(head, gpEl('p', 'ac-row-text', `${quest.giver}・${quest.area} ${quest.room}`));
        ul.append(li);
    }
    return ul;
}

const isLowQuest = (quest, level) => quest.period !== 'weekly' && level - quest.level > ACTIVITY_LOW_QUEST_GAP;

// 「隱藏低等任務」勾選時,低於角色等級超過 5 級的任務收進可展開的折疊區
function renderActivityQuests(list) {
    if (!list.length) return cpSection('可接任務', gpEl('p', 'gp-quest-hint', '目前沒有可以接的任務'));
    const toggle = gpEl('label', 'ac-quest-filter');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'form-check-input m-0', checked: activityState.hideLowQuests });
    box.id = 'activityHideLowQuests';
    box.addEventListener('change', () => {
        activityState.hideLowQuests = box.checked;
        storageSet(ACTIVITY_HIDE_LOW_KEY, box.checked);
        renderActivityPanel();
    });
    toggle.append(box, '隱藏低等任務');
    const level = Number(activityState.data?.level) || 0;
    const low = activityState.hideLowQuests ? list.filter(quest => isLowQuest(quest, level)) : [];
    const shown = list.filter(quest => !low.includes(quest));
    const parts = [toggle];
    if (shown.length) parts.push(activityQuestRows(shown));
    else parts.push(gpEl('p', 'gp-quest-hint', '沒有等級相近的任務'));
    if (low.length) {
        const fold = gpEl('details', 'ac-quest-fold');
        fold.open = activityState.lowQuestsOpen;
        fold.addEventListener('toggle', () => { activityState.lowQuestsOpen = fold.open; });
        fold.append(gpEl('summary', '', `低等任務 ${low.length} 個`), activityQuestRows(low));
        parts.push(fold);
    }
    return cpSection('可接任務', ...parts);
}

function activityEventRows(list) {
    const ul = gpEl('ul', 'ac-rows');
    for (const event of list) {
        const li = gpEl('li', `ac-row${event.eligible ? '' : ' is-locked'}`);
        const head = gpEl('div', 'ac-row-head');
        head.append(gpEl('span', 'ac-row-name', event.name));
        if (event.status) head.append(gpEl('span', `gp-badge${event.status === '進行中' ? ' is-done' : ''}`, event.status));
        // 可以直接參加的活動 (秘法巨像挑戰):按鈕送出指令
        if (event.action?.cmd) {
            const join = gpEl('button', 'gp-btn is-primary ac-row-action', event.action.label);
            join.type = 'button';
            join.addEventListener('click', () => sendMessage(event.action.cmd));
            head.append(join);
        }
        // 有自己畫面的活動 (無盡之塔):[詳情]
        if (event.detail?.cmd) {
            const detail = gpEl('button', 'gp-btn', event.detail.label);
            detail.type = 'button';
            detail.addEventListener('click', () => sendMessage(event.detail.cmd));
            head.append(detail);
        }
        li.append(head, gpEl('p', 'ac-row-text', [event.time, event.where].filter(Boolean).join('・')));
        if (event.note) li.append(gpEl('p', 'gp-quest-hint', event.note));
        ul.append(li);
    }
    return ul;
}

// 等級不足的活動 (eligible false) 預設折疊,展開後灰色顯示需要幾級
function renderActivityEvents(list) {
    const open = list.filter(event => event.eligible);
    const locked = list.filter(event => !event.eligible);
    const parts = [open.length ? activityEventRows(open) : gpEl('p', 'gp-quest-hint', '目前沒有活動')];
    if (locked.length) {
        const fold = gpEl('details', 'ac-event-fold');
        fold.open = activityState.lockedEventsOpen;
        fold.addEventListener('toggle', () => { activityState.lockedEventsOpen = fold.open; });
        fold.append(gpEl('summary', '', `等級不足的活動 ${locked.length} 個`), activityEventRows(locked));
        parts.push(fold);
    }
    return cpSection('可參加的活動', ...parts);
}

function renderActivityPanel() {
    const d = activityState.data;
    const items = d ? [
        d.meter ? renderActivityMeter(d.meter) : null,
        d.areas ? renderActivityAreas(d.areas) : null,
        renderActivityToday(d.today || []),
        renderActivityQuests(d.quests || []),
        renderActivityEvents(d.events || [])
    ].filter(Boolean) : [];
    $('activityList').replaceChildren(...items);
    $('activityEmpty').hidden = items.length > 0;
    $('activityEmpty').textContent = d ? '沒有資料' : '讀取中…';
}

function updateActivityPanel(data) {
    if (data.action === 'update' && GP_PANELS.activity.hidden) return;
    activityState.data = data;
    renderActivityPanel();
    if (data.action === 'open') gpOpenPanel('activity');
}

gpOnClose.activity = () => gpSend('activity', { action: 'close' });

function openActivityPanel() {
    cpRequest('activity', 'open');
}

// ============================================================
// 事件
// ============================================================
// 角色畫面的子頁面 (角色 / 稱號 / 貨幣):目前這一頁不動作,其他頁向伺服器要資料後打開該面板
document.querySelectorAll('.cp-social-nav [data-social]').forEach(tab => tab.addEventListener('click', () => openSocialSubpage(tab.dataset.social)));
document.querySelectorAll('.cp-char-nav .gp-tab[data-char]').forEach(tab => tab.addEventListener('click', () => {
    const key = tab.dataset.char;
    if (!GP_PANELS[CHAR_SUBPAGE_PANEL[key]].hidden) return;
    CHAR_SUBPAGE_OPEN[key]?.();
}));
$('statusRefresh').addEventListener('click', () => {
    if (cpRequest('score', 'refresh')) $('statusRefresh').disabled = true;
});
GP_PANELS.title.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => {
    titleState.tab = tab.dataset.tab;
    renderTitlePanel();
}));
GP_PANELS.who.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => {
    whoState.tab = tab.dataset.tab;
    whoState.expanded = '';
    renderWhoPanel();
}));
$('whoRefresh').addEventListener('click', () => {
    if (cpRequest('who', 'refresh')) $('whoRefresh').disabled = true;
});
GP_PANELS.reputation.querySelectorAll('.gp-tab[data-tab]').forEach(tab => tab.addEventListener('click', () => {
    reputationState.tab = tab.dataset.tab;
    renderReputationPanel();
}));
$('reputationRefresh').addEventListener('click', () => {
    if (cpRequest('reputation', 'refresh')) $('reputationRefresh').disabled = true;
});
// ------------------------------------------------------------
// 吟遊詩人的謎題 (type 'riddle'):action 'open' 題目與 8 個選項 (round / total 第幾題);'result' 作答結果 (標出選的與正確答案)
// 每天 2 題:result 附上 next (下一題的題目與選項) 時顯示「下一題」按鈕,點了換成下一題
// 選項按鈕送出 whisper riddler <a~h>;送出後全部鎖住,等伺服器回覆
// ------------------------------------------------------------
const riddleState = { data: null, picked: null, result: null };

function renderRiddlePanel() {
    const d = riddleState.data;
    if (!d) return;
    const round = d.total > 1 ? `第 ${d.round}/${d.total} 道` : '';
    $('riddleBard').textContent = `${d.bard || '吟遊詩人'}：「今天的${round}謎語是——」`;
    $('riddleQuestion').textContent = d.question || '';
    const result = riddleState.result;
    const locked = Boolean(result) || Boolean(riddleState.picked);
    $('riddleChoices').replaceChildren(...(d.choices || []).map(choice => {
        const li = gpEl('li');
        const button = gpEl('button', 'rd-choice');
        button.type = 'button';
        button.append(gpEl('span', 'rd-key', choice.key.toUpperCase()), gpEl('span', 'rd-text', choice.text));
        if (result && choice.key === result.answer) button.classList.add('is-correct');
        if (result && !result.correct && choice.key === result.picked) button.classList.add('is-wrong');
        if (!result && choice.key === riddleState.picked) button.classList.add('is-picked');
        button.disabled = locked;
        button.addEventListener('click', () => {
            if (riddleState.picked || riddleState.result) return;
            riddleState.picked = choice.key;
            sendMessage(choice.cmd);
            renderRiddlePanel();
            // 伺服器沒有回覆結果 (例如等級不夠、輸入被擋) 時解除鎖定
            setTimeout(() => {
                if (riddleState.picked !== choice.key || riddleState.result) return;
                riddleState.picked = null;
                renderRiddlePanel();
            }, 3000);
        });
        li.append(button);
        return li;
    }));
    gpSetBanner($('riddleBanner'), result?.message || '', result ? (result.correct ? 'ok' : 'error') : '');
    $('riddleNext').hidden = !result?.next;
}

$('riddleNext').addEventListener('click', () => {
    const next = riddleState.result?.next;
    if (!next || !riddleState.data) return;
    updateRiddlePanel({ action: 'open', bard: riddleState.data.bard, ...next });
});

function updateRiddlePanel(data) {
    if (data.action === 'open') {
        riddleState.data = data;
        riddleState.picked = null;
        riddleState.result = null;
        renderRiddlePanel();
        gpOpenPanel('riddle');
        return;
    }
    if (data.action === 'result' && riddleState.data) {
        riddleState.result = data;
        riddleState.picked = null;
        renderRiddlePanel();
    }
}

for (const name of ['train', 'spell', 'title', 'who', 'score', 'currency', 'reputation', 'riddle', 'activity']) {
    GP_PANELS[name].querySelector('.gp-close').addEventListener('click', () => gpClosePanel(name, { refocus: true }));
    GP_PANELS[name].addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        gpClosePanel(name, { refocus: true });
    });
}
