// 網頁版面:右側面板 (附近地圖 / 區域全圖、物品 / 裝備分頁、寬度拖移)。右側面板只在寬螢幕顯示 (layout-web.css)。
// 由 index.html 在 game.js 之後載入 (一般 script,與 game.js 共用全域範圍):這裡可以直接使用 game.js 的函式與元素;
// game.js 要呼叫這裡的函式時,只能在執行期 (例如收到伺服器訊息時) 呼叫,不能在 game.js 載入過程中呼叫

// ===== 地圖 =====
const mapState = { data: null, view: 'nearby' };
const NEARBY_MAP_VIEW_BOX = '50 40 900 520';
const VERTICAL_DIRECTIONS = ['up', 'down'];
const mapDirectionNames = { north: '北', east: '東', south: '南', west: '西', up: '上', down: '下' };
const mapDirectionOffsets = {
    north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 },
    west: { x: -1, y: 0 }, up: { x: 1, y: -1 }, down: { x: -1, y: 1 }
};
const mapSvg = $('mapSvg');
let drawTarget = mapSvg; // 目前繪圖的 SVG(附近地圖或區域全圖視窗)
let areaWin = null;

function svgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
}

// 手機的附近地圖 (layout-mobile.js) 也用這些函式畫,只是畫在 #mobileMapSvg
const MAP_NODE_WIDTH = 156;
const MAP_NODE_HEIGHT = 64;

function addMapNode(room, { x, y }, isCurrent, direction) {
    const width = MAP_NODE_WIDTH;
    const height = MAP_NODE_HEIGHT;
    const group = svgElement('g', {
        class: `map-room-node${isCurrent ? ' current' : ''}${direction ? ' neighbor' : ''}`,
        transform: `translate(${x - width / 2}, ${y - height / 2})`
    });
    const title = svgElement('text', {
        x: width / 2, y: height / 2, 'text-anchor': 'middle', 'dominant-baseline': 'middle'
    });
    title.textContent = Array.from(room.name || `房間 ${room.id}`).slice(0, 5).join('');
    group.append(svgElement('rect', { x: 0, y: 0, width, height, rx: 12 }), title);
    VERTICAL_DIRECTIONS.forEach((vertical, index) => {
        if (!room.connections?.[vertical]) return;
        const indicator = svgElement('text', {
            class: 'map-vertical-indicators',
            x: width / 2 + (index === 0 ? -12 : 12),
            y: 61,
            'text-anchor': 'middle'
        });
        indicator.textContent = vertical === 'up' ? '↑' : '↓';
        // 只有目前房間的上下樓可以點擊移動
        if (isCurrent) makeActivatable(indicator, `${mapDirectionNames[vertical]}：移動`, () => sendMessage(vertical));
        group.append(indicator);
    });
    if (direction) {
        makeActivatable(group, `${mapDirectionNames[direction]}：${room.name}，按下移動`, () => sendMessage(direction));
    }
    drawTarget.append(group);
}

function addMapLink(from, to, direction, vertical, withLabel) {
    const line = svgElement('line', {
        class: `map-link${vertical ? ' vertical' : ''}`,
        x1: from.x, y1: from.y, x2: to.x, y2: to.y
    });
    if (!withLabel) {
        drawTarget.append(line);
        return;
    }
    const label = svgElement('text', {
        class: 'map-direction-label',
        x: (from.x + to.x) / 2,
        y: (from.y + to.y) / 2 - 8,
        'text-anchor': 'middle'
    });
    label.textContent = mapDirectionNames[direction] || direction;
    drawTarget.append(line, label);
}

// 畫出房間與連線;pointFor(room) 回傳房間座標;markVertical 時上下樓連線用虛線;
// labels 為 false 時連線不標方向 (手機地圖的房間間距小,方向看位置就知道)
function drawMapRooms(rooms, currentRoom, pointFor, markVertical, { labels = true } = {}) {
    const roomById = new Map(rooms.map(room => [String(room.id), room]));
    const drawnLinks = new Set();
    for (const room of rooms) {
        for (const [direction, target] of Object.entries(room.connections || {})) {
            const targetRoom = roomById.get(String(target.id));
            if (!targetRoom) continue;
            const key = [String(room.id), String(target.id)].sort().join(':');
            if (drawnLinks.has(key)) continue;
            drawnLinks.add(key);
            addMapLink(pointFor(room), pointFor(targetRoom), direction,
                markVertical && VERTICAL_DIRECTIONS.includes(direction), labels);
        }
    }
    const exitByRoomId = new Map(
        Object.entries(currentRoom.connections || {}).reverse().map(([direction, target]) => [String(target.id), direction])
    );
    for (const room of rooms) {
        addMapNode(room, pointFor(room), String(room.id) === String(currentRoom.id), exitByRoomId.get(String(room.id)));
    }
}

// 區域全圖:從目前房間開始依出口方向 BFS 排版,位置衝突時往外找空位
function getAreaMapPositions(rooms, currentRoomId) {
    const roomById = new Map(rooms.map(room => [String(room.id), room]));
    const positions = new Map();
    const occupied = new Set();
    const pending = [];

    function place(id, desired) {
        let { x, y } = desired;
        for (let radius = 1; occupied.has(`${x},${y}`); radius++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const dy = radius - Math.abs(dx);
                const free = (dy === 0 ? [[dx, 0]] : [[dx, dy], [dx, -dy]])
                    .find(([ox, oy]) => !occupied.has(`${desired.x + ox},${desired.y + oy}`));
                if (free) {
                    [x, y] = [desired.x + free[0], desired.y + free[1]];
                    break;
                }
            }
        }
        occupied.add(`${x},${y}`);
        positions.set(String(id), { x, y });
        pending.push(String(id));
    }

    function visitReachableRooms() {
        while (pending.length > 0) {
            const id = pending.shift();
            const position = positions.get(id);
            for (const [direction, target] of Object.entries(roomById.get(id).connections || {})) {
                const targetId = String(target.id);
                const offset = mapDirectionOffsets[direction];
                if (!offset || !roomById.has(targetId) || positions.has(targetId)) continue;
                place(targetId, { x: position.x + offset.x, y: position.y + offset.y });
            }
        }
    }

    if (roomById.has(String(currentRoomId))) place(currentRoomId, { x: 0, y: 0 });
    visitReachableRooms();
    rooms.forEach((room, index) => {
        if (positions.has(String(room.id))) return;
        place(room.id, { x: index * 2, y: 0 });
        visitReachableRooms();
    });
    return positions;
}

const areaWinOpen = () => Boolean(areaWin && !areaWin.closed);

function renderMap() {
    const data = mapState.data;
    const currentRoom = data?.currentRoom;
    $('mapTitle').textContent = data ? data.areaName : '地圖';
    mapSvg.replaceChildren();
    mapSvg.hidden = !currentRoom;
    // 手機的附近地圖在 layout-mobile.js (這個檔案先載入,呼叫時才查找)
    if (typeof renderMobileMap === 'function') renderMobileMap();
    if (!currentRoom) {
        if (areaWinOpen()) areaWin.close();
        return;
    }

    // 區域全圖資料只有 wizard 會收到(伺服器端判斷),沒有 areaRooms 就不提供
    const hasArea = Boolean(data.canViewAreaMap && data.areaRooms);
    const areaButton = document.querySelector('[data-map-view="area"]');
    areaButton.hidden = !hasArea;
    if (!hasArea && areaWinOpen()) areaWin.close();
    areaButton.classList.toggle('active', areaWinOpen());

    drawTarget = mapSvg;
    drawMapRooms(data.rooms, currentRoom, room => ({ x: 500 + room.x * 175, y: 300 + room.y * 100 }), false);
    mapSvg.setAttribute('viewBox', NEARBY_MAP_VIEW_BOX);

    if (hasArea && areaWinOpen()) renderAreaMap(data);
}

const AREA_WIN_HTML = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>區域全圖</title><style>
    html, body { margin: 0; height: 100%; background: #17191e; color: #eadbb8; font: 16px sans-serif; }
    body { display: flex; flex-direction: column; }
    header { padding: 8px 12px; border-bottom: 1px solid #443a29; }
    main { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 8px; }
    svg { display: block; min-width: 100%; min-height: 100%; border: 1px solid #39352c; border-radius: 8px;
        background-color: #111318; background-image: radial-gradient(#4b4230 1px, transparent 1px); background-size: 24px 24px; }
    .map-link { stroke: #8d7951; stroke-width: 3; }
    .map-link.vertical { stroke: #7196aa; stroke-dasharray: 8 6; }
    .map-direction-label { fill: #d7c18d; font: 14px sans-serif; paint-order: stroke; stroke: #111318; stroke-width: 4px; }
    .map-room-node { cursor: pointer; }
    .map-room-node rect { fill: #292b30; stroke: #766442; stroke-width: 2; }
    .map-room-node.current rect { fill: #514326; stroke: #e4c36e; stroke-width: 3; }
    .map-room-node.neighbor:hover rect { fill: #3e4a4b; stroke: #a7d1d6; }
    .map-room-node text { fill: #f0e6cf; font: 28px sans-serif; pointer-events: none; }
    .map-room-node .map-vertical-indicators { fill: #8db9c9; font-size: 16px; }
</style></head><body><header><strong id="t">區域全圖</strong></header>
<main><svg id="s" xmlns="http://www.w3.org/2000/svg"></svg></main></body></html>`;

// 區域全圖:真正獨立的瀏覽器視窗(可拖到其他螢幕),以原始尺寸繪製,超出時捲動
function renderAreaMap(data) {
    const doc = areaWin.document;
    const svg = doc.getElementById('s');
    if (!svg) return;
    const rooms = data.areaRooms || [];
    doc.getElementById('t').textContent = `${data.areaName} 區域全圖(${rooms.length} 間)`;
    svg.replaceChildren();
    if (!rooms.length) return;
    const positions = getAreaMapPositions(rooms, data.currentRoom.id);
    const all = [...positions.values()];
    const minX = Math.min(...all.map(p => p.x));
    const minY = Math.min(...all.map(p => p.y));
    drawTarget = svg;
    drawMapRooms(rooms, data.currentRoom, room => {
        const p = positions.get(String(room.id));
        return { x: 130 + (p.x - minX) * 190, y: 130 + (p.y - minY) * 120 };
    }, true);
    drawTarget = mapSvg;
    const bounds = svg.getBBox();
    if (!bounds.width || !bounds.height) return;
    const padding = 12;
    const w = Math.ceil(bounds.width + padding * 2);
    const h = Math.ceil(bounds.height + padding * 2);
    svg.setAttribute('viewBox', `${bounds.x - padding} ${bounds.y - padding} ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
}

function updateMap(data) {
    mapState.data = data.available ? data : null;
    renderMap();
}

function openAreaMapWindow() {
    if (!mapState.data?.areaRooms) return;
    if (areaWinOpen()) { areaWin.focus(); return; }
    areaWin = window.open('', 'marsAreaMap', 'popup=yes,width=1200,height=800');
    if (!areaWin) { alert('瀏覽器擋住了彈出視窗，請允許此網站開啟彈出視窗'); return; }
    areaWin.document.open();
    areaWin.document.write(AREA_WIN_HTML);
    areaWin.document.close();
    areaWin.addEventListener('pagehide', () => setTimeout(renderMap, 0));
    renderMap();
}
document.querySelector('[data-map-view="area"]').addEventListener('click', openAreaMapWindow);
window.addEventListener('beforeunload', () => { if (areaWinOpen()) areaWin.close(); });
$('mapCollapse').addEventListener('click', event => {
    const collapsed = document.querySelector('.map-window').classList.toggle('collapsed');
    event.currentTarget.textContent = collapsed ? '顯示地圖' : '隱藏地圖';
    event.currentTarget.setAttribute('aria-expanded', String(!collapsed));
});

// ===== right-panel 寬度拖移 =====
(function initRightPanelResizer() {
    const RIGHT_PANEL_WIDTH_KEY = 'marsII.rightPanelWidth';
    const MIN_WIDTH = 280;
    const MIN_OUTPUT_WIDTH = 360;
    const root = document.documentElement;
    let pendingFrame = 0;
    const currentWidth = () => parseInt(getComputedStyle(root).getPropertyValue('--right-panel-width'), 10);
    const clampWidth = width => Math.round(Math.min(Math.max(width, MIN_WIDTH),
        Math.max(MIN_WIDTH, window.innerWidth - MIN_OUTPUT_WIDTH)));

    function applyWidth(width) {
        root.style.setProperty('--right-panel-width', `${clampWidth(width)}px`);
        if (!pendingFrame) {
            pendingFrame = window.requestAnimationFrame(() => {
                pendingFrame = 0;
                // 觸發 resize,讓地圖與底部區塊重新計算
                window.dispatchEvent(new Event('resize'));
            });
        }
    }

    const saved = parseInt(storageGet(RIGHT_PANEL_WIDTH_KEY), 10);
    if (Number.isFinite(saved)) applyWidth(saved);

    rightPanelResizer.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        rightPanelResizer.setPointerCapture(event.pointerId);
        document.body.classList.add('is-resizing-right-panel');
    });
    rightPanelResizer.addEventListener('pointermove', event => {
        if (rightPanelResizer.hasPointerCapture(event.pointerId)) applyWidth(window.innerWidth - event.clientX);
    });
    rightPanelResizer.addEventListener('pointerup', event => {
        if (rightPanelResizer.hasPointerCapture(event.pointerId)) rightPanelResizer.releasePointerCapture(event.pointerId);
    });
    // pointerup / pointercancel 後都會觸發
    rightPanelResizer.addEventListener('lostpointercapture', () => {
        document.body.classList.remove('is-resizing-right-panel');
        storageSet(RIGHT_PANEL_WIDTH_KEY, currentWidth());
    });
    // 視窗縮小時確保寬度仍在範圍內
    window.addEventListener('resize', () => {
        const clamped = clampWidth(currentWidth());
        if (clamped !== currentWidth()) root.style.setProperty('--right-panel-width', `${clamped}px`);
    });
})();

// ===== 物品 / 裝備分頁 =====
document.querySelectorAll('.tab-btn').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(t => {
            const active = t === tab;
            t.classList.toggle('active', active);
            document.querySelector(`.${t.dataset.panel}-panel`).classList.toggle('active', active);
        });
    });
});
