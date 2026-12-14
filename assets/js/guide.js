// 新手村的「下一步」提示卡與第一次進遊戲的歡迎畫面 (web/partials/guide.html;伺服器 src/service/ui/guideUi.js)。由 index.html 在 hotbar.js 之後載入
// 伺服器送 { type: 'guide', title, step, text, progress, actions, highlight } / { type: 'guide', done: true } / { type: 'welcome' }
// 進入遊戲 / 關閉純文字模式時送 { guide: { action: 'sync' } } 要一次目前的內容 (game.js setQuickBarVisible、setTextMode 呼叫 refreshGuideVisible)
// 提示卡的按鈕送出原本的文字指令 (會回顯);highlight 讓快捷列對應的按鈕閃幾秒 (指令收起時閃開關)
// 使用 game.js 的 $、sendMessage、quickBar、quickBarItems、outputDiv、isTextMode、isMobileLayout;gamepanels.js 的 gpEl、gpSend

const guideCard = $('guideCard');
const GUIDE_MARGIN = 8;
const GUIDE_COLLAPSED_KEY = 'marsII.guideCollapsed';
const GUIDE_PULSE_MS = 6000;
const guideState = { data: null, live: false, collapsed: localStorage.getItem(GUIDE_COLLAPSED_KEY) === '1', pulseTimer: 0 };

const guideVisible = () => Boolean(guideState.data) && !quickBar.hidden && !isTextMode;

function renderGuide() {
    const d = guideState.data;
    guideCard.hidden = !guideVisible();
    if (guideCard.hidden) return;
    $('guideTitle').textContent = d.title || '';
    $('guideStep').textContent = d.step || '';
    const text = $('guideText');
    text.textContent = d.text || '';
    if (d.progress) text.append(gpEl('span', 'guide-progress', ` (${d.progress})`));
    $('guideActions').replaceChildren(...(d.actions || []).map(action => {
        const button = gpEl('button', `guide-btn${action.kind === 'goto' ? ' is-goto' : ''}`, action.label);
        button.type = 'button';
        // 「帶我去」的 walkto 是給按鈕用的指令,不顯示給玩家 (不回顯、沒有提示文字)
        const isGoto = action.kind === 'goto';
        if (!isGoto) button.title = action.cmd;
        button.addEventListener('click', () => sendMessage(action.cmd, { silent: isGoto }));
        return button;
    }));
    guideCard.classList.toggle('is-collapsed', guideState.collapsed);
    const toggle = $('guideToggle');
    toggle.textContent = guideState.collapsed ? '+' : '−';
    toggle.setAttribute('aria-expanded', String(!guideState.collapsed));
    toggle.setAttribute('aria-label', guideState.collapsed ? '展開提示' : '收合提示');
    toggle.title = toggle.getAttribute('aria-label');
    layoutGuide();
}

// 輸出區左上角;手機版的方向鍵在右上角時,寬度到方向鍵左邊為止
function layoutGuide() {
    if (guideCard.hidden) return;
    const out = outputDiv.getBoundingClientRect();
    const left = out.left + GUIDE_MARGIN;
    const top = out.top + GUIDE_MARGIN;
    let right = out.right - GUIDE_MARGIN;
    const numpad = document.querySelector('.mobile-numpad');
    if (isMobileLayout() && numpad && getComputedStyle(numpad).display !== 'none') {
        const r = numpad.getBoundingClientRect();
        if (r.top < top + 160 && r.left > left) right = Math.min(right, r.left - GUIDE_MARGIN);
    }
    guideCard.style.left = `${left}px`;
    guideCard.style.top = `${top}px`;
    guideCard.style.maxWidth = `${Math.max(160, Math.min(440, right - left))}px`;
}

// 快捷列上對應的按鈕閃幾秒;指令收起時閃開關
function pulseGuideTarget(panel) {
    document.querySelectorAll('.is-guide-pulse').forEach(el => el.classList.remove('is-guide-pulse'));
    clearTimeout(guideState.pulseTimer);
    if (!panel) return;
    const target = quickBarItems.hidden ? $('quickBarToggle') : quickBarItems.querySelector(`[data-panel="${panel}"]`);
    if (!target) return;
    target.classList.add('is-guide-pulse');
    guideState.pulseTimer = setTimeout(() => target.classList.remove('is-guide-pulse'), GUIDE_PULSE_MS);
}

function updateGuide(data) {
    const previous = guideState.data;
    guideState.data = data.done ? null : data;
    renderGuide();
    if (!guideState.data) return pulseGuideTarget('');
    // 換到新的一步才閃 (同一步的按鈕更新不重閃)
    if (!previous || previous.questId !== data.questId || previous.step !== data.step) pulseGuideTarget(data.highlight);
}

// 從不顯示變成顯示時才向伺服器要 (登入時 setQuickBarVisible 與 setTextMode 都會呼叫,只送一次)
function refreshGuideVisible() {
    const live = !quickBar.hidden && !isTextMode;
    if (live && !guideState.live) gpSend('guide', { action: 'sync' });
    guideState.live = live;
    if (quickBar.hidden) guideState.data = null; // 登出 / 斷線:下一個角色由伺服器重新送
    renderGuide();
}

$('guideToggle').addEventListener('click', () => {
    guideState.collapsed = !guideState.collapsed;
    localStorage.setItem(GUIDE_COLLAPSED_KEY, guideState.collapsed ? '1' : '0');
    renderGuide();
});
window.addEventListener('resize', () => requestAnimationFrame(layoutGuide));

// ===== 歡迎畫面 =====
const WELCOME_PAGES = [
    { title: '歡迎來到瑪爾斯大陸', text: '這是一款文字冒險遊戲：畫面上的文字就是你眼前的世界。你在哪裡、身邊有誰、遇到什麼怪物，都會用文字告訴你。' },
    { title: '不會打指令也沒關係', text: '文字裡白色的 [互動] 可以直接點；快捷列可以打開物品、任務、技能。指令連結點一下就會送出，慢慢就會記住怎麼打。' },
    { title: '跟著「下一步」走', text: '畫面左上角的「下一步」會告訴你現在該做什麼，按下面的按鈕就能完成。跟著它走完晨曦村的教學，就學會冒險的基本功了。' }
];
const welcomeState = { page: 0, confirmSkip: false };
const welcomeOverlay = $('welcomeOverlay');

function renderWelcome() {
    const page = WELCOME_PAGES[welcomeState.page];
    const last = welcomeState.page === WELCOME_PAGES.length - 1;
    $('welcomePageNo').textContent = `${welcomeState.page + 1} / ${WELCOME_PAGES.length}`;
    $('welcomeTitle').textContent = page.title;
    $('welcomeText').textContent = page.text;
    $('welcomePrev').disabled = welcomeState.page === 0;
    $('welcomeNext').textContent = last ? '開始冒險' : '下一頁';
    const skip = $('welcomeSkip');
    skip.hidden = !last;
    skip.textContent = welcomeState.confirmSkip ? '確定跳過教學？再按一次，直接前往職業主城' : '我玩過 MUD，跳過教學';
}

function openWelcome() {
    if (isTextMode) return;
    welcomeState.page = 0;
    welcomeState.confirmSkip = false;
    renderWelcome();
    welcomeOverlay.hidden = false;
    $('welcomeNext').focus({ preventScroll: true });
}

function closeWelcome(skip) {
    welcomeOverlay.hidden = true;
    gpSend('welcome', { action: 'done', skip });
}

$('welcomePrev').addEventListener('click', () => {
    welcomeState.page = Math.max(0, welcomeState.page - 1);
    welcomeState.confirmSkip = false;
    renderWelcome();
});
$('welcomeNext').addEventListener('click', () => {
    if (welcomeState.page >= WELCOME_PAGES.length - 1) return closeWelcome(false);
    welcomeState.page++;
    renderWelcome();
});
$('welcomeSkip').addEventListener('click', () => {
    if (!welcomeState.confirmSkip) {
        welcomeState.confirmSkip = true;
        return renderWelcome();
    }
    closeWelcome(true);
});
