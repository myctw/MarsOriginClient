// 快捷鍵:技能 5 格 (鍵盤 1~5)、藥水 2 格 (鍵盤 6、7)。由 index.html 在 charpanels.js 之後載入 (一般 script,共用全域範圍)
// 伺服器資料見 src/service/hotbar.js:{ type: 'hotbar', tickMs, skills, potions, potionCooldown, potionChoices }
//   技能冷卻以回合 (tick) 計:remaining 剩幾回合、cooldown 總回合;藥水共用冷卻以毫秒計,兩格一起轉
// 點按鈕隨時可用 (送 cast / interact 指令,會回顯);鍵盤 1~7 只在戰鬥中有效
// 同一組從第一格連續擺放 (伺服器強制):技能畫面裡,前一格是空的格子不能放 (按鈕停用);移除一格時後面的往前補
// 手機版一律有快捷鍵;網頁版要在設定勾選「開啟快捷鍵」(預設關閉,純文字模式會強制取消,game.js applyWebHotbar),
// 沒勾時不顯示、鍵盤 1~7 無效,技能畫面也不顯示快捷鍵設定 (layout-web.css body:not(.is-web-hotbar));只顯示有擺技能或藥水的格子,要設定請開技能畫面
// 技能畫面 (charpanels.js renderSpellPanel) 上方的快捷鍵設定與每個技能右邊的 1~5 按鈕也在這個檔案 (renderHotbarEditor、hotbarAssignButtons)
// 使用 game.js 的 $、makeDraggable、sendMessage、appendOutput、escapeHtml、quickBar、outputDiv、bottomContainer、
// inputBox、isTextMode、playerInCombat;gamepanels.js 的 gpEl、gpSend、GP_PANELS;charpanels.js 的 openSpellPanel

const hotbarEl = $('hotbar');
const HOTBAR_MARGIN = 8;
const HOTBAR_GROUPS = {
    skill: { key: 'skills', container: $('hotbarSkills'), keys: ['1', '2', '3', '4', '5'] },
    potion: { key: 'potions', container: $('hotbarPotions'), keys: ['6', '7'] }
};
// data:最後收到的伺服器資料;skillCd[i] = { id, end, total } (performance.now() 的毫秒);potionCd = { end, total }
// hasAny:有沒有任何一格擺了技能或藥水 (改變時手機版底部區塊的高度跟著變,要重新排版)
const hotbarState = { data: null, skillCd: [], potionCd: null, frame: 0, visible: false, hasAny: false };

// 網頁版:勾選「開啟快捷鍵」且有擺技能或藥水時浮動顯示 (可拖曳,位置記在 marsII.hotbarPos),沒勾時不顯示。
// 手機版:固定在底部區塊 left-panel (狀態列、輸入列) 下方的 #hotbarSlot,不能拖曳;最左邊放快捷列的「攻擊」(game.js quickKillButton,
//   移進來而不是複製,選單與點擊行為不變),所以手機版即使沒擺技能、藥水也會顯示;整組靠左 (攻擊、1~7);右手模式靠右、順序反過來 (7~1、攻擊,layout-mobile.css)。
//   純文字模式沒有快捷鍵,攻擊留在快捷列;
//   底部區塊因此變高,輸出區跟著變矮 (game.js setChatAreaHeight 先呼叫 placeHotbar 再量高度)
const hotbarSlot = $('hotbarSlot');
const hotbarHome = { parent: hotbarEl.parentNode, next: hotbarEl.nextSibling };
const quickKillHome = quickKillButton.parentNode;
const hotbarDrag = makeDraggable(hotbarEl, 'marsII.hotbarPos', () => ({
    left: Math.max(HOTBAR_MARGIN, outputDiv.getBoundingClientRect().left + HOTBAR_MARGIN),
    bottom: Math.max(HOTBAR_MARGIN, window.innerHeight - bottomContainer.getBoundingClientRect().top + HOTBAR_MARGIN)
}), { anchor: 'bottom', enabled: () => !isMobileLayout() });
function layoutHotbar() {
    hotbarDrag.layout();
}

// 這個版面有沒有快捷鍵:手機版一律有;網頁版看設定的「開啟快捷鍵」
function hotbarEnabledHere() {
    return isMobileLayout() || currentSettings.webHotbar === true;
}

// 設定的「開啟快捷鍵」改變時 (game.js applyWebHotbar)
function refreshHotbarPlacement() {
    placeHotbar();
    if (!isMobileLayout()) layoutHotbar();
}

// 依版面把快捷鍵放進手機的固定區域,或放回原本的位置 (網頁版浮動);手機版的攻擊移到快捷鍵最左邊
function placeHotbar() {
    const docked = isMobileLayout();
    if (docked && hotbarEl.parentNode !== hotbarSlot) {
        hotbarSlot.append(hotbarEl);
    } else if (!docked && hotbarEl.parentNode !== hotbarHome.parent) {
        hotbarHome.parent.insertBefore(hotbarEl, hotbarHome.next);
    }
    hotbarEl.classList.toggle('is-docked', docked);
    const killDocked = docked && hotbarState.visible;
    if (killDocked && quickKillButton.parentNode !== hotbarEl) {
        hotbarEl.prepend(quickKillButton);
    } else if (!killDocked && quickKillButton.parentNode !== quickKillHome) {
        quickKillHome.append(quickKillButton);
    }
    // 手機版即使沒擺技能、藥水也顯示 (最左邊有攻擊);網頁版要勾選「開啟快捷鍵」,而且有擺技能或藥水才顯示
    const shown = hotbarState.visible && (docked || (currentSettings.webHotbar === true && hotbarState.hasAny));
    hotbarEl.hidden = !shown;
    hotbarSlot.hidden = !(hotbarState.visible && docked);
}

// ===== 按鈕 (固定 7 顆,收到資料時只更新內容,不重建) =====
function createHotbarButton(group, index, key) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quick-btn hotbar-btn is-empty';
    const label = document.createElement('span');
    label.className = 'hotbar-label';
    const keyBadge = document.createElement('span');
    keyBadge.className = 'hotbar-key';
    keyBadge.textContent = key;
    keyBadge.setAttribute('aria-hidden', 'true');
    const count = document.createElement('span');
    count.className = 'hotbar-count';
    count.hidden = true;
    button.append(label, count, keyBadge);
    button.addEventListener('click', () => useHotbarSlot(group, index, { fromKey: false }));
    return button;
}
for (const [group, { container, keys }] of Object.entries(HOTBAR_GROUPS)) {
    container.replaceChildren(...keys.map((key, index) => createHotbarButton(group, index, key)));
}
const hotbarButtons = group => [...HOTBAR_GROUPS[group].container.children];

// 按鈕只放得下約 4 個字:超過的截斷 (完整名稱在 title);3 個字縮小字體,4 個字排成兩行
function setHotbarLabel(label, text) {
    const shown = Array.from(text || '').slice(0, 4).join('');
    label.textContent = shown;
    label.className = `hotbar-label${shown.length === 3 ? ' is-mid' : shown.length >= 4 ? ' is-long' : ''}`;
}

function renderHotbarButtons() {
    const data = hotbarState.data;
    let hasAny = false;
    for (const [group, { key, keys, container }] of Object.entries(HOTBAR_GROUPS)) {
        // 整組都空 (手機版整組不顯示,不留組與組之間的間距)
        const groupHasAny = (data?.[key] || []).some(Boolean);
        container.classList.toggle('is-empty', !groupHasAny);
        if (groupHasAny) hasAny = true;
        hotbarButtons(group).forEach((button, index) => {
            const slot = data?.[key]?.[index] || null;
            const [label, count] = button.children;
            button.classList.toggle('is-empty', !slot);
            const noPotion = group === 'potion' && slot && !slot.count;
            button.classList.toggle('is-disabled', Boolean(noPotion));
            // 藥水顯示縮寫 (紅、限紅、祝藍…,伺服器算好的 short),完整名稱在 title
            setHotbarLabel(label, slot ? (slot.short || slot.cnName) : '');
            count.hidden = group !== 'potion' || !slot;
            count.textContent = slot ? String(slot.count) : '';
            const name = slot ? slot.cnName : (group === 'skill' ? '空的技能格' : '空的藥水格');
            const tip = !slot ? '點擊設定' : noPotion ? '背包裡沒有了' : `戰鬥中可按 ${keys[index]}`;
            button.title = `[${keys[index]}] ${name}（${tip}）`;
            button.setAttribute('aria-label', button.title);
        });
    }
    // 從全空變成有東西 (或反過來) 時顯示 / 隱藏;手機版底部區塊的高度改變,要重新排版
    if (hasAny !== hotbarState.hasAny) {
        hotbarState.hasAny = hasAny;
        if (hotbarState.visible) {
            placeHotbar();
            if (isMobileLayout()) relayout();
            else layoutHotbar();
        }
    }
}

// ===== 冷卻:整顆變灰,從 12 點方向順時鐘轉一圈,轉過的部分恢復彩色 (CSS 以 --cd 0~1turn 畫 conic-gradient 遮罩) =====
function updateHotbarCooldowns(data) {
    const now = performance.now();
    const tickMs = data.tickMs > 0 ? data.tickMs : 1000;
    hotbarState.skillCd = (data.skills || []).map((slot, index) => {
        if (!slot || !(slot.remaining > 0)) return null;
        const end = now + slot.remaining * tickMs;
        const total = Math.max(slot.cooldown, slot.remaining) * tickMs;
        const prev = hotbarState.skillCd[index];
        // 同一個技能還在冷卻:伺服器每個 tick 減 1,第一次 tick 會比施放時預估的早到,取較早的結束時間 (轉圈不會倒退);
        // 剩餘時間比原本預估多一個回合以上,表示是重新施放
        if (prev && prev.id === slot.id && end <= prev.end + tickMs) return { ...prev, end: Math.min(prev.end, end) };
        return { id: slot.id, end, total };
    });
    const potion = data.potionCooldown || {};
    hotbarState.potionCd = potion.remainingMs > 0
        ? { end: now + potion.remainingMs, total: Math.max(potion.totalMs || 0, potion.remainingMs) }
        : null;
    startHotbarCooldownLoop();
}

function paintHotbarCooldown(button, cd, now) {
    const cooling = Boolean(cd) && cd.end > now;
    button.classList.toggle('is-cooling', cooling);
    if (cooling) {
        const progress = Math.min(1, Math.max(0, 1 - (cd.end - now) / cd.total));
        button.style.setProperty('--cd', `${progress.toFixed(4)}turn`);
    }
    return cooling;
}

function paintHotbarCooldowns() {
    const now = performance.now();
    let active = false;
    hotbarButtons('skill').forEach((button, index) => {
        if (paintHotbarCooldown(button, hotbarState.skillCd[index], now)) active = true;
    });
    hotbarButtons('potion').forEach(button => {
        if (paintHotbarCooldown(button, hotbarState.potionCd, now)) active = true;
    });
    hotbarState.frame = active ? requestAnimationFrame(paintHotbarCooldowns) : 0;
}

function startHotbarCooldownLoop() {
    if (!hotbarState.frame) hotbarState.frame = requestAnimationFrame(paintHotbarCooldowns);
}

// ===== 伺服器資料 =====
function updateHotbar(data) {
    updateHotbarCooldowns(data);
    hotbarState.data = data;
    renderHotbarButtons();
    if (!GP_PANELS.spell.hidden) renderSpellPanel();
}

function clearHotbar() {
    hotbarState.data = null;
    hotbarState.skillCd = [];
    hotbarState.potionCd = null;
    renderHotbarButtons();
    paintHotbarCooldowns();
}

// 進入遊戲且不是純文字模式才顯示 (game.js setQuickBarVisible / setTextMode 呼叫);顯示時向伺服器要一次目前的內容
function refreshHotbarVisible() {
    const visible = !quickBar.hidden && !isTextMode;
    if (visible === hotbarState.visible) return;
    hotbarState.visible = visible;
    if (quickBar.hidden) clearHotbar(); // 登出 / 斷線:下一個角色的資料由伺服器重新送
    // 手機的固定區域跟著顯示 / 隱藏,底部區塊與輸出區的高度要重新計算
    placeHotbar();
    relayout();
    if (visible) gpSend('hotbar', { action: 'sync' });
}

// ===== 使用 =====
// 這一格還在冷卻 (畫面上還在轉圈):技能看自己的冷卻,藥水看共用冷卻
function isHotbarSlotCooling(group, index) {
    const cd = group === 'skill' ? hotbarState.skillCd[index] : hotbarState.potionCd;
    return Boolean(cd) && cd.end > performance.now();
}

// 冷卻中按下:按鈕閃一下,表示這次沒有送出
function flashHotbarDenied(group, index) {
    const button = hotbarButtons(group)[index];
    if (!button) return;
    button.classList.remove('is-denied');
    void button.offsetWidth; // 連按時重新播放動畫
    button.classList.add('is-denied');
}

function useHotbarSlot(group, index, { fromKey }) {
    const slot = hotbarState.data?.[HOTBAR_GROUPS[group].key]?.[index];
    if (!slot) {
        // 空格:點擊時打開技能畫面設定 (戰鬥中按鍵不打開畫面)
        if (!fromKey) openSpellPanel();
        return;
    }
    if (!slot.cmd) {
        appendOutput(`<span style="color: yellow;">背包裡沒有 ${escapeHtml(slot.cnName)} 了</span>\n`);
        return;
    }
    // 冷卻中不送出:送出的指令會進伺服器的指令等待 / 佇列 (施法延遲),輪到時才回「還在冷卻」,
    // 期間後面打的指令都要排在它後面 (鍵盤與點擊都一樣;冷卻時間以伺服器送來的為準)
    if (isHotbarSlotCooling(group, index)) {
        flashHotbarDenied(group, index);
        return;
    }
    sendMessage(slot.cmd);
}

// 鍵盤 1~7 (主鍵盤的數字,數字鍵盤是方向):只在戰鬥中有效。
// 輸入框有打到一半的指令時照常輸入數字;輸入框是空的或整段被選取 (送出指令後會自動全選) 時才當成快捷鍵。
// 戰鬥優先:同時在商店 / 鐵匠的數字選單 (game.js DIGIT_MODES) 時,戰鬥中的 1~7 一律當成快捷鍵
// (game.js 先用 hotbarKeySlot 判斷,是快捷鍵就不送數字選單)
const HOTBAR_KEY_CODES = {
    Digit1: ['skill', 0], Digit2: ['skill', 1], Digit3: ['skill', 2], Digit4: ['skill', 3], Digit5: ['skill', 4],
    Digit6: ['potion', 0], Digit7: ['potion', 1]
};
// 這個按鍵是不是快捷鍵:是的話回傳 [group, index],否則 null
function hotbarKeySlot(event) {
    const slot = HOTBAR_KEY_CODES[event.code];
    if (!slot) return null;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
    if (!hotbarState.visible || !hotbarEnabledHere() || !playerInCombat || !$('authPanel').hidden) return null;
    const target = event.target;
    if (target === inputBox) {
        const { value, selectionStart, selectionEnd } = inputBox;
        if (value && !(selectionStart === 0 && selectionEnd === value.length)) return null;
    } else if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) {
        return null;
    }
    return slot;
}
document.addEventListener('keydown', event => {
    // 按住不放的連續按鍵不重複施放 (game.js 也不會把它當成數字選單)
    if (event.defaultPrevented || event.repeat) return;
    const slot = hotbarKeySlot(event);
    if (!slot) return;
    event.preventDefault();
    useHotbarSlot(slot[0], slot[1], { fromKey: true });
});

// ===== 技能畫面的快捷鍵設定 =====
function sendHotbarEdit(payload) {
    if (gpSend('hotbar', payload)) return;
    appendOutput('<span style="color: red;">尚未連線，請稍候重新連線或重新整理頁面。</span>\n');
}

// 這一組已擺的格數 (連續擺放,也就是下一個可以放的格子)
function hotbarFilledCount(group) {
    const slots = hotbarState.data?.[HOTBAR_GROUPS[group].key] || [];
    const index = slots.findIndex(slot => !slot);
    return index < 0 ? slots.length : index;
}

// 一格:[鍵] 名稱 ×(清除);前一格是空的格子 (還不能放) 顯示停用
function hotbarEditorChip(group, index, key, slot) {
    const locked = !slot && index > hotbarFilledCount(group);
    const chip = gpEl('span', `hb-chip${slot ? '' : ' is-empty'}${locked ? ' is-disabled' : ''}`);
    if (locked) chip.title = `先設定快捷鍵 ${HOTBAR_GROUPS[group].keys[index - 1]}`;
    chip.append(gpEl('span', 'hb-chip-key', key), gpEl('span', 'hb-chip-name', slot ? slot.cnName : '空'));
    if (slot && group === 'potion') chip.append(gpEl('span', 'hb-chip-count', `×${slot.count}`));
    if (slot) {
        const clear = gpEl('button', 'hb-chip-clear', '×');
        clear.type = 'button';
        clear.title = `從快捷鍵 ${key} 移除`;
        clear.setAttribute('aria-label', clear.title);
        clear.addEventListener('click', () => sendHotbarEdit({ action: 'clear', group, index }));
        chip.append(clear);
    }
    return chip;
}

// 放進某一格的按鈕:已經在這一格時再按一次移除;同一組裡已經在別格的,伺服器會交換 / 移過來 (不重複)
// 只能放進已擺的格子或下一個空格:前一格是空的按鈕停用
function hotbarSlotButton(group, index, id) {
    const { key, keys } = HOTBAR_GROUPS[group];
    const active = hotbarState.data?.[key]?.[index]?.id === id;
    const locked = !active && index > hotbarFilledCount(group);
    const button = gpEl('button', `gp-btn hb-slot-btn${active ? ' is-active' : ''}`, keys[index]);
    button.type = 'button';
    button.disabled = locked;
    button.title = active ? `從快捷鍵 ${keys[index]} 移除` : locked ? `先設定快捷鍵 ${keys[index - 1]}` : `放入快捷鍵 ${keys[index]}`;
    button.setAttribute('aria-pressed', String(active));
    button.addEventListener('click', () => sendHotbarEdit(active
        ? { action: 'clear', group, index }
        : { action: 'set', group, index, id }));
    return button;
}

// 技能卡片右邊的 1~5 (被動技能不能施放,不列)
function hotbarAssignButtons(spellId) {
    const box = gpEl('span', 'hb-slot-btns');
    box.append(...HOTBAR_GROUPS.skill.keys.map((key, index) => hotbarSlotButton('skill', index, spellId)));
    return box;
}

function renderHotbarEditor() {
    const data = hotbarState.data;
    for (const [group, { key, keys }] of Object.entries(HOTBAR_GROUPS)) {
        const row = $(group === 'skill' ? 'hotbarEditorSkills' : 'hotbarEditorPotions');
        row.replaceChildren(...keys.map((label, index) => hotbarEditorChip(group, index, label, data?.[key]?.[index] || null)));
    }
    const choices = data?.potionChoices || [];
    const list = $('hotbarPotionChoices');
    if (!choices.length) {
        list.replaceChildren(gpEl('p', 'hb-choices-empty', '背包裡沒有藥水，買到藥水後可以放進 6、7'));
        return;
    }
    list.replaceChildren(...choices.map(potion => {
        const row = gpEl('div', 'hb-choice');
        row.append(gpEl('span', 'hb-choice-name', `${potion.cnName} ×${potion.count}`),
            ...HOTBAR_GROUPS.potion.keys.map((label, index) => hotbarSlotButton('potion', index, potion.id)));
        return row;
    }));
}
