// 無盡之塔:塔的面板 (樓層 / 排行 / 殘頁) 與爬塔中的戰況條。由 index.html 在 charpanels.js 之後載入
// 使用 game.js 的 $、sendMessage,gamepanels.js 的 GP_PANELS、gpEl、gpSend、gpSetTab、gpOpenPanel、gpClosePanel、gpArmOrRun
// 伺服器訊息與資料格式見 src/service/ui/towerUi.js;名稱一律用 gpEl (richText) 顯示,不用 innerHTML
Object.assign(GP_PANELS, { tower: $('towerPanel') });
const towerState = { view: null, tab: 'floors', page: 0, openPages: new Set() };

// ===== 面板 =====

function towerStatusText(view) {
    const best = view.best ? (view.best.top ? `登頂（${view.best.time}）` : `第 ${view.best.floor} 層`) : '無';
    return `今天：${view.used ? '已經爬過了' : '還沒挑戰'}　歷來最高：${best}　塔徽：${view.marks}`;
}

function renderTowerFloors(view) {
    return view.scenes.slice().reverse().map(scene => {
        const section = gpEl('section', 'tw-scene');
        const list = gpEl('ol', 'tw-floors');
        for (const floor of scene.floors.slice().reverse()) {
            const row = gpEl('li', `tw-floor${floor.boss ? ' is-boss' : ''}${floor.cleared ? ' is-cleared' : ''}`);
            row.dataset.floor = floor.floor;
            row.append(gpEl('span', 'tw-floor-no', String(floor.floor)), gpEl('span', 'tw-floor-name', `${floor.boss ? '★ ' : ''}${floor.name}`));
            if (floor.last) row.append(gpEl('span', 'tw-floor-note', '上次停在這裡'));
            if (floor.cleared) row.append(gpEl('span', 'tw-floor-ok', '✔'));
            list.append(row);
        }
        section.append(gpEl('h3', 'tw-title', scene.name), list);
        return section;
    });
}

function towerRankRow(run, showPlace = true) {
    const row = gpEl('li', `tw-rank${run.self ? ' is-self' : ''}`);
    const result = run.top ? `登頂 ${run.time}` : `${run.floor} 層（下一層剩 ${run.hp}%）${run.time}`;
    row.append(gpEl('span', 'tw-rank-place', showPlace ? String(run.place) : run.className), gpEl('span', 'tw-rank-name', showPlace ? `${run.name} ${run.className}` : run.name), gpEl('span', 'tw-rank-result', result));
    if (run.items?.length) row.append(gpEl('span', 'tw-rank-items', run.items.join('、')));
    return row;
}

function towerRankSection(title, runs, { empty = '', showPlace = true } = {}) {
    const section = gpEl('section', 'tw-scene');
    section.append(gpEl('h3', 'tw-title', title));
    if (runs.length) {
        const list = gpEl('ol', 'tw-floors');
        list.append(...runs.map(run => towerRankRow(run, showPlace)));
        section.append(list);
    } else section.append(gpEl('p', 'gp-empty', empty));
    return section;
}

function renderTowerRank({ rank }) {
    return [
        towerRankSection('歷來最高', rank.record, { empty: '還沒有人留下紀錄' }),
        rank.classes.length ? towerRankSection('各職業第一', rank.classes, { showPlace: false }) : null,
        towerRankSection('今天（前三名明天 9 點後發獎勵）', rank.today, { empty: '今天還沒有人挑戰' }),
        rank.todayClasses.length ? towerRankSection('今天各職業第一', rank.todayClasses, { showPlace: false }) : null,
        rank.yesterday.length ? towerRankSection('昨天結算', rank.yesterday) : null
    ].filter(Boolean);
}

function renderTowerPages(view) {
    const hint = gpEl('p', 'tw-hint', '每天清除第 10 層、第 20 層各得一頁');
    const pages = view.pages.map(page => {
        if (!page.text) return gpEl('p', 'tw-page is-missing', `${page.no}. ？`);
        const fold = gpEl('details', 'tw-page');
        fold.dataset.page = page.no;
        fold.open = towerState.openPages.has(page.no);
        fold.addEventListener('toggle', () => towerState.openPages[fold.open ? 'add' : 'delete'](page.no));
        fold.append(gpEl('summary', '', `${page.no}. ${page.title}`), gpEl('p', 'tw-page-text', page.text));
        return fold;
    });
    return [hint, ...pages];
}

const TOWER_TABS = { floors: renderTowerFloors, rank: renderTowerRank, pages: renderTowerPages };

function renderTowerPanel() {
    const { view, tab } = towerState;
    if (!view) return;
    $('towerStatus').textContent = towerStatusText(view);
    $('towerPageCount').textContent = `${view.pagesHave}/${view.pages.length}`;
    const join = $('towerJoin');
    join.textContent = view.confirm ? '確定進塔' : '參加';
    join.disabled = Boolean(view.blocked) || view.running;
    gpSetBanner($('towerBanner'), view.confirm || view.blocked);
    gpSetTab(GP_PANELS.tower, tab);
    const body = $('towerBody');
    const { scrollTop } = body;
    body.replaceChildren(...TOWER_TABS[tab](view));
    body.scrollTop = scrollTop;
}

// 打開時捲到歷來最高的下一層 (或指定的殘頁)
function scrollTowerPanel() {
    const { view, tab, page } = towerState;
    const body = $('towerBody');
    body.scrollTop = 0;
    const target = tab === 'floors' ? body.querySelector(`[data-floor="${Math.min((view.best?.floor || 0) + 1, 25)}"]`)
        : tab === 'pages' && page ? body.querySelector(`[data-page="${page}"]`) : null;
    target?.scrollIntoView({ block: 'center' });
}

function updateTowerPanel(data) {
    if (data.action === 'hud') return updateTowerHud(data.hud);
    if (data.action === 'hudEnd') return hideTowerHud();
    if (data.action === 'close') return gpClosePanel('tower');
    const opening = data.action === 'open';
    if (!opening && GP_PANELS.tower.hidden) return undefined;
    towerState.view = data.view;
    if (opening) {
        towerState.tab = TOWER_TABS[data.tab] ? data.tab : 'floors';
        towerState.page = data.page || 0;
        if (towerState.page) towerState.openPages.add(towerState.page);
        gpOpenPanel('tower');
    }
    renderTowerPanel();
    if (opening) scrollTowerPanel();
    return undefined;
}

gpOnClose.tower = () => gpSend('tower', { action: 'close' });
$('towerPanelClose').addEventListener('click', () => gpClosePanel('tower', { refocus: true }));
$('towerJoin').addEventListener('click', () => sendMessage('activity tower join'));
GP_PANELS.tower.querySelectorAll('.gp-tab').forEach(button => button.addEventListener('click', () => {
    towerState.tab = button.dataset.tab;
    towerState.page = 0;
    renderTowerPanel();
    scrollTowerPanel();
}));

// ===== 戰況條 =====

let towerHudEndsAt = 0;
let towerHudTimer = null;

// 顯示 / 收起會改變底部區塊的高度:重新排版。先清掉舊高度,否則左側面板被撐開後量不到縮小的高度
function showTowerHud(show) {
    if ($('towerHud').hidden === !show) return;
    $('towerHud').hidden = !show;
    bottomContainer.style.height = '';
    chatArea.style.height = '0px';
    setChatAreaHeight();
    if (!isUserScrolling) scrollOutputToBottom();
}

function renderTowerClock() {
    const sec = Math.max(0, Math.ceil((towerHudEndsAt - Date.now()) / 1000));
    $('towerHudTime').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    $('towerHudTime').classList.toggle('is-low', sec <= 60);
}

function updateTowerHud(hud) {
    const percent = Math.min(100, Math.max(0, Number(hud.hpPercent) || 0));
    $('towerHudFloor').textContent = `第 ${hud.floor} / ${hud.total} 層`;
    setRichText($('towerHudFoe'), hud.foe);
    $('towerHudBar').style.width = `${percent}%`;
    $('towerHudHp').textContent = `${percent}%`;
    $('towerHud').classList.toggle('is-warn', hud.warn === true);
    // 伺服器每個 tick 校正一次,其間由前端每秒倒數
    towerHudEndsAt = Date.now() + (Number(hud.leftMs) || 0);
    renderTowerClock();
    showTowerHud(true);
    if (!towerHudTimer) towerHudTimer = setInterval(renderTowerClock, 1000);
}

function hideTowerHud() {
    clearInterval(towerHudTimer);
    towerHudTimer = null;
    showTowerHud(false);
}

$('towerHudLeave').addEventListener('click', () => gpArmOrRun($('towerHudLeave'), '確定離開', () => sendMessage('recall')));
