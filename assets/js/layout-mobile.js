// 手機版面:九宮格方向鍵 (含畫面自動置底的鎖頭)。快捷指令列與 makeDraggable 在網頁版也會用到,放在 game.js。
// 由 index.html 在 game.js 之後載入 (一般 script,與 game.js 共用全域範圍)

// ===== 手機方向鍵 (九宮格):預設在右上角,可拖曳 =====
const NUMPAD_MARGIN = 8;
const numpad = document.querySelector('.mobile-numpad');
const numpadDrag = makeDraggable(numpad, 'marsII.numpadPos', () => ({ top: NUMPAD_MARGIN, right: NUMPAD_MARGIN }));
function layoutNumpad() {
    numpadDrag.layout();
}

// ===== 畫面自動置底的鎖頭 (九宮格左下):鎖住 = 自動置底 (預設),打開 = 不自動捲動 =====
// 狀態不存起來:每次載入頁面都回到鎖住,避免玩家忘了自己關掉,以為畫面卡住
const scrollLockButton = $('scrollLockBtn');
function setOutputAutoScroll(enabled) {
    outputAutoScroll = enabled;
    scrollLockButton.classList.toggle('is-locked', enabled);
    scrollLockButton.setAttribute('aria-pressed', String(enabled));
    const label = enabled ? '畫面自動置底：開啟中' : '畫面自動置底：已取消';
    scrollLockButton.setAttribute('aria-label', label);
    scrollLockButton.title = label;
    if (enabled) scrollOutputToBottom();
}
// 拖曳方向鍵結束的那次 click 會被 makeDraggable 攔下,不會切換
scrollLockButton.addEventListener('click', () => {
    setOutputAutoScroll(!outputAutoScroll);
    showCenterToast(outputAutoScroll ? '畫面自動置底' : '取消畫面自動置底');
});

// 畫面中央淡入淡出的提示 (動畫在 layout-mobile.css .center-toast);連點時只留最新的一個
let centerToast = null;
function showCenterToast(text) {
    centerToast?.remove();
    const toast = document.createElement('div');
    toast.className = 'center-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = text;
    const remove = () => {
        toast.remove();
        if (centerToast === toast) centerToast = null;
    };
    toast.addEventListener('animationend', remove);
    // 沒有動畫 (減少動態效果) 時 animationend 不會觸發
    setTimeout(remove, 2000);
    document.body.append(toast);
    centerToast = toast;
}

// ===== chatArea 旁的「對話 / 地圖」直長按鈕 (web/partials/game-main.html #chatDock) =====
// 按鈕在最左側,右手模式在最右側 (layout-mobile.css);每次載入頁面都從「對話」開始。
// 地圖:附近地圖只畫目前房間與周圍一格 (伺服器送的附近房間是兩格,手機的高度放不下),字體才看得清楚;點相鄰房間移動。
// 網頁版不顯示 (game.css),網頁的地圖在右側面板 (layout-web.js)
const MOBILE_MAP_RANGE = 1;
const MOBILE_MAP_STEP = { x: MAP_NODE_WIDTH + 18, y: MAP_NODE_HEIGHT + 18 };
const MOBILE_MAP_PADDING = 10;
const MOBILE_MAP_TITLE_SPACE = 30; // 上方留給區域・房間名稱 (.mobile-map-title,蓋在地圖左上角)
const mobileMapSvg = $('mobileMapSvg');
const chatViewButtons = [...document.querySelectorAll('[data-chat-view]')];
const chatViewButton = view => chatViewButtons.find(button => button.dataset.chatView === view);

function isMobileMapView() {
    return chatDock.classList.contains('is-map');
}

function setChatView(view) {
    const showMap = view === 'map';
    chatDock.classList.toggle('is-map', showMap);
    for (const button of chatViewButtons) {
        button.setAttribute('aria-selected', String(button.dataset.chatView === view));
    }
    if (showMap) {
        renderMobileMap();
    } else {
        chatViewButton('chat').classList.remove('has-unread');
        chatArea.scrollTop = chatArea.scrollHeight;
    }
    layoutCombatMini();
}
for (const button of chatViewButtons) {
    button.addEventListener('click', () => setChatView(button.dataset.chatView));
}

// game.js updateChat:看地圖時有新對話,「對話」按鈕亮起未讀
function markChatUnread() {
    if (isMobileLayout() && isMobileMapView()) chatViewButton('chat').classList.add('has-unread');
}

// layout-web.js renderMap 收到新地圖時呼叫;只在手機版、而且正在看地圖時才畫
function renderMobileMap() {
    if (!isMobileLayout() || !isMobileMapView()) return;
    const data = mapState.data;
    const currentRoom = data?.currentRoom;
    const rooms = (data?.rooms || []).filter(room =>
        Math.abs(room.x) <= MOBILE_MAP_RANGE && Math.abs(room.y) <= MOBILE_MAP_RANGE);
    mobileMapSvg.replaceChildren();
    $('mobileMapEmpty').hidden = Boolean(currentRoom);
    $('mobileMapTitle').textContent = currentRoom ? `${data.areaName}・${currentRoom.name}` : '';
    if (!currentRoom) return;

    const pointFor = room => ({ x: room.x * MOBILE_MAP_STEP.x, y: room.y * MOBILE_MAP_STEP.y });
    drawTarget = mobileMapSvg;
    drawMapRooms(rooms, currentRoom, pointFor, false, { labels: false });
    drawTarget = mapSvg;

    // viewBox 只框住實際有房間的範圍,縮放到放得下 (preserveAspectRatio 預設 meet):沒有的方向不留空白,字才夠大
    const points = rooms.map(pointFor);
    const left = Math.min(...points.map(p => p.x)) - MAP_NODE_WIDTH / 2 - MOBILE_MAP_PADDING;
    const right = Math.max(...points.map(p => p.x)) + MAP_NODE_WIDTH / 2 + MOBILE_MAP_PADDING;
    const top = Math.min(...points.map(p => p.y)) - MAP_NODE_HEIGHT / 2 - MOBILE_MAP_PADDING - MOBILE_MAP_TITLE_SPACE;
    const bottom = Math.max(...points.map(p => p.y)) + MAP_NODE_HEIGHT / 2 + MOBILE_MAP_PADDING;
    mobileMapSvg.setAttribute('viewBox', `${left} ${top} ${right - left} ${bottom - top}`);
}

// game.js 的第一次排版 (relayout) 可能在這個檔案載入前就執行,載入後再排一次,方向鍵才會放到正確位置
relayout();
