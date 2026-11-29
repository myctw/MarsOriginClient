// 手機版面:九宮格方向鍵。快捷指令列與 makeDraggable 在網頁版也會用到,放在 game.js。
// 由 index.html 在 game.js 之後載入 (一般 script,與 game.js 共用全域範圍)

// ===== 手機方向鍵 (九宮格):預設在右上角,可拖曳 =====
const NUMPAD_MARGIN = 8;
const numpad = document.querySelector('.mobile-numpad');
const numpadDrag = makeDraggable(numpad, 'marsII.numpadPos', () => ({ top: NUMPAD_MARGIN, right: NUMPAD_MARGIN }));
function layoutNumpad() {
    numpadDrag.layout();
}

// game.js 的第一次排版 (relayout) 可能在這個檔案載入前就執行,載入後再排一次,方向鍵才會放到正確位置
relayout();
