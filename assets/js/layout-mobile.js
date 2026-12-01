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

// game.js 的第一次排版 (relayout) 可能在這個檔案載入前就執行,載入後再排一次,方向鍵才會放到正確位置
relayout();
