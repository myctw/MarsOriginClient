// 我的家:平面圖、展示櫃、門牌與門禁。由 index.html 在 charpanels.js 之後載入
// 使用 game.js 的 $、sendMessage,gamepanels.js 的 GP_PANELS、gpEl、gpSend、gpSetTab、gpOpenPanel、gpClosePanel
// 伺服器訊息與資料格式見 src/service/ui/homeUi.js;名稱一律用 gpEl (richText) 顯示,不用 innerHTML
Object.assign(GP_PANELS, { home: $('homePanel') });
const homeState = { view: null, tab: 'plan' };

function homeButton(text, cmd, primary = false) {
    const button = gpEl('button', `gp-btn${primary ? ' is-primary' : ''}`, text);
    button.type = 'button';
    button.addEventListener('click', () => sendMessage(cmd));
    return button;
}

function renderHomePlan(view) {
    const plan = gpEl('div', 'hm-plan');
    plan.append(...view.furniture.map(item => gpEl('div', `hm-spot${item.owned ? '' : ' is-empty'}`, item.owned ? item.name : `（${item.name}）`)));
    return [
        plan, gpEl('p', 'hm-door', `門：${view.door.name}`),
        view.desc ? gpEl('p', 'hm-hint', view.desc) : null,
        gpEl('p', 'hm-hint', '括號裡是還沒有的家具：跟冒險者商會的服務生或木匠波恩買契約。')
    ].filter(Boolean);
}

function homeRow(label, note, button) {
    const row = gpEl('li', 'hm-row');
    const main = gpEl('span', 'hm-row-main', label);
    if (note) main.append(gpEl('span', 'hm-row-note', note));
    row.append(main);
    if (button) row.append(button);
    return row;
}

function homeList(rows, empty) {
    if (!rows.length) return gpEl('p', 'gp-empty', empty);
    const list = gpEl('ul', 'hm-list');
    list.append(...rows);
    return list;
}

function renderHomeExhibits(view) {
    if (!view.slots) return [gpEl('p', 'gp-empty', '展示櫃要建築師公會 Lv4 才開放')];
    const full = view.exhibits.length >= view.slots;
    return [
        gpEl('h3', 'hm-title', '展示中'),
        homeList(view.exhibits.map(item => homeRow(item.label, `${item.by} 放的`, item.mine && item.keyword ? homeButton('取回', `home - ${item.keyword}`) : null)), '還沒有展示品'),
        gpEl('h3', 'hm-title', full ? '展示櫃已經放滿了' : '背包裡的裝備'),
        full ? null : homeList(view.candidates.map(item => homeRow(item.label, '', homeButton('展示', item.cmd, true))), '背包裡沒有裝備'),
        gpEl('p', 'hm-hint', '只有放進去的角色能拿回來。其他物品用 home + 物品名稱 放入。')
    ].filter(Boolean);
}

function homeField(label, value, max, command) {
    const form = gpEl('form', 'hm-field');
    const input = gpEl('input');
    Object.assign(input, { type: 'text', value, maxLength: max });
    input.setAttribute('aria-label', label);
    const button = gpEl('button', 'gp-btn is-primary', '儲存');
    form.append(input, button);
    form.addEventListener('submit', event => {
        event.preventDefault();
        sendMessage(`${command} ${input.value.trim()}`.trim());
    });
    return [gpEl('h3', 'hm-title', label), form];
}

function renderHomeSettings(view) {
    return [
        ...homeField(`名稱（${view.nameMax} 字以內）`, view.name, view.nameMax, 'home name'),
        ...homeField(`描述（${view.descMax} 字以內，空白就是拿掉）`, view.desc, view.descMax, 'home desc'),
        gpEl('h3', 'hm-title', '門禁'),
        homeList([homeRow(view.door.name, view.door.text, homeButton('切換', 'home door', true))])
    ];
}

const HOME_TABS = { plan: renderHomePlan, exhibits: renderHomeExhibits, settings: renderHomeSettings };

function renderHomePanel() {
    const { view, tab } = homeState;
    if (!view) return;
    $('homePanelTitle').textContent = view.name;
    $('homeExhibitCount').textContent = view.slots ? `${view.exhibits.length}/${view.slots}` : '';
    gpSetTab(GP_PANELS.home, tab);
    const body = $('homeBody');
    const { scrollTop } = body;
    body.replaceChildren(...HOME_TABS[tab](view));
    body.scrollTop = scrollTop;
}

function updateHomePanel(data) {
    if (data.action === 'close') return gpClosePanel('home');
    if (data.action === 'update' && GP_PANELS.home.hidden) return undefined;
    homeState.view = data.view;
    if (data.action === 'open') gpOpenPanel('home');
    renderHomePanel();
    return undefined;
}

gpOnClose.home = () => gpSend('home', { action: 'close' });
$('homePanelClose').addEventListener('click', () => gpClosePanel('home', { refocus: true }));
$('homeLeave').addEventListener('click', () => {
    gpClosePanel('home', { refocus: true });
    sendMessage('home leave');
});
GP_PANELS.home.querySelectorAll('.gp-tab').forEach(button => button.addEventListener('click', () => {
    homeState.tab = button.dataset.tab;
    renderHomePanel();
}));
