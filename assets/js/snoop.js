// 監看 (巫師 wset snoop) 與觀戰 (activity watch) 的小視窗。由 index.html 在 game.js 之後載入,使用 game.js 的 richText、sendMessage
// 伺服器送 { type: 'snoop', id, title, msg, closeCmd, close }:
//   id 是對象 (room:<房號> / ppl:<角色名>),每個對象一個小視窗,標題是 title;msg 一行一行加在視窗裡
//   close: true 表示這個監看 / 觀戰結束了 (視窗留著,標題加上「已結束」,按 × 關閉)
//   還在進行中時按 × 關閉,會送出 closeCmd 結束監看 / 觀戰
// 訊息只套用色盤的顏色 (class="c-…",和 richText 相同),其他標籤去掉 (按鈕、連結在小視窗裡不能用);
// 顏色可以巢狀 (房間訊息常有顏色裡再包名稱的顏色),所以不直接用 richText
// 純文字模式不處理 (game.js UI_PANEL_TYPES),伺服器改送 [標題] 開頭的文字到主視窗
const SNOOP_MAX_LINES = 300;
const SNOOP_OFFSET = 28;
const snoopWindows = new Map();

const SNOOP_TAG_RE = /<[^>]*>/g;
const SNOOP_COLOR_RE = /^<span\s+class="(c-[a-z]+)"\s*>$/i;

function snoopDecode(text) {
    return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function snoopRichText(msg) {
    const fragment = document.createDocumentFragment();
    const str = String(msg ?? '');
    const stack = []; // 目前的顏色 (span 的 class;其他 span 推 null)
    let last = 0;
    const pushText = text => {
        if (!text) return;
        const color = [...stack].reverse().find(Boolean);
        if (!color) {
            fragment.append(snoopDecode(text));
            return;
        }
        const span = document.createElement('span');
        span.className = color;
        span.textContent = snoopDecode(text);
        fragment.append(span);
    };
    for (const match of str.matchAll(SNOOP_TAG_RE)) {
        pushText(str.slice(last, match.index));
        last = match.index + match[0].length;
        const tag = match[0];
        if (/^<br\b/i.test(tag)) pushText('\n');
        else if (/^<span\b/i.test(tag)) stack.push(SNOOP_COLOR_RE.exec(tag)?.[1] || null);
        else if (/^<\/span/i.test(tag)) stack.pop();
    }
    pushText(str.slice(last));
    return fragment;
}

function placeSnoopWindow(win, left, top) {
    const maxLeft = Math.max(0, window.innerWidth - win.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - win.offsetHeight);
    win.style.left = `${Math.round(Math.min(Math.max(0, left), maxLeft))}px`;
    win.style.top = `${Math.round(Math.min(Math.max(0, top), maxTop))}px`;
}

function enableSnoopDrag(win, header) {
    let drag = null;
    header.addEventListener('pointerdown', event => {
        if (event.target.closest('button')) return;
        drag = { dx: event.clientX - win.offsetLeft, dy: event.clientY - win.offsetTop };
        header.setPointerCapture(event.pointerId);
    });
    header.addEventListener('pointermove', event => {
        if (drag) placeSnoopWindow(win, event.clientX - drag.dx, event.clientY - drag.dy);
    });
    const endDrag = () => { drag = null; };
    header.addEventListener('pointerup', endDrag);
    header.addEventListener('pointercancel', endDrag);
}

function createSnoopWindow(data) {
    const win = document.createElement('section');
    win.className = 'snoop-win';
    win.setAttribute('role', 'log');
    const header = document.createElement('header');
    header.className = 'snoop-head';
    const title = document.createElement('span');
    title.className = 'snoop-title';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'snoop-close';
    close.textContent = '×';
    close.title = '關閉';
    const body = document.createElement('div');
    body.className = 'snoop-body';
    header.append(title, close);
    win.append(header, body);
    document.body.append(win);

    const state = { win, title, body, closeCmd: data.closeCmd || '', ended: false, label: '' };
    close.addEventListener('click', () => {
        if (!state.ended && state.closeCmd) sendMessage(state.closeCmd, { silent: true });
        win.remove();
        snoopWindows.delete(data.id);
    });
    enableSnoopDrag(win, header);
    // 多個視窗依序錯開
    const index = snoopWindows.size;
    placeSnoopWindow(win, window.innerWidth - win.offsetWidth - 16 - index * SNOOP_OFFSET, 80 + index * SNOOP_OFFSET);
    snoopWindows.set(data.id, state);
    return state;
}

function setSnoopTitle(state, label) {
    state.label = label;
    state.title.textContent = state.ended ? `${label} (已結束)` : label;
}

function appendSnoopLine(state, msg) {
    const body = state.body;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 24;
    const line = document.createElement('p');
    line.append(snoopRichText(msg));
    body.append(line);
    while (body.childElementCount > SNOOP_MAX_LINES) body.firstElementChild.remove();
    if (atBottom) body.scrollTop = body.scrollHeight;
}

function updateSnoopWindow(data) {
    if (!data?.id) return;
    let state = snoopWindows.get(data.id);
    if (!state) {
        // 已經關掉的視窗不因為結束通知再打開
        if (data.close) return;
        state = createSnoopWindow(data);
    } else if (state.ended && !data.close) {
        // 結束後又重新開始監看 / 觀戰同一個對象
        state.ended = false;
    }
    if (data.closeCmd) state.closeCmd = data.closeCmd;
    if (data.close) state.ended = true;
    setSnoopTitle(state, String(data.title || data.id));
    if (data.msg) appendSnoopLine(state, data.msg);
}

// 純文字模式切換、登出時關掉所有小視窗
function closeAllSnoopWindows() {
    snoopWindows.forEach(state => state.win.remove());
    snoopWindows.clear();
}

window.addEventListener('resize', () => {
    snoopWindows.forEach(state => placeSnoopWindow(state.win, state.win.offsetLeft, state.win.offsetTop));
});
