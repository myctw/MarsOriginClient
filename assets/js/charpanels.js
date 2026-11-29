// 角色面板:技能學習 (train)、技能 (spell)、稱號 (title)、線上名單 (who)。由 index.html 在 gamepanels.js 之後載入
// 使用 gamepanels.js 的 GP_PANELS、gpEl、gpSend、gpOpenPanel、gpClosePanel、gpSetTab、gpCommandButton、gpFormat
// 與 game.js 的 $、inputBox、appendOutput。和其他遊戲面板共用「同時只開一個」的規則 (加進 GP_PANELS)
// 按鈕送出的都是原本的文字指令 (會回顯);伺服器資料見 src/service/trainUi.js、spellUi.js、titleUi.js、whoUi.js
// 伺服器的文字一律以 textContent 顯示

Object.assign(GP_PANELS, { train: $('trainPanel'), spell: $('spellPanel'), title: $('titlePanel'), who: $('whoPanel') });

function cpRequest(key, action) {
    if (gpSend(key, { action })) return true;
    appendOutput('<span style="color: red;">尚未連線，請稍候重新連線或重新整理頁面。</span>\n');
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
    $('trainPanelSub').textContent = `${data.trainer} · 持有 ${gpFormat(data.gold)} 金幣`;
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
// 每個技能兩行:名稱 + 消耗 / 冷卻 / 目標 / 熟練,下一行說明
function renderSpellPanel(data) {
    const spells = data.spells || [];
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
    // 佩戴中時,標題列 (關閉按鈕左邊) 放「不使用稱號」
    $('titleOffSlot').replaceChildren(...(d.off ? [gpCommandButton(d.off, 'is-danger')] : []));

    // 每個稱號兩行:稱號 + 標記 + 靠右的佩戴按鈕,下一行效果 (所有稱號另有取得方式)
    const list = titleState.tab === 'owned' ? d.owned : d.all;
    $('titleList').replaceChildren(...list.map(title => cpCard({
        title: cpTitleChip(title.name, title.color),
        badges: [title.active ? ['佩戴中', 'is-done'] : null, titleState.tab === 'all' && title.owned ? ['已擁有', 'is-done'] : null],
        headRight: [titleState.tab === 'owned' && title.action ? gpCommandButton(title.action, 'is-primary') : null],
        lines: [[`效果：${title.stats}`], titleState.tab === 'all' ? [`取得方式：${title.description}`, 'gp-quest-hint'] : null],
        className: title.active ? 'is-active' : ''
    })));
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
const whoState = { expanded: '' };

// 密語:把 whisper <名字> 放進輸入框,讓玩家接著打內容 (關閉名單,游標移到最後)
function cpFillInput(text) {
    gpClosePanel('who');
    inputBox.value = text;
    inputBox.focus({ preventScroll: true });
    inputBox.setSelectionRange(text.length, text.length);
}

function whoRow(player) {
    const item = gpEl('li', `gp-item gp-who-row${player.self ? ' is-self' : ''}`);
    const head = gpEl('button', 'gp-item-main gp-who-main');
    head.type = 'button';
    const name = gpEl('span', 'gp-item-name');
    if (player.title) name.append(cpTitleChip(player.title.name, player.title.color), ' ');
    name.append(`${player.cnName}(${player.name})`);
    if (player.self) name.append(gpEl('span', 'gp-badge is-done', '你'));
    else if (player.teammate) name.append(gpEl('span', 'gp-badge is-done', '隊友'));
    if (player.hero) name.append(gpEl('span', 'gp-badge is-hero', '英雄'));
    const meta = gpEl('span', 'gp-item-meta', `Lv${player.level} ${player.className} · ${player.area} - ${player.room}${player.sameRoom && !player.self ? '（同一個房間）' : ''}`);
    head.append(name, meta);
    item.append(head);
    if (!player.actions) {
        head.disabled = true;
        return item;
    }
    const actions = gpEl('div', 'gp-actions gp-who-actions');
    const whisper = gpEl('button', 'gp-btn is-primary', player.actions.whisper.label);
    whisper.type = 'button';
    whisper.addEventListener('click', () => cpFillInput(player.actions.whisper.fill));
    actions.append(whisper, gpCommandButton(player.actions.look), gpCommandButton(player.actions.invite));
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

function updateWhoPanel(data) {
    if (data.action === 'update' && GP_PANELS.who.hidden) return;
    if (data.action === 'open') whoState.expanded = '';
    $('whoPanelSub').textContent = `線上 ${data.total} 位玩家，其中 ${data.heroes} 位是英雄 · 點名字可以密語、查看、邀請組隊`;
    $('whoList').replaceChildren(...(data.players || []).map(whoRow));
    $('whoEmpty').hidden = (data.players || []).length > 0;
    $('whoRefresh').disabled = false;
    if (data.action === 'open') gpOpenPanel('who');
}

function openWhoPanel() {
    cpRequest('who', 'open');
}

// ============================================================
// 事件
// ============================================================
GP_PANELS.title.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => {
    titleState.tab = tab.dataset.tab;
    renderTitlePanel();
}));
$('whoRefresh').addEventListener('click', () => {
    if (cpRequest('who', 'refresh')) $('whoRefresh').disabled = true;
});
for (const name of ['train', 'spell', 'title', 'who']) {
    GP_PANELS[name].querySelector('.gp-close').addEventListener('click', () => gpClosePanel(name, { refocus: true }));
    GP_PANELS[name].addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        gpClosePanel(name, { refocus: true });
    });
}
