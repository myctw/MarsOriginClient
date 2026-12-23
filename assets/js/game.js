// 遊戲主程式:連線、輸出、狀態列、設定、選單、輸入 (右側面板與地圖在 layout-web.js、方向鍵在 layout-mobile.js)。由 index.html 載入 (一般 script,與 casino.js 共用全域範圍)
// connect() 由 index.html 在所有腳本載入後呼叫
const $ = id => document.getElementById(id);

// 名稱裡的顏色:伺服器送 <span class="c-…">文字</span> (色盤在 src/constant/colors.js,CSS 是產生的 assets/css/colors.css)。
// 圖形畫面不放 HTML (textContent 會把標記原樣顯示、撐破版面),一律經由 richText / setRichText 顯示名稱:
// 只認得色盤的 class 這一種格式,顏色與文字分開放進 DOM;其他內容照原樣當文字 (不會執行任何 HTML)
const COLOR_SPAN_RE = /<span class="(c-[a-z]+)">([^<]*)<\/span>/g;
function richText(text) {
    const fragment = document.createDocumentFragment();
    const str = String(text ?? '');
    let last = 0;
    for (const match of str.matchAll(COLOR_SPAN_RE)) {
        if (match.index > last) fragment.append(str.slice(last, match.index));
        const span = document.createElement('span');
        span.className = match[1];
        span.textContent = match[2];
        fragment.append(span);
        last = match.index + match[0].length;
    }
    if (last < str.length) fragment.append(str.slice(last));
    return fragment;
}
function setRichText(el, text) {
    el.replaceChildren(richText(text));
    return el;
}

// 優先順序: 本機才允許 ?server=ws://host:port  >  本機用開發機  >  正式機
// 正式站不接受 ?server= 覆寫,避免釣魚伺服器透過連結竊取自動登入的帳密
const SERVER_URL = (() => {
    const host = location.hostname;
    const isLocal = location.protocol === 'file:' || host === 'localhost' || host === '127.0.0.1';
    if (isLocal) {
        const override = new URLSearchParams(location.search).get('server');
        if (override && /^wss?:\/\/[\w.\-]+(:\d+)?$/.test(override)) return override;
    }
    return isLocal ? 'ws://localhost:9999' : 'wss://wssmo.myctw.cc:443';
})();
const outputContainer = $('output-container');
const outputTop = $('output-top');
const outputDiv = $('output');
const inputBox = $('inputBox');
const chatArea = $('chatArea');
const chatDock = $('chatDock');
const bossEventButton = $('bossEventButton');
const interactButton = $('interactButton');
const actionMenu = $('actionMenu');
const actionMenuTitle = $('actionMenuTitle');
const actionMenuBody = $('actionMenuBody');
// 目前開啟選單的元素 ([互動] 按鈕或 .entity-link) 與取得錨點位置的函式;放在這裡宣告,避免版面初始化時讀到 TDZ
let actionMenuOwner = null;
let actionMenuAnchor = null;
const MAX_CHAT_LINES = 7;
const MAX_OUTPUT_LINES = 200;
const MAX_COMMAND_HISTORY = 10;
const IDLE_LOGOUT_MS = 300000;
const RECONNECT_MS = 10000;
const MOBILE_QUERY = '(max-width: 768px)';

// 貨幣兌換清單 (快捷列「貨幣」的畫面,charpanels.js;文字指令 buy exchange)。分頁由上到下:賭幣、任務、活動
//   tab       分頁代碼,也是文字指令的參數 (buy exchange chip 2)
//   currency  constant.js PLAYER.CURRENCIES 的 key;price 是扣多少該貨幣;id 是物品編號
// 伺服器 (src/service/economy/currencyExchange.js) 開服時讀這一段當作正式的價格表,玩家送來的價格一律不採用,
// 所以 begin / end 兩行標記之間只能寫嚴格的 JSON (key 加雙引號、不能有註解與結尾逗號);改完要重開伺服器
// @currency-exchange-begin
const CURRENCY_EXCHANGE = [
    {
        "tab": "chip", "label": "賭幣", "currency": "CASINO_CHIP",
        "items": [
            { "id": 9603, "price": 30000 },
            { "id": 9604, "price": 10000 },
            { "id": 9605, "price": 10000 },
            { "id": 9858, "price": 200000 },
            { "id": 9606, "price": 300000 },
            { "id": 9853, "price": 750000 },
            { "id": 9871, "price": 750000 }
        ]
    },
    {
        "tab": "quest", "label": "任務", "currency": "QUEST_POINT",
        "items": [
            { "id": 9882, "price": 2 },
            { "id": 9875, "price": 3 },
            { "id": 9876, "price": 4 },
            { "id": 9877, "price": 6 },
            { "id": 9887, "price": 10 },
            { "id": 9898, "price": 12 },
            { "id": 9894, "price": 12 },
            { "id": 9881, "price": 150 }
        ]
    },
    {
        "tab": "activity", "label": "活動", "currency": "ACTIVITY_POINT",
        "items": [
            { "id": 9882, "price": 2 },
            { "id": 9875, "price": 4 },
            { "id": 9876, "price": 5 },
            { "id": 9877, "price": 7 },
            { "id": 9887, "price": 12 },
            { "id": 9898, "price": 14 },
            { "id": 9894, "price": 14 },
            { "id": 9881, "price": 180 }
        ]
    },
    {
        "tab": "xmas", "label": "聖誕", "currency": "XMAS_SNOW", "festival": "xmas2026",
        "items": [
            { "id": 50005, "price": 150 },
            { "id": 50006, "price": 250 },
            { "id": 50001, "price": 3 },
            { "id": 50002, "price": 3 },
            { "id": 50004, "price": 5 }
        ]
    },
    {
        "tab": "tower", "label": "塔徽", "currency": "TOWER_MARK", "feature": "endlessTower",
        "items": [
            { "id": 9882, "price": 2 },
            { "id": 9876, "price": 5 },
            { "id": 9858, "price": 10 },
            { "id": 9887, "price": 12 },
            { "id": 9894, "price": 14 },
            { "id": 9898, "price": 14 },
            { "id": 40241, "price": 60 }
        ]
    }
];
// @currency-exchange-end

let ws;
let inputMode = null;
let isPasswordInput = false;
let inactivityTimer;
let reconnectTimer = null;
// 斷線恢復 (伺服器 src/service/system/sessionResume.js):進入遊戲時伺服器送 { type: 'session', name, token };
// 連線異常中斷 (1006,手機切到其他 App 時作業系統直接切斷) 時不顯示斷線、不重置畫面,回到前景就重新連線並用 token 接回角色。
// resumeState:恢復中 { stash: 伺服器在回覆前送來的訊息 (登入提示、登入畫面資料),失敗時照常顯示 }
let session = null;
let resumeState = null;
const commandHistory = [];
let currentHistoryIndex = -1;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ESC[c]);

const isMobileLayout = () => window.matchMedia(MOBILE_QUERY).matches;
// 回傳給 server 的顯示模式,依視窗寬度判斷 (與 mobile layout 斷點一致)
const getClientView = () => isMobileLayout() ? 'mobile' : 'web';
// 斷線恢復中 (還沒接回角色) 視為尚未連線:指令與畫面操作先不送,避免被伺服器當成登入流程的輸入
const isOpen = () => ws && ws.readyState === WebSocket.OPEN && !resumeState;
// 輸出區自動置底:手機九宮格的鎖頭 (layout-mobile.js setOutputAutoScroll) 打開時不自動捲動;網頁版一律自動置底
let outputAutoScroll = true;
const shouldAutoScrollOutput = () => outputAutoScroll || !isMobileLayout();
// 已經在最底就不寫 scrollTop:每 100ms 的定期置底不必每次都觸發捲動 (iOS Safari 會因此重繪浮在上面的快捷列)
const scrollOutputToBottom = () => {
    if (!shouldAutoScrollOutput()) return;
    if (outputDiv.scrollTop < outputDiv.scrollHeight - outputDiv.clientHeight - 1) outputDiv.scrollTop = outputDiv.scrollHeight;
};

// 讓元素可用滑鼠點擊或 Enter / 空白鍵觸發
function makeActivatable(element, label, action) {
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    element.setAttribute('aria-label', label);
    element.addEventListener('click', action);
    element.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            action();
        }
    });
}

const storageGet = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
const storageSet = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ } };

// 斷線恢復:回到前景時才重新連線 (背景時瀏覽器會凍結頁面,連了也會被切斷)
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && resumeState && !ws) connect();
});

// ===== 輸出區捲動:使用者往上捲時分割成上下兩個視窗 =====
let isSplitting = false;
let isUserScrolling = false;
let scrollTimer;
let userScrollIntentUntil = 0;
let isOutputPointerDown = false;
const markUserScrollIntent = () => { userScrollIntentUntil = Date.now() + 800; };
const hasUserScrollIntent = () => isOutputPointerDown || Date.now() < userScrollIntentUntil;

function splitOutput() {
    if (isMobileLayout()) return mergeOutput();
    if (isSplitting) return;
    outputTop.innerHTML = outputDiv.innerHTML;
    const scrollRatio = outputDiv.scrollTop / (outputDiv.scrollHeight - outputDiv.clientHeight);
    outputTop.scrollTop = (outputTop.scrollHeight - outputTop.clientHeight) * (1 - scrollRatio);
    outputContainer.classList.add('split-view');
    isSplitting = true;
    positionMergeButton();
    scrollOutputToBottom();
}

function mergeOutput() {
    if (!isSplitting) return;
    outputContainer.classList.remove('split-view');
    isSplitting = false;
    outputTop.innerHTML = '';
    scrollOutputToBottom();
}

// 頂部視窗捲到底時合併
function handleTopScroll() {
    if (outputTop.scrollHeight - outputTop.scrollTop - outputTop.clientHeight < 10) mergeOutput();
}

outputDiv.addEventListener('scroll', () => {
    if (isSplitting) return;
    // 非使用者捲動 (例如調整視窗大小) 不開啟 output-top,維持在底部
    if (!hasUserScrollIntent()) return scrollOutputToBottom();
    if (outputDiv.scrollTop < outputDiv.scrollHeight - outputDiv.clientHeight - 10) splitOutput();
});
outputTop.addEventListener('scroll', handleTopScroll);
// 上方視窗 (output-top) 右下角的「關閉分割」按鈕 (只在 split-view 時顯示,layout-web.css):不必把上方視窗捲到最下面才能關閉
// 上方視窗的高度會變 (展開動畫、視窗縮放),用 ResizeObserver 跟著它的底部定位
const outputMergeBtn = $('outputMergeBtn');
function positionMergeButton() {
    if (!outputMergeBtn || !isSplitting) return;
    const top = outputTop.offsetTop + outputTop.offsetHeight - outputMergeBtn.offsetHeight - 8;
    outputMergeBtn.style.top = `${Math.max(outputTop.offsetTop, top)}px`;
}
if (outputMergeBtn) {
    outputMergeBtn.addEventListener('click', () => {
        mergeOutput();
        $('inputBox')?.focus();
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(positionMergeButton).observe(outputTop);
}
// 只有使用者主動捲動才允許開啟 output-top (視窗縮放造成的 scroll 事件不算)
['touchmove', 'keydown'].forEach(type => {
    outputDiv.addEventListener(type, markUserScrollIntent, { passive: true });
});
outputDiv.addEventListener('pointerdown', () => { isOutputPointerDown = true; });
['pointerup', 'pointercancel'].forEach(type => {
    window.addEventListener(type, () => { isOutputPointerDown = false; });
});
outputDiv.addEventListener('wheel', () => {
    markUserScrollIntent();
    isUserScrolling = true;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { isUserScrolling = false; }, 1000);
});
// 定期維持在底部 (例如圖片載入後內容變高)
setInterval(() => {
    if (!isUserScrolling && !isSplitting) scrollOutputToBottom();
}, 100);
window.addEventListener('resize', () => {
    if (isMobileLayout()) mergeOutput();
});

// ===== 版面:底部區塊高度 / 寬度與輸出區對齊 =====
const bottomContainer = document.querySelector('.bottom-container');
const leftPanel = document.querySelector('.left-panel');
const rightPanel = document.querySelector('.right-panel');
const rightPanelResizer = $('rightPanelResizer');

function setChatAreaHeight() {
    reserveSelfNameWidth(); // 主題 / 寬度改變會影響字型大小
    const mobile = isMobileLayout();
    // 狀態列的項目手機版與網頁版不同 (中毒、灼傷、流血),先決定再量高度
    applyStatusVisibility();
    // 手機版的技能 / 藥水快捷鍵固定在 left-panel 下方 (hotbar.js):先放好位置再量高度
    if (typeof placeHotbar === 'function') placeHotbar();
    const leftContentHeight = $('inputArea').offsetHeight + $('statusBar').offsetHeight + $('targetInfoBar').offsetHeight + $('towerHud').offsetHeight;
    // mobile: chatArea 固定為視窗高度的 20%
    const chatHeight = mobile ? Math.round(window.innerHeight * 0.2) : leftContentHeight;
    const leftPanelHeight = Math.max(leftContentHeight, leftPanel.scrollHeight);
    const styles = getComputedStyle(bottomContainer);
    const verticalPadding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const rowGap = parseFloat(styles.rowGap) || 0;
    const hotbarSlot = $('hotbarSlot');
    const hotbarHeight = mobile && hotbarSlot && !hotbarSlot.hidden ? hotbarSlot.offsetHeight + rowGap : 0;
    const bottomHeight = mobile
        ? leftPanelHeight + hotbarHeight + chatHeight + rowGap + verticalPadding
        : Math.max(leftPanelHeight, chatHeight) + verticalPadding;

    chatArea.style.height = `${chatHeight}px`;
    // 手機版:chatArea 與附近地圖放在同一個外框 (#chatDock),外框固定同樣高度,切換時底部區塊不會跳動
    chatDock.style.height = mobile ? `${chatHeight}px` : '';
    bottomContainer.style.height = `${bottomHeight}px`;
    outputContainer.style.marginBottom = `${bottomHeight}px`;

    const outputRect = outputDiv.getBoundingClientRect();
    bottomContainer.style.left = `${outputRect.left}px`;
    bottomContainer.style.width = `${outputRect.width}px`;

    // right-panel 隱藏時一併隱藏拖移控制
    rightPanelResizer.hidden = getComputedStyle(rightPanel).display === 'none';

    // 方向鍵在 layout-mobile.js:第一次排版時那個檔案可能還沒載入
    if (typeof layoutNumpad === 'function') layoutNumpad();
    layoutQuickBar();
    // 快捷鍵在 hotbar.js:同樣可能還沒載入
    if (typeof layoutHotbar === 'function') layoutHotbar();
    if (typeof layoutGuide === 'function') layoutGuide();
    positionActionMenu();
    // 戰鬥極簡模式的畫面跟著 chatArea 的位置與大小 (relayout 都在 requestAnimationFrame 裡,此時已初始化)
    layoutCombatMini();
}
const relayout = () => window.requestAnimationFrame(setChatAreaHeight);

// ===== 可拖曳的浮動元件 (快捷指令列、手機方向鍵) =====
// 整個元件都能拖:移動超過門檻才算拖曳 (觸控 10px,滑鼠 4px),拖曳結束的那次 click 不送出指令。
// 拖曳過的位置存 localStorage (storageKey),沒拖曳過時用 getDefault() 回傳的 { left / right / top / bottom } (px)。
// 位置一律限制在視窗內;旋轉螢幕或視窗變小時重新 layout 會拉回畫面中。
// 開始拖曳後才 setPointerCapture:一開始就捕捉的話,點群組裡的按鈕時 click 會落在外層元件,按鈕收不到。
// anchor: 'top' 以上緣定位 (預設);'bottom' 以下緣定位,元件變高時往上長 (快捷指令列展開時下緣不動)
// enabled: 回傳 false 時不能拖、也不設定位置
const DRAG_THRESHOLD = { touch: 10, pen: 6, mouse: 4 };
const draggables = [];
function makeDraggable(el, storageKey, getDefault, { onDragStart, anchor = 'top', enabled = () => true } = {}) {
    const fromBottom = anchor === 'bottom';
    const yKey = fromBottom ? 'bottom' : 'top';
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(storageKey)); } catch (e) { /* ignore */ }
    const hasPos = () => pos && Number.isFinite(pos.left) && Number.isFinite(pos[yKey]);
    const clearStyle = value => { el.style.left = el.style.top = el.style.right = el.style.bottom = value; };
    // y:anchor 為 top 時是上緣到視窗頂端的距離,bottom 時是下緣到視窗底端的距離
    const yOf = rect => fromBottom ? window.innerHeight - rect.bottom : rect.top;

    function place(left, y) {
        const maxLeft = Math.max(0, window.innerWidth - el.offsetWidth);
        const maxY = Math.max(0, window.innerHeight - el.offsetHeight);
        clearStyle('auto');
        el.style.left = `${Math.round(Math.min(Math.max(0, left), maxLeft))}px`;
        el.style[yKey] = `${Math.round(Math.min(Math.max(0, y), maxY))}px`;
    }

    function layout() {
        if (!enabled()) {
            clearStyle('');
            return;
        }
        if (hasPos()) {
            place(pos.left, pos[yKey]);
            return;
        }
        const preset = getDefault() || {};
        clearStyle('auto');
        for (const side of ['left', 'right', 'top', 'bottom']) {
            if (Number.isFinite(preset[side])) el.style[side] = `${Math.round(preset[side])}px`;
        }
        // 預設位置也不能超出視窗 (例如手機橫向時輸出區很矮,快捷列從輸入區往上排會超過畫面頂端)
        if (!el.offsetWidth) return;
        const rect = el.getBoundingClientRect();
        if (rect.left < 0 || rect.top < 0 || rect.right > window.innerWidth || rect.bottom > window.innerHeight) {
            place(rect.left, yOf(rect));
        }
    }

    function reset() {
        pos = null;
        try { localStorage.removeItem(storageKey); } catch (e) { /* ignore */ }
        layout();
    }

    let start = null;
    let dragged = false;
    el.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (!enabled()) return;
        const rect = el.getBoundingClientRect();
        start = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, posY: yOf(rect), type: event.pointerType };
        dragged = false;
    });
    el.addEventListener('pointermove', event => {
        if (!start || event.pointerId !== start.id) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!dragged) {
            if (Math.hypot(dx, dy) < (DRAG_THRESHOLD[start.type] ?? 4)) return;
            dragged = true;
            el.classList.add('is-dragging');
            try { el.setPointerCapture(event.pointerId); } catch (e) { /* 指標已放開 */ }
            onDragStart?.();
        }
        event.preventDefault();
        pos = { left: start.left + dx, [yKey]: start.posY + (fromBottom ? -dy : dy) };
        place(pos.left, pos[yKey]);
    });
    const finish = event => {
        if (!start || event.pointerId !== start.id) return;
        if (dragged) {
            const rect = el.getBoundingClientRect();
            pos = { left: rect.left, [yKey]: yOf(rect) };
            try { localStorage.setItem(storageKey, JSON.stringify(pos)); } catch (e) { /* ignore */ }
            el.classList.remove('is-dragging');
            // 觸控拖曳結束不一定會產生 click:下一輪就清掉旗標,免得吃掉之後真正的點擊
            setTimeout(() => { dragged = false; }, 0);
        }
        start = null;
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    // 觸控移動時取消瀏覽器預設的捲動手勢:否則拖曳放開時會被當成甩動 (fling),
    // 下一次點擊會被拿去「停止甩動」而沒有 click,看起來就是拖完後第一下按不動
    el.addEventListener('touchmove', event => {
        if (start && event.cancelable) event.preventDefault();
    }, { passive: false });
    // capture 階段攔下拖曳結束的 click,不讓按鈕自己的 click 處理與 document 的指令送出收到
    el.addEventListener('click', event => {
        if (!dragged) return;
        dragged = false;
        event.stopImmediatePropagation();
        event.preventDefault();
    }, true);

    const handle = { el, layout, reset };
    draggables.push(handle);
    return handle;
}

// 所有可拖曳元件回到預設位置 (設定面板的「預設」)
function resetDraggablePositions() {
    draggables.forEach(handle => handle.reset());
    positionActionMenu();
}


// ===== 快捷指令列 =====
// 最下面一列由左至右:[參加活動]、[互動]、攻擊 (手機版的攻擊在底部的快捷鍵最左邊,hotbar.js placeHotbar);最右邊那顆上方是開關,展開時狀態 / 物品 / 裝備 / 任務從開關上方往上長出來,再點開關收回。
// 預設收合,在輸出區右下角;整組一起拖曳,以下緣定位 (展開、收合時最下面一列不會移動)。
// 「攻擊」開啟房內可攻擊對象的卷軸選單 (資料來自 [互動] 的 roomInteract 清單),其他按鈕直接送出 data-cmd
const quickBar = $('quickBar');
const quickBarItems = $('quickBarItems');
const quickBarToggle = $('quickBarToggle');
const quickKillButton = $('quickKill');
const QUICK_BAR_EXPANDED_KEY = 'marsII.quickBarExpanded';
const QUICK_BAR_MARGIN = 8;
const quickBarDrag = makeDraggable(quickBar, 'marsII.quickBarPos', () => ({
    right: Math.max(QUICK_BAR_MARGIN, window.innerWidth - outputDiv.getBoundingClientRect().right + QUICK_BAR_MARGIN),
    bottom: Math.max(QUICK_BAR_MARGIN, window.innerHeight - bottomContainer.getBoundingClientRect().top + QUICK_BAR_MARGIN)
}), {
    anchor: 'bottom',
    onDragStart: () => {
        if (actionMenuOwner === quickKillButton || actionMenuOwner === interactButton) hideActionMenu();
    }
});
const isQuickBarMenuOwner = owner => owner === quickKillButton || owner === interactButton;
function layoutQuickBar() {
    quickBarDrag.layout();
}

function isQuickBarCollapsed() {
    return quickBar.classList.contains('is-collapsed');
}
function setQuickBarCollapsed(collapsed, { save = true } = {}) {
    quickBar.classList.toggle('is-collapsed', collapsed);
    quickBarItems.hidden = collapsed;
    quickBarToggle.setAttribute('aria-expanded', String(!collapsed));
    const label = collapsed ? '展開快捷指令' : '收合快捷指令';
    quickBarToggle.setAttribute('aria-label', label);
    quickBarToggle.title = label;
    if (save) {
        try { localStorage.setItem(QUICK_BAR_EXPANDED_KEY, collapsed ? '0' : '1'); } catch (e) { /* ignore */ }
    }
    // 高度改變:拖曳過的位置要重新限制在視窗內
    layoutQuickBar();
    positionActionMenu();
}
(function restoreQuickBarCollapsed() {
    let expanded = false;
    try { expanded = localStorage.getItem(QUICK_BAR_EXPANDED_KEY) === '1'; } catch (e) { /* ignore */ }
    setQuickBarCollapsed(!expanded, { save: false });
})();
quickBarToggle.addEventListener('click', () => setQuickBarCollapsed(!isQuickBarCollapsed()));
// 進入遊戲 (伺服器送 profile.loggedIn) 才顯示:登入前按「狀態」會把 score 當成帳號送出
function setQuickBarVisible(visible) {
    if (quickBar.hidden === !visible) return;
    quickBar.hidden = !visible;
    if (!visible && isQuickBarMenuOwner(actionMenuOwner)) hideActionMenu();
    if (visible) layoutQuickBar();
    // 技能 / 藥水快捷鍵 (hotbar.js) 跟著快捷列顯示,純文字模式除外
    if (typeof refreshHotbarVisible === 'function') refreshHotbarVisible();
    // 新手村的「下一步」提示卡 (guide.js):進入遊戲時向伺服器要一次
    if (typeof refreshGuideVisible === 'function') refreshGuideVisible();
}

// ===== 設定 =====
const SETTINGS_STORAGE_KEY = 'marsII.clientSettings';
const LEGACY_THEME_STORAGE_KEY = 'terminalThemeColor';
const STATUS_OPTIONS = [
    ['hp', '生命'], ['mana', '法力 / 鬥氣'], ['move', '體力'], ['gold', '金幣'], ['food', '飽食'], ['drink', '口渴'],
    ['armor', '護甲'], ['damroll', '傷害'], ['hitroll', '命中'], ['str', '力量'], ['int', '智力'], ['dex', '敏捷'],
    ['wis', '學識'], ['con', '體質'], ['poison', '中毒'], ['burn', '灼傷'], ['bleed', '流血'], ['level', '等級']
];
const STATUS_KEYS = STATUS_OPTIONS.map(([key]) => key);
const EFFECT_KEYS = ['poison', 'burn', 'bleed'];
// 手機版不顯示的狀態列項目 (設定裡也沒有勾選框,layout-mobile.css)
const MOBILE_HIDDEN_STATUS = EFFECT_KEYS;
const RESOURCE_KEYS = ['hp', 'mana', 'move'];
const COMBAT_KEYS = ['armor', 'damroll', 'hitroll', 'str', 'int', 'dex', 'wis', 'con'];
// 主題 → 輸出區文字顏色 (null:由主題 CSS 決定)。奇幻2 (diablo)、古典 (classic) 都疊加在奇幻1 (dark-fantasy) 的版面上;
// 古典的輸出區沿用舊「綠」主題的綠字。舊版存的 green / white 主題已移除,讀到時改用預設主題。
// 預設主題是 2026 XMAS;換預設時,存的主題還是上一個預設 (PREVIOUS_DEFAULT_THEME,玩家可能沒選過) 的設定改用新的預設一次,
// 設定裡記 themeDefault (存檔當時的預設),之後玩家自己改回奇幻1 也會保留
const DEFAULT_THEME = 'xmas2026';
const PREVIOUS_DEFAULT_THEME = 'dark-fantasy';
const THEMES = { 'dark-fantasy': null, diablo: null, classic: 'green', xmas2026: null };
// 預設只顯示生命、法力、體力與等級,其餘由玩家在設定中自行勾選
const DEFAULT_STATUS_KEYS = ['hp', 'mana', 'move', 'level'];
const defaultStatusVisible = () => Object.fromEntries(STATUS_KEYS.map(key => [key, DEFAULT_STATUS_KEYS.includes(key)]));
const currentSettings = {
    account: '', password: '', rightHand: false, webHotbar: false,
    status: defaultStatusVisible(), theme: DEFAULT_THEME, fontDelta: 0
};
// 純文字模式 (config 15,伺服器的 profile 決定;setTextMode):放在設定之前,開啟快捷鍵的設定 (applyWebHotbar) 會用到
let isTextMode = false;
// 右手模式 (只有手機版):底部的快捷鍵靠右,由左至右 7~1、攻擊 (layout-mobile.css body.is-right-hand)
const rightHandSetting = $('rightHandSetting');
function applyRightHand(enabled) {
    currentSettings.rightHand = enabled === true;
    rightHandSetting.checked = currentSettings.rightHand;
    document.body.classList.toggle('is-right-hand', currentSettings.rightHand);
}
// 開啟快捷鍵 (只有網頁版,預設關閉;手機版一律有快捷鍵):技能 / 藥水快捷鍵、戰鬥中的鍵盤 1~7、技能畫面的快捷鍵設定 (hotbar.js)
// 純文字模式沒有快捷鍵:強制取消勾選並停用 (setTextMode 也會呼叫)
const webHotbarSetting = $('webHotbarSetting');
const webHotbarHint = $('webHotbarHint');
function applyWebHotbar(enabled) {
    currentSettings.webHotbar = enabled === true && !isTextMode;
    webHotbarSetting.checked = currentSettings.webHotbar;
    webHotbarSetting.disabled = isTextMode;
    webHotbarSetting.parentElement.title = isTextMode ? '經典MUD模式沒有快捷鍵' : '';
    webHotbarHint.hidden = !isTextMode; // 停用的原因直接顯示在下方
    document.body.classList.toggle('is-web-hotbar', currentSettings.webHotbar);
    if (typeof refreshHotbarPlacement === 'function') refreshHotbarPlacement();
}
// 「記住我」的帳號 / 密碼由登入畫面 (auth.js) 透過 saveCredentials 存入;設定面板只顯示與清除
const savedAccountLabel = $('savedAccountLabel');
const forgetAccountButton = $('forgetAccount');
const themeSelect = $('themeColor');
const settingsError = $('settingsError');
let settingsSaveTimer;
let settingsSaveChain = Promise.resolve();
let encryptedSavedPassword = null;
let passwordChanged = false;

// 建立狀態列顯示的勾選框
const statusCheckboxes = {};
for (const [key, label] of STATUS_OPTIONS) {
    const row = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'form-check-input m-0' });
    box.addEventListener('change', () => {
        applyStatusSettings();
        queueSettingsSave();
    });
    statusCheckboxes[key] = box;
    row.dataset.statusOption = key;
    row.append(box, label);
    $('statusOptions').append(row);
}

function showSettingsError(message) {
    settingsError.textContent = message;
    if (message) console.error(message);
}

function applyTheme(themeKey) {
    const theme = Object.hasOwn(THEMES, themeKey) ? themeKey : DEFAULT_THEME;
    // 所有主題都疊加在 dark-fantasy 的版面之上,因此 theme-dark-fantasy 一律啟用
    document.body.classList.add('theme-dark-fantasy');
    document.body.classList.toggle('theme-diablo', theme === 'diablo');
    document.body.classList.toggle('theme-classic', theme === 'classic');
    document.body.classList.toggle('theme-xmas2026', theme === 'xmas2026');
    outputDiv.style.color = THEMES[theme] || '';
    themeSelect.value = theme;
    currentSettings.theme = theme;
    relayout();
}

// ===== 字體大小 =====
// 整個頁面的文字在原本的大小上加 N px (0 ~ FONT_DELTA_MAX),拖拉時只改 :root 的 --font-delta。
// 本機樣式表 (assets/css) 的 font-size 規則副本由 npm run build:web 產生在 assets/css/font-scale.css (最後載入):
//   原本在這裡執行時讀規則 (sheet.cssRules) 複製,但用 file:// 開 index.html 時本機樣式表的規則讀不到,整個設定沒有作用。
// CDN 的 Bootstrap / Font Awesome 有 crossorigin 屬性,規則讀得到,仍在這裡複製:同樣把 font-size 規則依原本順序複製到
// font-scale.css 前面的 <style> (選擇器、@media 條件、!important 都保留),本機樣式表的副本在它後面,覆寫關係與原本相同。
// 絕對大小 (px、rem、vw、var()…) 改成 calc(原值 + var(--font-delta));em、%、inherit 這類相對值照抄 (跟著父層放大,不重複加)
const FONT_DELTA_MAX = 8;
const fontSizeRange = $('fontSizeRange');
let fontScaleStyle = null;
const isLocalStylesheet = sheet => /(^|\/)assets\/css\//.test(sheet.ownerNode?.getAttribute?.('href') || '');

// 加上 delta 的值:絕對長度 (px、rem、vw、calc、var() 等);跟著父層縮放的 (em、%、ex、ch) 與關鍵字 (inherit、smaller…) 照抄
function fontScaleValue(value) {
    const v = value.trim();
    const relative = /%|\d(?:em|ex|ch)\b/.test(v) || /^[a-z-]+$/i.test(v);
    return relative ? v : `calc(${v} + var(--font-delta, 0px))`;
}

function collectFontRules(rules, out) {
    for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
            const value = rule.style.getPropertyValue('font-size');
            if (!value) continue;
            const important = rule.style.getPropertyPriority('font-size') ? ' !important' : '';
            out.push(`${rule.selectorText} { font-size: ${fontScaleValue(value)}${important}; }`);
        } else if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
            const inner = [];
            collectFontRules(rule.cssRules, inner);
            // @media 用 media.mediaText:舊版 Safari 的 CSSMediaRule 沒有 conditionText,會變成「@media undefined」整段失效
            const condition = rule instanceof CSSMediaRule ? `media ${rule.media.mediaText}` : `supports ${rule.conditionText}`;
            if (inner.length) out.push(`@${condition} {\n${inner.join('\n')}\n}`);
        }
    }
}

// CDN 樣式表 (本機樣式表已在 font-scale.css) 的副本,放在 font-scale.css 前面
function buildFontScaleStyle() {
    const out = [];
    for (const sheet of document.styleSheets) {
        if (sheet.ownerNode === fontScaleStyle || isLocalStylesheet(sheet)) continue;
        let rules;
        try { rules = sheet.cssRules; } catch { continue; } // 讀不到規則的跨來源樣式表 (例如 Google 字型)
        const inner = [];
        collectFontRules(rules, inner);
        if (!inner.length) continue;
        const media = sheet.media?.mediaText;
        out.push(media && media !== 'all' ? `@media ${media} {\n${inner.join('\n')}\n}` : inner.join('\n'));
    }
    fontScaleStyle = document.createElement('style');
    fontScaleStyle.id = 'fontScaleStyle';
    fontScaleStyle.textContent = out.join('\n');
    const localCopies = document.querySelector('link[href*="assets/css/font-scale.css"]');
    if (localCopies) localCopies.before(fontScaleStyle);
    else document.head.appendChild(fontScaleStyle);
}

function applyFontDelta(delta) {
    const value = Math.max(0, Math.min(FONT_DELTA_MAX, Math.round(Number(delta) || 0)));
    if (value > 0 && !fontScaleStyle) buildFontScaleStyle();
    document.documentElement.style.setProperty('--font-delta', `${value}px`);
    fontSizeRange.value = String(value);
    $('fontSizeValue').textContent = `+${value}px`;
    currentSettings.fontDelta = value;
    relayout();
}

function setStatusCheckboxes(status) {
    STATUS_KEYS.forEach(key => { statusCheckboxes[key].checked = status[key]; });
}

function applyStatusSettings() {
    STATUS_KEYS.forEach(key => { currentSettings.status[key] = statusCheckboxes[key].checked; });
    applyStatusVisibility();
    relayout();
}

// 依勾選顯示狀態列的項目;手機版不顯示中毒、灼傷、流血 (MOBILE_HIDDEN_STATUS)。
// 版面切換 (視窗寬度跨過斷點) 時 setChatAreaHeight 也會呼叫,所以這裡不能再 relayout
function applyStatusVisibility() {
    const status = currentSettings.status;
    const mobile = isMobileLayout();
    const shown = key => status[key] && !(mobile && MOBILE_HIDDEN_STATUS.includes(key));
    STATUS_KEYS.forEach(key => {
        document.querySelector(`[data-status-key="${key}"]`).hidden = !shown(key);
    });
    document.querySelector('.status-effects').hidden = !EFFECT_KEYS.some(shown);
    document.querySelector('.status-combat').hidden = !COMBAT_KEYS.some(shown);
    // 生命 / 法力 / 體力勾選兩項以上:手機版只留圖示與資源條,不顯示「生命：」這類文字 (layout-mobile.css)
    $('statusBar').classList.toggle('is-compact-resources', RESOURCE_KEYS.filter(key => status[key]).length >= 2);
}

// 密碼以 AES-GCM 加密後存在 localStorage,金鑰 (不可匯出) 存在 IndexedDB
function idbRequest(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function getCredentialKey(createIfMissing) {
    const openRequest = indexedDB.open('marsII-settings', 1);
    openRequest.onupgradeneeded = () => openRequest.result.createObjectStore('keys');
    const database = await idbRequest(openRequest);
    try {
        const existingKey = await idbRequest(database.transaction('keys', 'readonly').objectStore('keys').get('credentials'));
        if (existingKey || !createIfMissing) return existingKey;
        const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        await new Promise((resolve, reject) => {
            const transaction = database.transaction('keys', 'readwrite');
            transaction.objectStore('keys').put(key, 'credentials');
            transaction.oncomplete = resolve;
            transaction.onerror = transaction.onabort = () => reject(transaction.error);
        });
        return key;
    } finally {
        database.close();
    }
}

const bytesToBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const base64ToBytes = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));

async function encryptPassword(password) {
    if (!password) return null;
    if (!window.crypto?.subtle || !window.indexedDB) {
        throw new Error('此瀏覽器不支援安全的密碼儲存，密碼未被保存。');
    }
    const key = await getCredentialKey(true);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(password));
    return { iv: bytesToBase64(iv), ciphertext: bytesToBase64(ciphertext) };
}

async function decryptPassword(encryptedPassword) {
    if (!window.crypto?.subtle || !window.indexedDB) {
        throw new Error('此瀏覽器不支援解密已儲存的密碼。');
    }
    const key = await getCredentialKey(false);
    if (!key) throw new Error('找不到密碼解密金鑰，請重新輸入密碼。');
    const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(encryptedPassword.iv) },
        key,
        base64ToBytes(encryptedPassword.ciphertext)
    );
    return new TextDecoder().decode(plaintext);
}

function queueSettingsSave() {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(() => {
        settingsSaveChain = settingsSaveChain.then(async () => {
            const passwordToSave = currentSettings.password;
            const shouldSavePassword = passwordChanged;
            const encryptedPassword = shouldSavePassword ? await encryptPassword(passwordToSave) : encryptedSavedPassword;
            const settings = {
                account: currentSettings.account,
                password: encryptedPassword,
                status: { ...currentSettings.status },
                rightHand: currentSettings.rightHand,
                webHotbar: currentSettings.webHotbar,
                theme: themeSelect.value,
                themeDefault: DEFAULT_THEME,
                fontDelta: currentSettings.fontDelta
            };
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
            encryptedSavedPassword = encryptedPassword;
            showSettingsError('');
            applyTheme(settings.theme);
            if (!shouldSavePassword) return;
            if (currentSettings.password === passwordToSave) {
                passwordChanged = false;
            } else {
                queueSettingsSave(); // 儲存期間密碼又被修改
            }
        }).catch(error => showSettingsError(`設定儲存失敗：${error.message}`));
    }, 180);
}

async function initializeSettings() {
    let stored = null;
    try {
        stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || 'null');
    } catch (error) {
        showSettingsError(`無法讀取已儲存的設定：${error.message}`);
    }

    if (stored && typeof stored === 'object') {
        currentSettings.account = typeof stored.account === 'string' ? stored.account : '';
        currentSettings.status = Object.fromEntries(STATUS_KEYS.map(key => [
            key, typeof stored.status?.[key] === 'boolean' ? stored.status[key] : DEFAULT_STATUS_KEYS.includes(key)
        ]));
        applyRightHand(stored.rightHand === true);
        applyWebHotbar(stored.webHotbar === true);
        const keepTheme = stored.themeDefault === DEFAULT_THEME || (stored.theme && stored.theme !== PREVIOUS_DEFAULT_THEME);
        applyTheme(keepTheme ? stored.theme : DEFAULT_THEME);
        if (stored.fontDelta) applyFontDelta(stored.fontDelta);
    } else {
        applyTheme(localStorage.getItem(LEGACY_THEME_STORAGE_KEY));
    }
    setStatusCheckboxes(currentSettings.status);
    applyStatusSettings();

    if (stored?.password) {
        encryptedSavedPassword = stored.password;
        try {
            currentSettings.password = await decryptPassword(stored.password);
        } catch (error) {
            showSettingsError(`無法解密已儲存的密碼：${error.message}`);
        }
    }
    updateSavedAccountLabel();
}

function updateSavedAccountLabel() {
    const remembered = Boolean(currentSettings.account && currentSettings.password);
    savedAccountLabel.textContent = remembered
        ? `已記住帳號：${currentSettings.account}`
        : '尚未記住帳號 (在登入畫面勾選「記住我」)';
    forgetAccountButton.hidden = !remembered;
}

// 登入畫面 (auth.js) 呼叫:登入成功且勾選「記住我」時記住帳密,未勾選時清除
function saveCredentials(account, password) {
    if (currentSettings.account === account && currentSettings.password === password) return;
    currentSettings.account = account;
    currentSettings.password = password;
    passwordChanged = true;
    updateSavedAccountLabel();
    queueSettingsSave();
}

function clearCredentials() {
    saveCredentials('', '');
}

forgetAccountButton.addEventListener('click', clearCredentials);
themeSelect.addEventListener('change', () => {
    applyTheme(themeSelect.value);
    queueSettingsSave();
});
rightHandSetting.addEventListener('change', () => {
    applyRightHand(rightHandSetting.checked);
    queueSettingsSave();
});
webHotbarSetting.addEventListener('change', () => {
    applyWebHotbar(webHotbarSetting.checked);
    queueSettingsSave();
});
fontSizeRange.addEventListener('input', () => applyFontDelta(fontSizeRange.value));
fontSizeRange.addEventListener('change', queueSettingsSave);

const settingsReady = initializeSettings().catch(error => {
    showSettingsError(`設定初始化失敗：${error.message}`);
});

// ===== 設定面板開關 / 拖移 =====
const settingsButton = $('themeSelector');
const settingsPanel = $('settingsPanel');
const platformName = navigator.userAgentData?.platform || navigator.platform || '';
settingsPanel.classList.toggle('is-macos', /mac/i.test(platformName));

function placeSettingsPanel(left, top) {
    if (settingsPanel.hidden) return;
    const maxLeft = Math.max(0, window.innerWidth - settingsPanel.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - settingsPanel.offsetHeight);
    settingsPanel.style.left = `${Math.min(Math.max(0, left), maxLeft)}px`;
    settingsPanel.style.top = `${Math.min(Math.max(0, top), maxTop)}px`;
}
const clampSettingsPanel = () => placeSettingsPanel(settingsPanel.offsetLeft, settingsPanel.offsetTop);

function setSettingsPanelOpen(open) {
    settingsPanel.hidden = !open;
    settingsButton.setAttribute('aria-expanded', String(open));
    if (open) {
        placeSettingsPanel((window.innerWidth - settingsPanel.offsetWidth) / 2,
            (window.innerHeight - settingsPanel.offsetHeight) / 2);
    }
}

settingsButton.addEventListener('click', () => setSettingsPanelOpen(settingsPanel.hidden));
// 設定分群 (web/partials/settings.html):手機版預設收合、點標題展開 / 收合 (layout-mobile.css .settings-group.is-open);
// 網頁版全部展開、標題不能點 (layout-web.css)。展開狀態只記在這次開啟的頁面
(function initSettingsGroups() {
    settingsPanel.querySelectorAll('.settings-group-toggle').forEach(toggle => {
        toggle.addEventListener('click', () => {
            const group = toggle.closest('.settings-group');
            const open = !group.classList.contains('is-open');
            group.classList.toggle('is-open', open);
            toggle.setAttribute('aria-expanded', String(open));
        });
    });
})();
// 登入後才顯示的設定 (.settings-login-only:角色、遊戲訊息顯示、信箱 / 密碼、伺服器的開關型設定)
function setSettingsLoggedIn(loggedIn) {
    settingsPanel.querySelectorAll('.settings-login-only').forEach(el => { el.hidden = !loggedIn; });
    settingsPanel.classList.toggle('is-logged-in', loggedIn);
}
$('settingsClose').addEventListener('click', () => setSettingsPanelOpen(false));
(function enableSettingsDrag() {
    const header = settingsPanel.querySelector('.settings-header');
    let drag = null;
    header.addEventListener('pointerdown', event => {
        if (event.target.closest('button')) return;
        drag = { dx: event.clientX - settingsPanel.offsetLeft, dy: event.clientY - settingsPanel.offsetTop };
        header.setPointerCapture(event.pointerId);
    });
    header.addEventListener('pointermove', event => {
        if (drag) placeSettingsPanel(event.clientX - drag.dx, event.clientY - drag.dy);
    });
    const endDrag = () => { drag = null; };
    header.addEventListener('pointerup', endDrag);
    header.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', clampSettingsPanel);
    new ResizeObserver(clampSettingsPanel).observe(settingsPanel);
})();
$('settingsReset').addEventListener('click', () => {
    applyRightHand(false);
    applyWebHotbar(false);
    currentSettings.account = '';
    currentSettings.password = '';
    passwordChanged = true;
    updateSavedAccountLabel();
    setStatusCheckboxes(defaultStatusVisible());
    applyStatusSettings();
    applyTheme(DEFAULT_THEME);
    applyFontDelta(0);
    queueSettingsSave();
    // 方向鍵、快捷列回到預設位置,快捷列回到預設的收合狀態 (拖到不好按的地方時的退路)
    setQuickBarCollapsed(true);
    resetDraggablePositions();
});
document.addEventListener('click', event => {
    if (!settingsPanel.hidden && !settingsPanel.contains(event.target) && !settingsButton.contains(event.target)) {
        setSettingsPanelOpen(false);
    }
});
window.addEventListener('resize', setChatAreaHeight);
// 手機瀏覽器工具列收合/展開時,visualViewport 會變動但 window resize 不一定觸發
window.visualViewport?.addEventListener('resize', setChatAreaHeight);
relayout();

// ===== 伺服器訊息處理 =====
const DOT_ICONS = {
    bleed: './assets/images/bleeding-wound.svg',
    burn: './assets/images/burning-dot.svg',
    poison: './assets/images/death-skull.svg'
};
const HEAL_ICON = './assets/images/heal.svg';
const dotFloatLayer = $('dotFloatLayer');

// 飄字動畫結束後移除:動畫時間由 CSS 決定 (手機版較長,layout-mobile.css),
// 備援計時器避免動畫沒有觸發 animationend (元素被隱藏等) 時留在畫面上
function removeFloatAfterAnimation(el) {
    const remove = () => el.remove();
    el.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 4000); // 保險:沒有觸發 animationend 時 (最長的簡化戰鬥飄字,手機版 3s)
}

// 每個 tick 的浮動數值動畫(蓋在 output-container 上,動畫結束後移除)
function spawnFloat(parent, className, icon, text) {
    const el = document.createElement('div');
    el.className = `dot-float ${className}`;
    const img = document.createElement('img');
    img.src = icon;
    const span = document.createElement('span');
    span.textContent = text;
    el.append(img, span);
    parent.append(el);
    removeFloatAfterAnimation(el);
    return el;
}

// 浮動列放在玩家名稱上方:玩家區與「名稱 (血量%)」同寬,DOT 靠左、HOT 靠右;
// 目標 DOT 欄盡量對齊目標名稱 (玩家區被撐寬時往右移,不重疊)
// 名稱列被隱藏 (mobile) 時放在左下角
function layoutFloatRow() {
    const row = $('floatRow');
    const layerRect = dotFloatLayer.getBoundingClientRect();
    const self = $('targetTargetName').getBoundingClientRect();
    const hasName = self.width > 0;
    const rowLeft = hasName ? Math.max(0, self.left - layerRect.left) : 12;
    row.style.left = `${rowLeft}px`;
    row.style.bottom = `${hasName ? Math.max(0, layerRect.bottom - self.top + 2) : 12}px`;
    $('selfFloats').style.minWidth = hasName
        ? `${Math.max(self.width, $('targetTargetHp').getBoundingClientRect().right - self.left)}px`
        : '6em';

    const targetLane = $('targetDotLane');
    const target = $('targetName').getBoundingClientRect();
    targetLane.style.marginLeft = '0px';
    if (target.width > 0) {
        const desired = target.left - layerRect.left - rowLeft;
        targetLane.style.marginLeft = `${Math.max(0, desired - targetLane.offsetLeft)}px`;
    }
}

function showFloat(laneId, className, icon, text) {
    layoutFloatRow();
    spawnFloat($(laneId), className, icon, text);
}

function showDotFloat(data) {
    const icon = DOT_ICONS[data.dotType];
    if (!icon) return;
    showFloat(data.onSelf ? 'selfDotLane' : 'targetDotLane', data.dotType, icon, `-${data.damage}`);
}

function showHotFloat(data) {
    showFloat('selfHotLane', 'heal', HEAL_ICON, `+${data.value}`);
}

// ===== 戰鬥極簡模式 (config 16 combatMini,純文字模式不使用) =====
// 進入戰鬥:chatArea 變透明模糊,上面蓋左 (玩家)、右 (對手) 兩個名牌;
// 伺服器每一下傷害送 { type: 'combatHit', on, dmg, skill, crit, selfName, targetName }:
//   on:'target' 自己打出的傷害 → 對手名牌上方,紫色 "(344)";on:'self' 受到的傷害 → 自己名牌上方,紅色 "344"
//   普通攻擊飄在名牌右上;技能飄在左上並帶技能名稱 ("落燕踢 304"、"火球 (304)")
//   閃躲 / 招架送 miss:'dodge' | 'parry' ("閃躲"、"火球 招架"),飄在被攻擊那一方的名牌上
//   名牌兩行:中文名、血量百分比 (status 的 hp / target.targetHp)
// 離開戰鬥 (status.fighting 變成 false):名牌消失,顯示「戰鬥結束」,chatArea 恢復
const combatMini = $('combatMini');
const COMBAT_END_MS = 1600;
let combatMiniEnabled = false;
let combatActive = false;
let combatEndTimer = null;

// 手機版看地圖時 (layout-mobile.js setChatView) chatArea 隱藏,改蓋在附近地圖上
const combatAnchor = () => (isMobileLayout() && chatDock.classList.contains('is-map') ? $('mobileMap') : chatArea);
function layoutCombatMini() {
    if (combatMini.hidden) return;
    const anchor = combatAnchor();
    combatMini.style.left = `${anchor.offsetLeft}px`;
    combatMini.style.top = `${anchor.offsetTop}px`;
    combatMini.style.width = `${anchor.offsetWidth}px`;
    combatMini.style.height = `${anchor.offsetHeight}px`;
}

function setCombatNames(selfName, targetName) {
    // 名字可能帶顏色 (玩家的名字顏色、稀有怪的前綴):用 setRichText
    if (selfName) setRichText($('combatSelfName'), selfName);
    if (targetName) setRichText($('combatTargetName'), targetName);
}

function enterCombatMini(selfName, targetName) {
    if (!combatMiniEnabled) return;
    setCombatNames(selfName, targetName);
    clearTimeout(combatEndTimer);
    $('combatEnd').hidden = true;
    combatMini.querySelectorAll('.combat-unit').forEach(unit => { unit.hidden = false; });
    combatMini.hidden = false;
    chatArea.classList.add('is-combat');
    $('mobileMap').classList.add('is-combat');
    combatActive = true;
    layoutCombatMini();
}

// immediate:直接收起,不顯示「戰鬥結束」(關閉設定、登出、切換純文字模式)
function exitCombatMini({ immediate = false } = {}) {
    if (!combatActive && combatMini.hidden) return;
    combatActive = false;
    chatArea.classList.remove('is-combat');
    $('mobileMap').classList.remove('is-combat');
    clearTimeout(combatEndTimer);
    combatMini.querySelectorAll('.combat-lane').forEach(lane => lane.replaceChildren());
    $('combatSelfHp').textContent = '';
    $('combatTargetHp').textContent = '';
    renderCombatSide('self', [], null);
    renderCombatSide('target', [], null);
    if (immediate) {
        combatMini.hidden = true;
        return;
    }
    combatMini.querySelectorAll('.combat-unit').forEach(unit => { unit.hidden = true; });
    const end = $('combatEnd');
    // 重新觸發動畫
    end.hidden = true;
    void end.offsetWidth;
    end.hidden = false;
    layoutCombatMini();
    combatEndTimer = setTimeout(() => {
        end.hidden = true;
        if (!combatActive) combatMini.hidden = true;
    }, COMBAT_END_MS);
}

function showCombatHit(data) {
    if (!combatMiniEnabled) return;
    const onSelf = data.on === 'self';
    if (!combatActive) enterCombatMini(data.selfName, data.targetName);
    else if (!onSelf) setCombatNames('', data.targetName);
    const skill = typeof data.skill === 'string' ? data.skill.trim() : '';
    const laneId = `combat${onSelf ? 'Self' : 'Target'}${skill ? 'Skill' : 'Hit'}`;
    const el = document.createElement('div');
    let amount;
    if (data.miss === 'dodge' || data.miss === 'parry') {
        // 被閃躲 / 招架:飄在被攻擊那一方的名牌上 (on:'target' 對手閃躲了你的攻擊,on:'self' 你閃躲了對手的攻擊)
        amount = data.miss === 'dodge' ? '閃躲' : '招架';
        el.className = `dot-float combat-${data.miss}`;
    } else {
        const value = Math.max(0, Math.round(Number(data.dmg) || 0));
        amount = `${onSelf ? value : `(${value})`}${data.crit ? '*' : ''}`;
        el.className = `dot-float ${onSelf ? 'combat-to-self' : 'combat-to-target'}`;
    }
    el.textContent = skill ? `${skill} ${amount}` : amount;
    $(laneId).append(el);
    removeFloatAfterAnimation(el);
}

// 名牌的血量百分比 (max 為 0 時不顯示)
const hpPercent = hp => (hp?.max > 0 ? `${Math.max(0, Math.round(hp.current / hp.max * 100))}%` : '');
// 血條填滿的比例 (game.css .combat-name --hp);不知道血量時填滿
const hpFill = hp => (hp?.max > 0 ? `${Math.min(100, Math.max(0, hp.current / hp.max * 100))}%` : '100%');

// 名牌清單最多顯示幾個 (自己 / 目前目標以外),其餘顯示「還有 N 個」
const COMBAT_LIST_MAX = 4;

// 一側的名牌:第一個 (自己 / 目前目標) 加上清單 (隊友 / 其他交戰中的 NPC);有清單時那一側改成一行「名稱 百分比」
function renderCombatSide(side, others, mainHp) {
    const unit = combatMini.querySelector(`.combat-unit.is-${side}`);
    const list = $(side === 'self' ? 'combatTeamList' : 'combatEnemyList');
    unit.classList.toggle('is-compact', others.length > 0);
    $(side === 'self' ? 'combatSelfBlock' : 'combatTargetBlock').style.setProperty('--hp', hpFill(mainHp));
    const shown = others.slice(0, COMBAT_LIST_MAX);
    // 依序重用名牌元素,血條才會有縮減的動畫
    const blocks = [...list.querySelectorAll('.combat-name')];
    shown.forEach((other, index) => {
        let block = blocks[index];
        if (!block) {
            block = document.createElement('div');
            block.className = 'combat-name';
            block.append(document.createElement('span'), document.createElement('span'));
            block.lastChild.className = 'combat-hp';
            list.append(block);
        }
        setRichText(block.firstChild, String(other?.name || ''));
        block.lastChild.textContent = hpPercent(other?.hp);
        block.style.setProperty('--hp', hpFill(other?.hp));
    });
    blocks.slice(shown.length).forEach(block => block.remove());
    list.querySelector('.combat-more')?.remove();
    if (others.length > shown.length) {
        const more = document.createElement('div');
        more.className = 'combat-more';
        more.textContent = `還有 ${others.length - shown.length} 個`;
        list.append(more);
    }
}

// status 每 200ms 內有變化就會送:依 fighting 切換;戰鬥中目標改變時更新名牌與血量。
// team:同房間的隊友 (不含自己);enemies:其他交戰中的 NPC (不含目前目標),各自顯示在自己 / 目標的名牌下方
function syncCombatMini(data) {
    if (!combatMiniEnabled) return;
    if (data.fighting) {
        if (!combatActive) enterCombatMini(data.selfCn, data.target?.targetCn);
        else setCombatNames(data.selfCn, data.target?.targetCn);
        $('combatSelfHp').textContent = hpPercent(data.hp);
        $('combatTargetHp').textContent = hpPercent(data.target?.targetHp);
        renderCombatSide('self', Array.isArray(data.team) ? data.team : [], data.hp);
        renderCombatSide('target', Array.isArray(data.enemies) ? data.enemies : [], data.target?.targetHp);
    } else if (combatActive) {
        exitCombatMini();
    }
}

function setCombatMiniEnabled(enabled) {
    combatMiniEnabled = enabled;
    if (!enabled) exitCombatMini({ immediate: true });
}

// 伺服器的規則相同 (util/msg_util.js usesCombatMini):網頁版、手機版面都依 config 16 (玩家自行開關);純文字模式不使用
let combatMiniSetting = null; // { config, textMode },登入後由 profile 設定
function refreshCombatMiniEnabled() {
    if (!combatMiniSetting) return setCombatMiniEnabled(false);
    setCombatMiniEnabled(!combatMiniSetting.textMode && combatMiniSetting.config);
}
window.addEventListener('resize', () => {
    refreshCombatMiniEnabled();
    layoutCombatMini();
});

function updateChat(data) {
    // 原本停在底部 (或內容還沒超出) 才自動捲到最新;玩家往上捲動看舊訊息時不打斷
    const stickToBottom = chatArea.scrollHeight - chatArea.scrollTop - chatArea.clientHeight < 40;
    chatArea.insertAdjacentHTML('beforeend', `<p>${data.msg}</p>`);
    while (chatArea.childNodes.length > MAX_CHAT_LINES) chatArea.firstChild.remove();
    if (stickToBottom) chatArea.scrollTop = chatArea.scrollHeight;
    // 手機版正在看地圖:「對話」按鈕亮起未讀 (layout-mobile.js)
    if (typeof markChatUnread === 'function') markChatUnread();
}

// 每日王城活動的 [參加活動] 浮動按鈕:同時可能有多場活動,只顯示最早開始的一場;
// action 'start' 表示活動開始 (或補送登入時仍在進行中的活動),'end'/'joined' 表示要把它從清單移除
const activeBossEvents = new Map();
function bossEventKey(data) {
    return `${data.eventId}-${data.idx}-${data.dateKey}`;
}
function refreshBossEventButton() {
    const next = activeBossEvents.values().next().value;
    if (!next) {
        bossEventButton.hidden = true;
        bossEventButton.dataset.cmd = '';
        return;
    }
    bossEventButton.dataset.cmd = `activity join ${next.eventId} ${next.idx} ${next.dateKey}`;
    bossEventButton.title = `參加「${next.name || '活動'}」`;
    bossEventButton.hidden = false;
}
const eventNotifySound = new Audio('./assets/images/event-notify.mp3');
function updateBossEvent(data) {
    const key = bossEventKey(data);
    if (data.action === 'start') {
        // sound 由伺服器依玩家的「活動提醒音效」設定決定,只在活動首次開始時為 true
        if (data.sound) {
            eventNotifySound.currentTime = 0;
            eventNotifySound.play().catch(() => {}); // 瀏覽器可能在使用者互動前擋掉自動播放
        }
        activeBossEvents.set(key, data);
    } else {
        activeBossEvents.delete(key);
    }
    refreshBossEventButton();
}

// 房間的 [互動] 浮動按鈕:伺服器在 look 房間時送來 { items: [...] };
// 房內 NPC 死亡 / 移動、玩家進出時也會推送 { items, refresh: true }
//   NPC / 其他玩家:{ label, actions: [{ label, cmd }] } (點了進入子選單:查看 / 攻擊)
//   裝飾物:{ label, cmd } (點了直接送出)
// 0 個:收起;只有 1 個裝飾物:按鈕直接送出;只有 1 個 NPC/玩家:直接開它的選單;多個:開清單選擇
let roomInteractItems = [];
function isValidActionCmd(action) {
    return !!action && typeof action.cmd === 'string' && action.cmd !== '';
}
function updateRoomInteract(data) {
    roomInteractItems = (Array.isArray(data.items) ? data.items : [])
        .map(item => item && Array.isArray(item.actions)
            ? { label: item.label, actions: item.actions.filter(isValidActionCmd) }
            : item)
        .filter(item => isValidActionCmd(item) || item?.actions?.length > 0);
    if (data.refresh) {
        // 房內異動:已開啟的選單保留,只換成最新內容 (對象已離開時收起)
        refreshOpenActionMenu();
    } else {
        // 換房間 / 重新 look:舊的 NPC、玩家、物件選單都已失效
        hideActionMenu();
    }
    if (roomInteractItems.length === 0) {
        interactButton.hidden = true;
        interactButton.dataset.cmd = '';
        return;
    }
    const single = roomInteractItems.length === 1;
    interactButton.dataset.cmd = single && roomInteractItems[0].cmd ? roomInteractItems[0].cmd : '';
    interactButton.title = single
        ? `互動：${roomInteractItems[0].label || ''}`
        : `互動 (${roomInteractItems.length} 個對象)`;
    interactButton.hidden = false;
}

// 目前清單中名稱為 label 的 NPC / 玩家的指令;同名的有多個時優先選指令完全相同的那個
// (同名 NPC 有一隻死亡後,剩下那隻的 "2.orc" 會變成 "orc",要用最新的指令)
function findCurrentActions(label, previousActions) {
    const candidates = roomInteractItems.filter(item => item.actions && item.label === label);
    if (!candidates.length) return null;
    const previous = JSON.stringify(previousActions || []);
    return (candidates.find(item => JSON.stringify(item.actions) === previous) || candidates[0]).actions;
}

function refreshOpenActionMenu() {
    if (actionMenu.hidden || !actionMenuAnchor?.view) return;
    const { owner, getRect, preferAbove, view } = actionMenuAnchor;
    const options = { preferAbove, animate: false };
    if (view.type === 'kill') {
        openQuickKillMenu(options);
        return;
    }
    if (view.type === 'list') {
        if (roomInteractItems.length) openInteractListMenu(options);
        else hideActionMenu();
        return;
    }
    const actions = findCurrentActions(view.label, view.actions);
    if (actions) openEntityMenu(owner, getRect, view.label, actions, { ...options, fromList: view.fromList });
    else if (view.fromList && roomInteractItems.length) openInteractListMenu(options);
    else hideActionMenu();
}

// ===== 羊皮卷軸選單 (actionMenu) =====
// 選單項目前的線條圖示 (固定字串,依指令動詞挑選;不使用 emoji)
const ACTION_MENU_ICONS = {
    look: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    kill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/></svg>',
    interact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.6 5.6 1.9-5.6 1.9L12 18l-1.9-5.6-5.6-1.9 5.6-1.9z"/><path d="M19 17v4M17 19h4"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>',
    more: '<svg class="scroll-menu-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>'
};

// item 四種:{ label, cmd } 送出指令;{ label, actions } 進入子選單;{ label, onSelect } 選單內的動作 (返回);
//          { label, note: true } 不可點的說明文字
function buildActionMenuItem(item) {
    if (item.note) {
        const note = document.createElement('div');
        note.className = 'scroll-menu-note';
        setRichText(note, item.label);
        return note;
    }
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'scroll-menu-item';
    el.setAttribute('role', 'menuitem');
    let icon;
    if (item.cmd) {
        const verb = String(item.cmd).split(' ')[0];
        el.classList.add('item-link');
        el.dataset.cmd = item.cmd;
        el.dataset.silent = 'true';
        if (verb === 'kill') el.classList.add('is-danger');
        icon = ACTION_MENU_ICONS[verb] || ACTION_MENU_ICONS.interact;
    } else if (item.actions) {
        el.setAttribute('aria-haspopup', 'menu');
        el.addEventListener('click', () => openActionSubMenu(item));
        icon = ACTION_MENU_ICONS.target;
    } else {
        el.classList.add('is-back');
        el.addEventListener('click', item.onSelect);
        icon = ACTION_MENU_ICONS.back;
    }
    el.insertAdjacentHTML('afterbegin', icon);
    const label = document.createElement('span');
    setRichText(label, item.label || item.cmd || '');
    el.append(label);
    if (item.actions) el.insertAdjacentHTML('beforeend', ACTION_MENU_ICONS.more);
    el.title = label.textContent;
    return el;
}

const getInteractButtonRect = () => interactButton.getBoundingClientRect();

// [互動] 按鈕的清單 (NPC、玩家、裝飾物)
function openInteractListMenu({ preferAbove = true, animate = true } = {}) {
    openActionMenu(interactButton, getInteractButtonRect, '互動', roomInteractItems,
        { preferAbove, animate, view: { type: 'list' } });
}

// 某個 NPC / 玩家的選單;從清單進入時 (fromList) 最後附「返回」
function openEntityMenu(owner, getRect, label, actions, { preferAbove = false, animate = true, fromList = false } = {}) {
    const items = fromList
        ? [...actions, { label: '返回', onSelect: () => openInteractListMenu({ preferAbove }) }]
        : actions;
    openActionMenu(owner, getRect, label, items,
        { preferAbove, animate, view: { type: 'entity', label, actions, fromList } });
}

// 從清單進入某個 NPC / 玩家的子選單
function openActionSubMenu(item) {
    if (!actionMenuAnchor) return;
    const { owner, getRect, preferAbove } = actionMenuAnchor;
    openEntityMenu(owner, getRect, item.label, item.actions, { preferAbove, fromList: true });
}

// owner: 開啟選單的元素;getAnchorRect: 回傳選單要貼齊的位置;items: 見 buildActionMenuItem
// view: 目前顯示的內容 (清單 / 某個對象),房內異動時 refreshOpenActionMenu 依此重畫
function openActionMenu(owner, getAnchorRect, title, items, { preferAbove = false, animate = true, view = null } = {}) {
    const scrollTop = actionMenuBody.scrollTop;
    setRichText(actionMenuTitle, title || '');
    actionMenuTitle.hidden = !title;
    actionMenuBody.replaceChildren(...items.map(buildActionMenuItem));
    // 刷新時保留捲動位置,不重播展開動畫
    actionMenuBody.scrollTop = animate ? 0 : scrollTop;
    actionMenuOwner = owner;
    actionMenuAnchor = { owner, getRect: getAnchorRect, preferAbove, view };
    if (animate) {
        actionMenu.hidden = true;
        void actionMenu.offsetWidth;
    }
    actionMenu.hidden = false;
    positionActionMenu();
}

function hideActionMenu() {
    actionMenu.hidden = true;
    actionMenuBody.replaceChildren();
    actionMenuOwner = null;
    actionMenuAnchor = null;
}

// 水平置中對齊錨點;垂直依 preferAbove 放上方或下方,空間不夠時改放另一側;都限制在視窗內 (捲軸木軸凸出 9px)
function positionActionMenu() {
    if (actionMenu.hidden || !actionMenuAnchor) return;
    const rect = actionMenuAnchor.getRect();
    const menuW = actionMenu.offsetWidth;
    const menuH = actionMenu.offsetHeight;
    const margin = 12;
    const gap = 10;
    // 快捷列 ([互動]、攻擊) 開的選單:貼在整個快捷列的左側、下緣對齊按鈕往上長,不蓋住快捷列的其他按鈕
    // (快捷列的圖層在選單之上,蓋住的話按鈕會壓在選單文字上);左側放不下時改放在整個快捷列的上方或下方
    // 手機版的攻擊在底部的快捷鍵 (hotbar.js),不在快捷列裡:照一般按鈕開在它的上方
    const owner = actionMenuAnchor.owner;
    const barRect = isQuickBarMenuOwner(owner) && quickBar.contains(owner) ? quickBar.getBoundingClientRect() : null;
    if (barRect && barRect.left - gap - menuW >= margin) {
        const sideTop = Math.min(Math.max(margin, rect.bottom - menuH), window.innerHeight - menuH - margin);
        actionMenu.style.left = `${barRect.left - gap - menuW}px`;
        actionMenu.style.top = `${Math.max(margin, sideTop)}px`;
        return;
    }
    const left = Math.min(Math.max(margin, rect.left + rect.width / 2 - menuW / 2), window.innerWidth - menuW - margin);
    const aboveTop = (barRect || rect).top - menuH - gap;
    const belowTop = (barRect || rect).bottom + gap;
    const fitsAbove = aboveTop >= margin;
    const fitsBelow = belowTop + menuH <= window.innerHeight - margin;
    let top = actionMenuAnchor.preferAbove
        ? (fitsAbove || !fitsBelow ? aboveTop : belowTop)
        : (fitsBelow || !fitsAbove ? belowTop : aboveTop);
    top = Math.min(Math.max(margin, top), window.innerHeight - menuH - margin);
    actionMenu.style.left = `${Math.max(margin, left)}px`;
    actionMenu.style.top = `${Math.max(margin, top)}px`;
}
window.addEventListener('resize', positionActionMenu);

// [互動] 按鈕沒有 data-cmd 時 (多個對象,或唯一的對象是 NPC/玩家),點擊切換選單
interactButton.addEventListener('click', () => {
    if (interactButton.dataset.cmd) return; // 單一裝飾物:交給 document 的指令連結處理
    if (!actionMenu.hidden && actionMenuOwner === interactButton) {
        hideActionMenu();
        return;
    }
    const only = roomInteractItems.length === 1 ? roomInteractItems[0] : null;
    if (only?.actions) openEntityMenu(interactButton, getInteractButtonRect, only.label, only.actions, { preferAbove: true });
    else openInteractListMenu();
});

// 手機版走進商人 / 鐵匠的房間:伺服器不直接開商店 / 維修畫面,改送 { type: 'interactFocus', cmd: 'buy' | 'repair' },
// 這裡打開 [互動] 按鈕上選單有這個指令的 NPC 的選單 (房內有其他對象時附「返回」回到清單);找不到就不動作
function focusRoomInteract(data) {
    if (quickBar.hidden || interactButton.hidden || typeof data?.cmd !== 'string') return;
    const item = roomInteractItems.find(entry => entry.actions?.some(action => action.cmd === data.cmd));
    if (!item) return;
    openEntityMenu(interactButton, getInteractButtonRect, item.label, item.actions,
        { preferAbove: true, fromList: roomInteractItems.length > 1 });
}

// 快捷列的「攻擊」:直接攻擊房內第一個可攻擊的對象 ([互動] 清單中第一個有 kill 指令的 NPC),不跳出選單;
// 沒有對象時顯示說明 (房內有怪物進來時說明自動收起)
function getFirstKillCmd() {
    for (const item of roomInteractItems) {
        const kill = item.actions?.find(action => action.cmd.split(' ')[0] === 'kill');
        if (kill) return kill.cmd;
    }
    return null;
}
const getQuickKillRect = () => quickKillButton.getBoundingClientRect();
function openQuickKillMenu({ preferAbove = true, animate = true } = {}) {
    if (getFirstKillCmd()) {
        hideActionMenu();
        return;
    }
    openActionMenu(quickKillButton, getQuickKillRect, '攻擊', [{ label: '這裡沒有可以攻擊的對象', note: true }],
        { preferAbove, animate, view: { type: 'kill' } });
}
quickKillButton.addEventListener('click', () => {
    if (!actionMenu.hidden && actionMenuOwner === quickKillButton) {
        hideActionMenu();
        return;
    }
    const cmd = getFirstKillCmd();
    if (cmd) sendMessage(cmd, { silent: true });
    else openQuickKillMenu();
});

// look 房間時 NPC / 其他玩家行尾的 [互動] (.entity-link):點擊跳出卷軸選單 (NPC:查看/攻擊;玩家:查看)
document.addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest('.entity-link') : null;
    if (!link) return;
    // 拖曳選取文字時不開選單
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    if (!actionMenu.hidden && actionMenuOwner === link) {
        hideActionMenu();
        return;
    }
    let actions;
    try {
        actions = JSON.parse(link.dataset.actions || '[]');
    } catch {
        return;
    }
    actions = Array.isArray(actions) ? actions.filter(isValidActionCmd) : [];
    if (!actions.length) return;
    const title = link.dataset.title;
    const getRect = () => link.getBoundingClientRect();
    // 舊訊息裡的連結:以房間目前的清單為準 (NPC 死亡後編號會變);對象已不在房間時不送舊指令,避免打到別的目標
    const current = findCurrentActions(title, actions);
    if (current) openEntityMenu(link, getRect, title, current);
    else openActionMenu(link, getRect, title, [{ label: '已不在這裡', note: true }]);
});

// 點送出指令的選單項目 (指令由 document 的指令連結處理送出) 或點選單以外的地方時收起;開啟選單的元素自己處理切換
// 用 composedPath (事件發生當下的路徑):子選單 / 返回會先替換選單內容,這時 target 已離開 DOM,closest 找不到選單
document.addEventListener('click', event => {
    if (actionMenu.hidden) return;
    const path = event.composedPath().filter(node => node instanceof Element);
    const opener = path.find(el => el.id === 'interactButton' || el.id === 'quickKill' || el.classList.contains('entity-link'));
    if (opener && (opener === actionMenuOwner || opener.classList.contains('entity-link'))) return;
    if (path.includes(actionMenu) && !path.some(el => el.classList.contains('scroll-menu-item') && el.dataset.cmd)) return;
    // 等 document 的指令連結處理讀完 data-cmd 再清空選單
    setTimeout(hideActionMenu, 0);
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !actionMenu.hidden) hideActionMenu();
});

// 名稱 + 生命百分比,例如「哥布林 (35%)」
function setNameAndHp(nameId, hpId, name, hp) {
    setRichText($(nameId), name || ''); // 名字可能帶顏色 (玩家的名字顏色、稀有怪的前綴)
    $(hpId).textContent = name && hp?.max > 0 ? `(${Math.round(hp.current / hp.max * 100)}%)` : '';
}

// 玩家名稱 / 血量保留 1.2 倍寬度,讓上方同時出現的 DOT、HOT 都留在玩家區內,不會像是目標的資訊
const SELF_NAME_WIDTH_RATIO = 1.2;
function reserveSelfNameWidth() {
    for (const id of ['targetTargetName', 'targetTargetHp']) {
        const el = $(id);
        el.style.minWidth = '';
        const width = el.getBoundingClientRect().width;
        if (width > 0) el.style.minWidth = `${Math.ceil(width * SELF_NAME_WIDTH_RATIO)}px`;
    }
}

const EMPTY_STATUS = {
    hp: { current: 0, max: 0 }, mana: { current: 0, max: 0 }, move: { current: 0, max: 0 },
    status: {}, target: {}, combat: {}, attributes: {}
};

// 是否在戰鬥中 (status.fighting):快捷鍵 (hotbar.js) 的鍵盤 1~7 只在戰鬥中有效
let playerInCombat = false;
// 新手階段 (伺服器狀態的 newbie:在新手村或未滿 6 級):快捷列不顯示社交、活動 (指令照樣可以打)
const NEWBIE_HIDDEN_PANELS = ['social', 'activity'];
function applyNewbieQuickBar(newbie) {
    for (const panel of NEWBIE_HIDDEN_PANELS) {
        const button = quickBarItems.querySelector(`[data-panel="${panel}"]`);
        if (button) button.hidden = newbie === true;
    }
}

// 法力格切換成鬥氣 (格鬥家):圖示、文字、資源條顏色 (.status-mana.is-chi)
//   沒穿整套聖衣時伺服器帶 chi.inactive:資源條變灰 (.is-chi-off)、文字加「未啟用」、滑鼠移上去看說明
let chiSlotState = '';
function applyChiSlot(chi) {
    const state = !chi ? '' : chi.inactive ? 'off' : 'on';
    if (state === chiSlotState) return;
    chiSlotState = state;
    const slot = document.querySelector('.status-mana');
    slot.classList.toggle('is-chi', Boolean(chi));
    slot.classList.toggle('is-chi-off', state === 'off');
    slot.title = state === 'off' ? '鬥氣未啟用：穿上整套聖衣 (胸部與護腕) 才會累積鬥氣' : '';
    $('manaIcon').className = `fas ${chi ? 'fa-fist-raised' : 'fa-magic'} status-icon`;
    $('manaLabelText').textContent = state === 'off' ? '鬥氣(未啟用)：' : chi ? '鬥氣：' : '法力：';
}

function updateStatus(data) {
    applyNewbieQuickBar(data.newbie);
    playerInCombat = data.fighting === true;
    syncCombatMini(data);
    EFFECT_KEYS.forEach(key => {
        document.querySelector(`.status-effect.${key}`).classList.toggle('active', !!data.status?.[key]);
    });

    const { targetName, targetHp } = data.target || {};
    setNameAndHp('targetName', 'targetHp', targetName, targetHp);
    // 左側固定顯示玩家自己的名稱與生命比例
    setNameAndHp('targetTargetName', 'targetTargetHp', data.playerName || '我', data.hp);
    reserveSelfNameWidth();
    // 沒有目標時隱藏箭頭
    document.querySelector('#targetInfoBar .target-arrow-icon').style.visibility = targetName ? 'visible' : 'hidden';

    applyChiSlot(data.chi);
    for (const [key, id] of [['hp', 'Hp'], ['mana', 'Mana'], ['move', 'Move']]) {
        // 格鬥家:法力那一格顯示鬥氣 (伺服器送 chi,不用 mana)
        const { current, max } = key === 'mana' && data.chi ? data.chi : data[key];
        $(`current${id}`).textContent = String(current);
        $(`max${id}`).textContent = String(max);
        document.querySelector(`.status-${key} .progress-bar`).style.width = `${max > 0 ? current / max * 100 : 0}%`;
    }

    const combat = data.combat || {};
    const attributes = data.attributes || {};
    const values = {
        level: data.level, gold: data.gold, armor: combat.armor, damroll: combat.damroll, hitRate: combat.hitRate,
        str: attributes.str, int: attributes.int, dex: attributes.dex, wis: attributes.wis, con: attributes.con
    };
    for (const [id, value] of Object.entries(values)) $(id).textContent = String(value || 0);
    $('thirsty').textContent = `${data.thirsty || 0}%`;
    $('hungry').textContent = `${data.hungry || 0}%`;
}

// 依行對應指令,把該行包成可點擊文字(cmds[i] 為空則不處理)
function linkifyLines(html, cmds) {
    if (!Array.isArray(cmds) || !cmds.length) return html;
    return html.split('\n').map((line, i) => {
        const cmd = cmds[i];
        if (!cmd || !line) return line;
        return `<span class="item-link" data-cmd="${cmd.replace(/"/g, '&quot;')}">${line}</span>`;
    }).join('\n');
}

function updateEqInv(data) {
    // 裝備每行前面的耐久度 (例如 85/100) 不顯示
    $('equipmentList').innerHTML = data.eq
        ? linkifyLines(data.eq.replace(/(^|\n)(?:<span\b[^>]*>)?(?:\d+\/\d+|---\/---)(?:<\/span>)?[ \t]*/gi, '$1'), data.eqCmds)
        : '無裝備';
    $('inventoryList').innerHTML = data.inv ? linkifyLines(data.inv, data.invCmds) : '無物品';
}

// 設定項目由伺服器的 profile.configOptions 提供 (定義在 src/constant/player_config.js),前端不另外維護清單;
// 依 group 放進設定面板對應的分群 (.config-toggles[data-config-group],沒有或不認得的 group 放在「遊戲訊息顯示」);清單內容變了才重建勾選框
const configToggleGroups = Object.fromEntries([...document.querySelectorAll('#settingsPanel .config-toggles[data-config-group]')]
    .map(el => [el.dataset.configGroup, el]));
const DEFAULT_CONFIG_GROUP = 'info';
const CONFIG_LABEL_WIDE_CHARS = 7;
const configToggleInputs = () => document.querySelectorAll('#settingsPanel .config-toggles input[data-config-key]');
let configOptionsSignature = '';
function renderConfigToggles(options) {
    if (!Array.isArray(options)) return;
    const signature = JSON.stringify(options);
    if (signature === configOptionsSignature) return;
    configOptionsSignature = signature;
    Object.values(configToggleGroups).forEach(el => el.replaceChildren());
    for (const { id, key, label, group, textModeOff } of options) {
        if (!Number.isInteger(id) || typeof key !== 'string' || typeof label !== 'string') continue;
        const row = document.createElement('label');
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'form-check-input m-0' });
        box.dataset.configKey = key;
        if (textModeOff) box.dataset.textModeOff = '1';
        box.addEventListener('change', () => sendMessage(`config ${box.checked ? '+' : '-'} ${id}`));
        row.append(box, label);
        // 名稱超過 7 個字 (例如「檢視其他玩家的普通攻擊」) 佔兩格,三欄裡不會折成兩行
        row.classList.toggle('is-wide', label.length > CONFIG_LABEL_WIDE_CHARS);
        (configToggleGroups[group] || configToggleGroups[DEFAULT_CONFIG_GROUP]).append(row);
    }
}

// 純文字模式 (config 15,isTextMode 宣告在設定那裡):不顯示任何圖形畫面,這些類型的伺服器訊息直接丟掉;快捷列的面板按鈕改送文字指令
const UI_PANEL_TYPES = new Set(['bulletin', 'shop', 'quest', 'casino', 'slot', 'heroAttr', 'adventurerGuild', 'areaMap',
    'train', 'spell', 'title', 'who', 'hotbar', 'interactFocus', 'scorePanel', 'currency', 'reputation', 'riddle', 'activity', 'guide', 'welcome', 'auction', 'snoop', 'tower', 'home']);
// 伺服器的結構化訊息依 type 交給對應的處理函式;純文字模式下畫面類訊息一律不處理 (伺服器同時會送文字訊息)
function dispatchServerMessage(data) {
    if (isTextMode && UI_PANEL_TYPES.has(data?.type)) return;
    MESSAGE_HANDLERS[data?.type]?.(data);
}
function closeAllUiPanels() {
    closeBulletinPanel();
    Object.keys(GP_PANELS).forEach(name => gpClosePanel(name));
    closeAdventurerGuildPanel();
    closeHeroAttrPanel();
    closeAreaMap();
    closeSlotPanel();
    closeCasinoPanel();
    if (typeof hideTowerHud === 'function') hideTowerHud();
    // 監看 / 觀戰的小視窗 (snoop.js)
    if (typeof closeAllSnoopWindows === 'function') closeAllSnoopWindows();
}
function setTextMode(enabled) {
    if (enabled && !isTextMode) closeAllUiPanels();
    isTextMode = enabled;
    // 純文字模式開啟時強制取消「開啟快捷鍵」(並存檔);關閉時恢復勾選框可用
    const hadWebHotbar = currentSettings.webHotbar;
    applyWebHotbar(currentSettings.webHotbar);
    if (hadWebHotbar && !currentSettings.webHotbar) queueSettingsSave();
    if (typeof refreshHotbarVisible === 'function') refreshHotbarVisible();
    if (typeof refreshGuideVisible === 'function') refreshGuideVisible();
}

function updateProfile(p) {
    setSettingsLoggedIn(p.loggedIn === true);
    setQuickBarVisible(p.loggedIn === true);
    if (!p.loggedIn) {
        session = null;
        isTextMode = false; // 登出:下一個角色的設定由它的 profile 決定
        applyWebHotbar(currentSettings.webHotbar);
        combatMiniSetting = null;
        setCombatMiniEnabled(false);
        $('combatLockHint').hidden = true;
        return;
    }
    updateNameEdit(p);
    if (document.activeElement !== $('mailInput')) $('mailInput').value = p.mail || '';
    $('mailStatus').textContent = p.mailVerified ? '已驗證' : p.mail ? '未驗證' : '未設定';
    // 信箱已驗證:信箱列與驗證列都不再顯示;還沒設定信箱時先不顯示驗證碼欄
    $('mailRow').hidden = p.mailVerified === true;
    $('mailBonusHint').hidden = p.mailVerified === true;
    $('verifyRow').hidden = p.mailVerified || !p.mail;
    // 已經寄過驗證碼:按鈕改成「再次發送」(伺服器的訊息會說明還要等多久)
    $('sendVerifyMailButton').textContent = p.mailCodeSent ? '再次發送' : '發送驗證信';
    // 修改密碼:信箱驗證後才能用 (驗證碼寄到信箱)
    $('passwordChangeSection').hidden = !p.mailVerified;
    profileName = p.name || '';
    setTextMode(p.config?.textMode === 1);
    // 戰鬥極簡模式:依設定 (沒設定過視為啟用,手機與網頁版相同);純文字模式不使用
    combatMiniSetting = { config: (p.config?.combatMini ?? 1) === 1, textMode: p.config?.textMode === 1 };
    refreshCombatMiniEnabled();
    renderConfigToggles(p.configOptions);
    configToggleInputs().forEach(box => {
        box.checked = !!p.config?.[box.dataset.configKey];
        // 經典MUD模式下強制關閉的設定 (player_config.js textModeOff,例如簡化戰鬥):停用勾選框
        const locked = isTextMode && box.dataset.textModeOff === '1';
        box.disabled = locked;
        if (locked) box.checked = false;
        box.parentElement.title = locked ? '經典MUD模式下無法使用' : '';
    });
    $('combatLockHint').hidden = !(isTextMode && document.querySelector('#settingsPanel .config-toggles input[data-text-mode-off]'));
}

// 送出輸入框內容後清空,有值才執行 command(value)
function submitInput(input, command) {
    const value = input.value.trim();
    if (!value) return;
    sendMessage(command(value));
    input.value = '';
}
// ===== 修改名稱 (設定 → 角色):小視窗輸入帶顏色標記的中文名,例如 {紅}瑪{黃}爾{綠}斯 =====
// 點顏色按鈕在游標位置插入 {色名};預覽即時顯示。送出 { nameColor: { action: 'set', text } },
// 伺服器 (src/service/player/nameColor.js) 用同樣的規則驗證、收費 (有顏色且改變時),回覆文字訊息並送新的 profile
const nameEdit = { tagged: '', name: '', palette: [], defaultTag: '預設', price: 0, coloredName: '' };
const CN_NAME_PATTERN = /^[一-龥A-Za-z0-9]{1,8}$/; // 與 src/util/str_util.js 的 validateCnName 相同

function updateNameEdit(p) {
    const data = p.nameColor || {};
    Object.assign(nameEdit, {
        tagged: data.tagged ?? p.cnName ?? '', name: p.name || '', palette: data.palette || [],
        defaultTag: data.defaultTag || '預設', price: data.price || 0
    });
    const parsed = parseNameTags(nameEdit.tagged);
    setRichText($('cnNameDisplay'), parsed.error ? (p.cnName || '') : parsed.html);
}

// 與伺服器 parseTagged 相同:每個 {色名} 之後到下一個標記的字套用該顏色,{預設} 恢復預設
function parseNameTags(text) {
    const source = String(text ?? '').trim();
    const segments = [];
    let current = null;
    let last = 0;
    const take = part => { if (part) segments.push({ text: part, color: current }); };
    for (const match of source.matchAll(/\{([^{}]*)\}/g)) {
        take(source.slice(last, match.index));
        const name = match[1].trim();
        if (name === nameEdit.defaultTag) current = null;
        else {
            current = nameEdit.palette.find(c => c.name === name) || null;
            if (!current) return { error: `{${name}} 不是可用的顏色` };
        }
        last = match.index + match[0].length;
    }
    take(source.slice(last));
    const plain = segments.map(s => s.text).join('');
    if (!CN_NAME_PATTERN.test(plain)) return { error: '中文名稱需為 1~8 個中英文或數字，不可含空白或符號' };
    const colorKeys = segments.flatMap(s => [...s.text].map(() => s.color?.key || null));
    const html = segments.map(s => s.color ? `<span class="${s.color.cls}">${s.text}</span>` : s.text).join('');
    return { plain, colorKeys, colored: colorKeys.some(Boolean), html };
}

function renderNameEdit() {
    const input = $('nameEditInput');
    const parsed = parseNameTags(input.value);
    const current = parseNameTags(nameEdit.tagged);
    const preview = $('nameEditPreview');
    const hint = $('nameEditHint');
    const submit = $('nameEditSubmit');
    if (parsed.error) {
        preview.replaceChildren();
        hint.textContent = parsed.error;
        hint.classList.add('is-error');
        submit.disabled = true;
        submit.textContent = '送出';
        return;
    }
    setRichText(preview, `${parsed.html}(${nameEdit.name})`);
    hint.classList.remove('is-error');
    const changed = current.error || parsed.plain !== current.plain || JSON.stringify(parsed.colorKeys) !== JSON.stringify(current.colorKeys);
    submit.disabled = !changed;
    submit.textContent = changed && parsed.colored ? `送出 (${gpFormat(nameEdit.price)} 金幣)` : '送出';
    hint.textContent = !changed ? '名稱沒有改變'
        : parsed.colored ? `名字帶顏色，送出後花費 ${gpFormat(nameEdit.price)} 金幣`
            : '沒有顏色，免費';
}

function openNameEdit() {
    const input = $('nameEditInput');
    input.value = nameEdit.tagged;
    $('nameEditColors').replaceChildren(
        ...[{ name: nameEdit.defaultTag, cls: '' }, ...nameEdit.palette].map(color => {
            const button = gpEl('button', `name-edit-color ${color.cls}`.trim(), color.name);
            button.type = 'button';
            button.title = `在游標位置插入 {${color.name}}`;
            // 按下時不搶走輸入框的焦點,游標位置保留
            button.addEventListener('pointerdown', event => event.preventDefault());
            button.addEventListener('click', () => {
                const start = input.selectionStart ?? input.value.length;
                const end = input.selectionEnd ?? start;
                input.setRangeText(`{${color.name}}`, start, end, 'end');
                input.focus();
                renderNameEdit();
            });
            return button;
        }));
    $('nameEditDialog').hidden = false;
    renderNameEdit();
    input.focus();
    input.setSelectionRange(0, 0);
}

function closeNameEdit() {
    $('nameEditDialog').hidden = true;
}

$('nameEditButton').addEventListener('click', openNameEdit);
$('nameEditCancel').addEventListener('click', closeNameEdit);
$('nameEditInput').addEventListener('input', renderNameEdit);
$('nameEditDialog').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeNameEdit();
    } else if (event.key === 'Enter' && event.target.id === 'nameEditInput' && !$('nameEditSubmit').disabled) {
        event.preventDefault();
        $('nameEditSubmit').click();
    }
});
$('nameEditSubmit').addEventListener('click', () => {
    if (gpSend('nameColor', { action: 'set', text: $('nameEditInput').value })) closeNameEdit();
});
// 送出輸入框的信箱 (伺服器設定 / 更改信箱後寄出驗證信);輸入框空白時沿用已登記的信箱
const sendVerifyMail = () => {
    const mail = $('mailInput').value.trim();
    sendMessage(mail ? `config mail ${mail}` : 'config mail send');
};
$('sendVerifyMailButton').addEventListener('click', sendVerifyMail);
$('mailInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        sendVerifyMail();
    }
});
const submitVerifyCode = () => submitInput($('verifyCodeInput'), code => `config mail ${code}`);
$('submitVerifyCodeButton').addEventListener('click', submitVerifyCode);
$('verifyCodeInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        submitVerifyCode();
    }
});
// ===== 修改密碼 (冒險者設定) =====
// 1. 輸入新密碼 → { account: { action: 'requestPasswordChange' } },伺服器寄 6 位數驗證碼
// 2. 輸入驗證碼 → { account: { action: 'confirmPasswordChange' } }
// 伺服器回 { type: 'account', action: 'passwordChange', ok, stage: 'codeSent' | 'done', field, message }
// 走結構化訊息 (sendAccount):密碼不經過輸入框,不會顯示在畫面上或進指令歷史
let profileName = '';
let pendingNewPassword = null; // 驗證成功後,有「記住我」的話更新自動登入的密碼
function sendAccount(payload) {
    if (!isOpen()) return false;
    ws.send(JSON.stringify({ account: payload, view: getClientView() }));
    resetInactivityTimer();
    return true;
}
function setPasswordChangeStatus(message, state) {
    const status = $('passwordChangeStatus');
    status.textContent = message || '';
    status.classList.toggle('is-error', state === 'error');
    status.classList.toggle('is-ok', state === 'ok');
}
const PASSWORD_RULE = /^[A-Za-z0-9!@#$%^&*()_+={}[\]:<>.?/~`-]{5,20}$/;
$('requestPasswordChangeButton').addEventListener('click', () => {
    const newPassword = $('newPasswordInput').value;
    const confirmPassword = $('confirmPasswordInput').value;
    if (!PASSWORD_RULE.test(newPassword)) return setPasswordChangeStatus('新密碼需為 5~20 個英文、數字或符號 (不可含逗號與空白)', 'error');
    if (newPassword !== confirmPassword) return setPasswordChangeStatus('兩次輸入的新密碼不一樣', 'error');
    if (!sendAccount({ action: 'requestPasswordChange', newPassword, confirmPassword })) return setPasswordChangeStatus('尚未連線', 'error');
    pendingNewPassword = newPassword;
    setPasswordChangeStatus('寄送中…');
});
const confirmPasswordChange = () => {
    const code = $('passwordChangeCodeInput').value.trim();
    if (!/^\d{6}$/.test(code)) return setPasswordChangeStatus('請輸入信中的 6 位數驗證碼', 'error');
    if (!sendAccount({ action: 'confirmPasswordChange', code })) return setPasswordChangeStatus('尚未連線', 'error');
    setPasswordChangeStatus('驗證中…');
};
$('confirmPasswordChangeButton').addEventListener('click', confirmPasswordChange);
$('passwordChangeCodeInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        confirmPasswordChange();
    }
});
function updateAccount(data) {
    if (data.action !== 'passwordChange') return;
    setPasswordChangeStatus(data.message, data.ok ? 'ok' : 'error');
    if (data.ok && data.stage === 'codeSent') {
        $('passwordChangeCodeInput').focus();
    } else if (data.ok && data.stage === 'done') {
        // 有記住這個帳號的話,自動登入改用新密碼,下次才不會登入失敗
        if (pendingNewPassword && currentSettings.account && currentSettings.account === profileName.toLowerCase()) {
            saveCredentials(currentSettings.account, pendingNewPassword);
        }
        pendingNewPassword = null;
        for (const id of ['newPasswordInput', 'confirmPasswordInput', 'passwordChangeCodeInput']) $(id).value = '';
    } else if (data.field === 'code') {
        $('passwordChangeCodeInput').select();
    }
}

$('deleteCharacterButton').addEventListener('click', () => {
    if (confirm('確定要永久刪除這個角色嗎？此動作無法復原。')) sendMessage('config deletenow');
});
const redeemCodeInput = $('redeemCodeInput');
const submitRedeemCode = () => submitInput(redeemCodeInput, code => `activity redeem ${code}`);
$('redeemCodeButton').addEventListener('click', submitRedeemCode);
redeemCodeInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        submitRedeemCode();
    }
});

// ===== 連線 =====
function appendOutput(html) {
    outputDiv.insertAdjacentHTML('beforeend', html);
    trimOutput();
    scrollOutputToBottom();
}

// 只保留最後 MAX_OUTPUT_LINES 行。不自動置底時 (手機鎖頭打開,玩家在看舊訊息):移掉最上面的舊訊息後把捲動位置補回,
// 正在看的內容不會往上跳 (Safari 沒有 scroll anchoring;瀏覽器已自動補過時 scrollTop 會變,就不再補)
function trimOutput() {
    if (outputDiv.childNodes.length <= MAX_OUTPUT_LINES) return;
    const keepView = !shouldAutoScrollOutput();
    const top = outputDiv.scrollTop;
    const height = outputDiv.scrollHeight;
    while (outputDiv.childNodes.length > MAX_OUTPUT_LINES) outputDiv.firstChild.remove();
    if (keepView && outputDiv.scrollTop === top) outputDiv.scrollTop = Math.max(0, top - (height - outputDiv.scrollHeight));
}

// server 通知目前是否在輸入密碼 (登入 / 建立角色)
function setPasswordInputMode(enabled) {
    isPasswordInput = enabled;
    inputBox.type = enabled ? 'password' : 'text';
    inputBox.setAttribute('autocomplete', enabled ? 'current-password' : 'off');
    if (enabled) inputBox.value = '';
}

const MESSAGE_HANDLERS = {
    status: updateStatus,
    // 右側面板的物品 / 裝備清單,以及行囊面板 (gamepanels.js)
    eqinv: data => { updateEqInv(data); updateInventoryPanel(data); },
    chat: updateChat,
    mode: data => { inputMode = data.mode || null; },
    session: data => { session = data?.token ? { name: data.name, token: data.token } : null; },
    // 地圖在 layout-web.js:呼叫時才查找,game.js 本身不依賴載入順序
    map: data => updateMap(data),
    profile: updateProfile,
    dot: showDotFloat,
    hot: showHotFloat,
    combatHit: showCombatHit,
    passwordInput: data => setPasswordInputMode(data.enabled === true),
    bossEvent: updateBossEvent,
    roomInteract: updateRoomInteract,
    interactFocus: focusRoomInteract,
    account: updateAccount,
    // 轉輪機 / 賭桌在 casino.js:呼叫時才查找,game.js 本身不依賴載入順序
    slot: data => updateSlot(data),
    casino: data => updateCasino(data),
    // 英雄額外屬性點數的分配畫面在 hero.js
    heroAttr: data => updateHeroAttrPanel(data),
    // 冒險者商會 (寄物櫃、背包擴充) 在 adventurerguild.js
    adventurerGuild: data => updateAdventurerGuildPanel(data),
    // 留言板看板在 bulletin.js
    bulletin: data => updateBulletinPanel(data),
    // 商店 / 維修與任務日誌在 gamepanels.js
    shop: data => updateShopPanel(data),
    quest: data => updateQuestPanel(data),
    // 技能學習、技能、稱號、線上名單在 charpanels.js
    train: data => updateTrainPanel(data),
    spell: data => updateSpellPanel(data),
    title: data => updateTitlePanel(data),
    who: data => updateWhoPanel(data),
    scorePanel: data => updateStatusPanel(data),
    // 貨幣兌換 (快捷列「貨幣」) 在 charpanels.js
    currency: data => updateCurrencyPanel(data),
    auction: data => updateAuctionPanel(data),
    reputation: data => updateReputationPanel(data),
    // 吟遊詩人的謎題 (charpanels.js)
    riddle: data => updateRiddlePanel(data),
    activity: data => updateActivityPanel(data),
    // 無盡之塔的面板與戰況條在 tower.js
    tower: data => updateTowerPanel(data),
    // 我的家在 home.js
    home: data => updateHomePanel(data),
    // 監看 (wset snoop) / 觀戰 (activity watch) 的小視窗在 snoop.js
    snoop: data => updateSnoopWindow(data),
    guide: data => updateGuide(data),
    welcome: () => openWelcome(),
    // 技能 / 藥水快捷鍵在 hotbar.js
    hotbar: data => updateHotbar(data),
    // 登入 / 創角畫面在 auth.js (自動登入也在那裡,不再比對文字提示)
    auth: data => updateAuth(data),
    // 城鎮地圖 (查看 / 使用地圖物品) 在 areamap.js
    areaMap: data => updateAreaMap(data)
};

// 登入畫面的結構化訊息 (帳密不經過輸入框,不顯示、不記錄歷史)
function sendAuth(payload) {
    if (!isOpen()) return false;
    ws.send(JSON.stringify({ auth: payload, view: getClientView() }));
    resetInactivityTimer();
    return true;
}

function handleTextMessage(text) {
    appendOutput(`<p>${text}</p>`);
}

// ===== 斷線提示與重新連線 =====
// 斷線 (或閒置登出) 時 RECONNECT_MS 後自動重連,畫面正中央顯示倒數與「立即重新連線」按鈕;連上後隱藏
const reconnectNotice = $('reconnectNotice');
const reconnectText = $('reconnectText');
const reconnectNowButton = $('reconnectNowButton');
let reconnectAt = 0;
let reconnectReason = '';
let reconnectTicker = null;

function renderReconnectNotice() {
    const seconds = Math.max(0, Math.ceil((reconnectAt - Date.now()) / 1000));
    if (seconds <= 0) {
        reconnectText.textContent = '正在重新連線…';
        return;
    }
    // 原因與倒數各自不斷行 (手機寬度不夠時在兩段之間換行,不會把「10」和「秒」拆開)
    const part = text => Object.assign(document.createElement('span'), { textContent: text });
    reconnectText.replaceChildren(part(`${reconnectReason}，`), part(`${seconds} 秒後自動重新連線`));
}

function scheduleReconnect(reason = '與伺服器中斷連線') {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, RECONNECT_MS);
    reconnectAt = Date.now() + RECONNECT_MS;
    reconnectReason = reason;
    reconnectNowButton.disabled = false;
    reconnectNotice.hidden = false;
    renderReconnectNotice();
    clearInterval(reconnectTicker);
    reconnectTicker = setInterval(renderReconnectNotice, 1000);
}

function hideReconnectNotice() {
    clearInterval(reconnectTicker);
    reconnectTicker = null;
    reconnectNotice.hidden = true;
}

reconnectNowButton.addEventListener('click', () => {
    // 連線中按鈕先停用;連上會隱藏提示,失敗 (onclose) 會重新開始倒數並恢復按鈕
    clearInterval(reconnectTicker);
    reconnectNowButton.disabled = true;
    reconnectText.textContent = '正在重新連線…';
    connect();
});

function connect() {
    inputMode = null;
    setPasswordInputMode(false);
    clearTimeout(reconnectTimer);
    const socket = new WebSocket(SERVER_URL);
    ws = socket;
    socket.onopen = () => {
        hideReconnectNotice();
        if (resumeState) {
            // 斷線恢復:不顯示歡迎圖,直接用 token 接回角色
            socket.send(JSON.stringify({ auth: { action: 'resume', name: session.name, token: session.token }, view: getClientView() }));
        } else {
            appendWelcomeBanner();
        }
        resetInactivityTimer();
    };

    socket.onmessage = async event => {
        if (socket !== ws) return; // 舊連線的殘留訊息
        const text = String(event.data);

        let data;
        try { data = JSON.parse(text); } catch (e) { data = undefined; }
        if (resumeState && handleResumeMessage(text, data)) return;
        if (data === undefined) {
            await handleTextMessage(text);
        } else {
            dispatchServerMessage(data);
        }
        scrollOutputToBottom();
        resetInactivityTimer();
    };

    socket.onclose = event => {
        // 已被新連線取代的舊 socket:不可影響目前的 ws
        if (socket !== ws) return;
        ws = null;
        // 恢復中的連線也斷了:放棄恢復,照一般斷線處理
        if (resumeState) {
            failResume({ replay: false });
            scheduleReconnect();
            return;
        }
        // 遊戲中連線異常中斷 (沒有收到 close frame):先試著接回角色,畫面維持原樣
        if (session && event.code === 1006) {
            beginResume();
            return;
        }
        session = null;
        inputMode = null;
        appendOutput('<span class="c-red">與伺服器中斷連線。</span>');
        clearTimeout(inactivityTimer);
        resetUI();
        scheduleReconnect();
    };

    socket.onerror = error => {
        console.error('WebSocket 錯誤：', error);
    };
}

function appendWelcomeBanner() {
    // 原本指向不存在的 logo.jpg (404);改用與登入畫面、分享預覽相同的 og-image.jpg,相對路徑本機也看得到
    appendOutput('<p><img class="welcome-banner" src="./assets/images/og-image.jpg" width="1200" height="630" alt="瑪爾斯群英傳：起源 Mars: Origin"></p>');
}

// 斷線恢復:畫面在前景就立刻重新連線,在背景就等回到前景 (visibilitychange)
function beginResume() {
    resumeState = { stash: [] };
    clearTimeout(inactivityTimer);
    if (document.visibilityState === 'visible') connect();
}

// 恢復中收到的訊息:接回成功 / 失敗的回覆,其餘先暫存 (成功就丟掉,失敗再照常顯示)。回傳 true 表示已處理
function handleResumeMessage(text, data) {
    if (data?.type === 'auth' && data.action === 'resumed') {
        resumeState = null;
        appendOutput('<span class="c-yellow">已重新連線。</span>');
        return true;
    }
    if (data?.type === 'auth' && data.action === 'resumeFailed') {
        failResume({ replay: true });
        return true;
    }
    resumeState.stash.push({ text, data });
    return true;
}

// 接不回去 (超過 30 秒、角色已離開遊戲、被其他裝置登入):照一般斷線處理;
// replay:新的連線還開著,把暫存的登入提示與登入畫面照常顯示 (有記住帳密時會自動登入)
function failResume({ replay }) {
    const stash = resumeState?.stash || [];
    resumeState = null;
    session = null;
    inputMode = null;
    appendOutput('<span class="c-red">與伺服器中斷連線。</span>');
    resetUI();
    if (!replay) return;
    appendWelcomeBanner();
    for (const { text, data } of stash) {
        if (data === undefined) handleTextMessage(text);
        else dispatchServerMessage(data);
    }
}

function sendRaw(command) {
    ws.send(JSON.stringify({ command, mode: inputMode, view: getClientView() }));
    resetInactivityTimer();
}

// say / chat / whisper (含縮寫與伺服器接受的前綴,例:sa、.、ch、wh、whis);比對規則見 src/service/command.js
const CHAT_COMMAND_RE = /^(\.|sa|say|ch|cha|chat|wh|whi|whis|whisp|whispe|whisper)$/;
function isChatCommand(message) {
    return CHAT_COMMAND_RE.test(message.split(/\s+/)[0].toLowerCase());
}

// 不帶參數時送出輸入框內容
// silent: true 時不回顯送出的指令文字、也不記錄到指令歷史 (給 [點擊參加] 連結、活動按鈕這類不是玩家手動輸入的指令用)
// 手機版自己輸入的指令 (不含參數) 有對應的畫面時,直接開畫面、不送伺服器 (網頁版與經典 MUD 模式照舊送文字);
// 名稱與別名同 src/command/summary.js,畫面同快捷列的按鈕 (gamepanels.js QUICK_PANEL_OPEN、charpanels.js)
const MOBILE_PANEL_COMMANDS = {
    score: 'score', sc: 'score',
    inventory: 'inventory', i: 'inventory',
    equipment: 'equipment', eq: 'equipment',
    quest: 'quest', q: 'quest',
    spell: 'spell', sp: 'spell',
    who: 'social',
    activity: 'activity',
    title: 'title', ti: 'title'
};
function openPanelForMobileCommand(message) {
    if (!isMobileLayout() || isTextMode || isPasswordInput) return false;
    const panel = MOBILE_PANEL_COMMANDS[message.toLowerCase()];
    if (!panel) return false;
    const open = panel === 'title' ? openTitlePanel : QUICK_PANEL_OPEN[panel];
    if (typeof open !== 'function') return false;
    open();
    return true;
}

function sendMessage(message, { silent = false } = {}) {
    const fromInput = !message;
    if (fromInput) message = inputBox.value.trim();
    if (!message) return;
    if (!isOpen()) {
        appendOutput('<span class="c-red">尚未連線，請稍候重新連線或重新整理頁面。</span>\n');
        return;
    }
    if (fromInput && openPanelForMobileCommand(message)) {
        inputBox.select();
        return;
    }
    sendRaw(message);

    // 密碼輸入:不顯示在 output、不記錄歷史、清空輸入框
    if (isPasswordInput) {
        inputBox.value = '';
        return;
    }

    if (!silent) {
        // 聊天指令的內容會出現在聊天區,不再回顯到 output
        if (!isChatCommand(message)) appendOutput(`<span class="c-yellow">${escapeHtml(message)}</span>\n`);
        if (!commandHistory.includes(message)) {
            commandHistory.unshift(message);
            if (commandHistory.length > MAX_COMMAND_HISTORY) commandHistory.pop();
        }
        currentHistoryIndex = -1;
    }
    if (fromInput) inputBox.select();
}

function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(() => {
        // 超過 300 秒沒有動作:登出並在 10 秒後自動重連
        if (isOpen()) appendOutput('<span class="c-yellow">超過300秒沒有動作，系統已自動登出</span>');
        inputMode = null;
        session = null;
        resumeState = null;
        const old = ws;
        ws = null; // 先清空,避免舊 socket 的 onclose 影響之後的新連線
        if (old) {
            try { old.close(); } catch (e) { /* ignore */ }
        }
        resetUI();
        scheduleReconnect('超過 300 秒沒有動作，已自動登出');
    }, IDLE_LOGOUT_MS);
}

// 玩家中斷時重置 UI
function resetUI() {
    setSettingsLoggedIn(false);
    setQuickBarVisible(false);
    inputBox.value = '';
    updateStatus(EMPTY_STATUS);
    setNameAndHp('targetTargetName', 'targetTargetHp', '', null);
    reserveSelfNameWidth();
    $('equipmentList').innerHTML = '';
    $('inventoryList').innerHTML = '';
    // 斷線期間可能活動已結束,重新連線後由伺服器依目前狀態補送,這裡先清空避免殘留
    activeBossEvents.clear();
    refreshBossEventButton();
    updateRoomInteract({ items: [] });
    closeSlotPanel();
    closeCasinoPanel();
    // 行囊、商店、任務日誌:斷線時關閉 (資料重新連線後再要)
    Object.keys(GP_PANELS).forEach(name => gpClosePanel(name));
}

// ===== 輸入 =====
$('sendButton').addEventListener('click', () => sendMessage());

// 裝備/物品清單的指令連結、活動按鈕與手機方向按鈕;data-silent="true" 的連結/按鈕不回顯送出的指令文字
document.addEventListener('click', event => {
    const target = event.target.closest?.('.item-link, .numpad-btn');
    if (target?.dataset.cmd) sendMessage(target.dataset.cmd, { silent: target.dataset.silent === 'true' });
});

// 關閉面板後把游標移回輸入框:只在有實體鍵盤的裝置這樣做。手機 / 平板 (主要靠觸控、不能懸停)
// 聚焦輸入框會彈出虛擬鍵盤蓋住畫面,所以不聚焦。真的要玩家打字的地方 (例如密語) 直接呼叫 inputBox.focus()
const TOUCH_ONLY_QUERY = window.matchMedia('(hover: none) and (pointer: coarse)');
function restoreInputFocus() {
    if (TOUCH_ONLY_QUERY.matches) return;
    inputBox.focus({ preventScroll: true });
}

// 點擊畫面後,游標自動回到輸入框,不必再用滑鼠點輸入框就能直接打指令
// 不處理的情況: 輸出區(方便選取複製文字,但 .item-link 指令連結除外)、有選取文字、
//              設定面板內部(要打字,但「關閉」「預設」按鈕除外)、其他輸入元件
// 觸控裝置不處理(避免虛擬鍵盤一直彈出),發送按鈕、方向按鈕(numpad)與指令連結例外
(function refocusInputAfterClick() {
    const focusInput = () => {
        if (document.activeElement !== inputBox) inputBox.focus({ preventScroll: true });
    };
    const refocusSoon = () => {
        // 等元件自己的處理(切分頁、重繪地圖、關閉設定)完成後再聚焦;再補一次避免被瀏覽器的按鈕焦點覆蓋
        setTimeout(focusInput, 0);
        requestAnimationFrame(focusInput);
    };
    document.addEventListener('click', event => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        // 沒有 data-cmd 的 (例如多個物件時的 [互動] 按鈕,只負責開選單) 不算指令連結,避免手機彈出鍵盤蓋住選單
        const isCommandLink = !!target.closest('.item-link:not([data-cmd=""])');
        // 鎖頭 (畫面自動置底) 不送指令,不必聚焦輸入框
        const isSend = !!target.closest('#sendButton, .mobile-numpad') && !target.closest('#scrollLockBtn');
        // 舊版 iOS Safari 的 click 沒有 pointerType:改用裝置特性判斷 (只能觸控的裝置視為觸控點擊)
        const isTouch = event.pointerType ? event.pointerType === 'touch' : TOUCH_ONLY_QUERY.matches;
        if (isTouch && !isCommandLink && !isSend) return;
        // 快捷列是為了不用打字:觸控點擊後不聚焦輸入框,避免虛擬鍵盤彈出蓋住畫面
        if (isTouch && target.closest('#quickBar')) return;
        if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (target.closest('#settingsPanel') && !target.closest('#settingsClose, #settingsReset')) return;
        // 轉輪機 / 賭桌 / 英雄屬性 / 登入畫面:焦點留在面板內,鍵盤可以直接操作
        if (target.closest('#slotPanel, #casinoPanel, #heroAttrPanel, #adventurerGuildPanel, #authPanel, #areaMapPanel, #bulletinPanel, .gp-panel')) return;
        if (!isCommandLink && target.closest('#output-container, #chatArea')) return;
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && !isCommandLink) return;
        refocusSoon();
    });
    // Esc 關閉設定面板後也回到輸入框
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && $('authPanel').hidden) refocusSoon();
    });
})();

inputBox.addEventListener('keypress', event => {
    if (event.key === 'Enter') {
        sendMessage();
        event.preventDefault();
    }
});

// 上下鍵切換命令歷史
inputBox.addEventListener('keydown', event => {
    const step = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = currentHistoryIndex + step;
    if (next < -1 || next >= commandHistory.length) return;
    currentHistoryIndex = next;
    inputBox.value = next === -1 ? '' : commandHistory[next];
    inputBox.select();
});

const NUMPAD_COMMANDS = {
    Numpad4: 'west', Numpad5: 'look', Numpad6: 'east', Numpad8: 'north',
    Numpad2: 'south', Numpad9: 'up', Numpad3: 'down'
};
// 互動模式 (鐵匠維修 / 商店購買、販售):數字鍵直接送出;
// 戰鬥中的 1~7 優先當成快捷鍵 (hotbar.js hotbarKeySlot),不送數字選單
const DIGIT_MODES = ['blacksmith', 'shop-buy', 'shop-sell'];
const isHotbarKey = event => typeof hotbarKeySlot === 'function' && hotbarKeySlot(event) !== null;
document.addEventListener('keydown', event => {
    // 登入畫面輸入帳密時,數字鍵盤要能正常打字,不送出方向指令
    if (!$('authPanel').hidden) return;
    // 面板裡的輸入欄 (留言板內容、設定、存款金額…) 也一樣;遊戲輸入框照舊用數字鍵盤移動
    if (event.target !== inputBox && event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    let command = null;
    if (event.key === 'Escape' && !settingsPanel.hidden) {
        setSettingsPanelOpen(false);
        settingsButton.focus();
    } else if (event.code === 'ScrollLock') {
        handleTopScroll();
        event.preventDefault();
    } else if (DIGIT_MODES.includes(inputMode) && event.code.startsWith('Digit') && /^[0-9]$/.test(event.key)
        && !isHotbarKey(event)) {
        command = event.key;
    } else {
        command = NUMPAD_COMMANDS[event.code];
    }
    if (command) {
        sendMessage(command);
        event.preventDefault();
    }
});
