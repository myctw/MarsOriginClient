// 遊戲面板:行囊 (背包 / 裝備)、商店 / 維修、任務日誌。由 index.html 在 game.js 之後載入
// 使用 game.js 的 $、ws、isOpen、getClientView、resetInactivityTimer、sendMessage、inputBox
// 面板上的操作按鈕送出的就是原本的文字指令 (sendMessage 會回顯,玩家看得到指令怎麼打);
// 商店 / 維修與任務日誌的資料另外用結構化訊息向伺服器要 ({ shop } / { quest },見 src/service/ui/shopUi.js、questUi.js)
// 三個面板同時只開一個 (手機畫面放不下兩個)
// 伺服器的文字 (物品名稱、任務內容) 一律以 textContent 顯示

// ============================================================
// 共用
// ============================================================
const GP_PANELS = { inventory: $('inventoryPanel'), shop: $('shopPanel'), quest: $('questPanel') };
const gpOnClose = {};

// text 可以含物品名稱的顏色標記 (game.js 的 richText:顏色照樣顯示,其他內容一律當文字)
function gpEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.append(richText(text));
    return el;
}

const gpFormat = value => Number(value || 0).toLocaleString('en-US');

function gpSend(key, payload) {
    if (!isOpen()) return false;
    ws.send(JSON.stringify({ [key]: payload, view: getClientView() }));
    resetInactivityTimer();
    return true;
}

function gpOpenPanel(name) {
    for (const [other, panel] of Object.entries(GP_PANELS)) {
        if (other !== name && !panel.hidden) gpClosePanel(other);
    }
    const panel = GP_PANELS[name];
    const wasHidden = panel.hidden;
    panel.hidden = false;
    if (wasHidden) panel.querySelector('.gp-close')?.focus({ preventScroll: true });
}

function gpClosePanel(name, { refocus = false } = {}) {
    const panel = GP_PANELS[name];
    if (panel.hidden) return;
    panel.hidden = true;
    gpOnClose[name]?.();
    if (refocus) restoreInputFocus();
}

function gpSetBanner(el, message, state = '') {
    el.hidden = !message;
    el.textContent = message || '';
    el.className = `gp-banner${state ? ` is-${state}` : ''}`;
}

// 分頁:面板的 data-tab 決定手機顯示哪一欄 (寬螢幕兩欄並排,CSS 處理)
function gpSetTab(panel, tab) {
    panel.dataset.tab = tab;
    panel.querySelectorAll('.gp-tab[data-tab]').forEach(button => {
        button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    });
}

// 需要確認的按鈕 (丟棄、放棄任務):第一次按只改成確認文字,4 秒內再按一次才執行
const gpArmed = new Map();
function gpDisarm(button) {
    clearTimeout(gpArmed.get(button));
    gpArmed.delete(button);
    button.classList.remove('is-armed');
    if (button.dataset.label) button.textContent = button.dataset.label;
}
function gpArmOrRun(button, confirmText, run) {
    if (!confirmText || gpArmed.has(button)) {
        if (gpArmed.has(button)) gpDisarm(button);
        run();
        return;
    }
    button.dataset.label = button.textContent;
    button.textContent = confirmText;
    button.classList.add('is-armed');
    gpArmed.set(button, setTimeout(() => gpDisarm(button), 4000));
}

// 送出文字指令的按鈕 (action: { label, cmd, disabled?, confirm? })
function gpCommandButton(action, className = '') {
    const button = gpEl('button', `gp-btn ${className}`.trim(), action.label);
    button.type = 'button';
    if (action.disabled) {
        button.disabled = true;
        button.title = action.disabled;
        button.textContent = `${action.label} (${action.disabled})`;
    }
    button.addEventListener('click', () => gpArmOrRun(button, action.confirm, () => sendMessage(action.cmd)));
    return button;
}

// 背包按鈕依指令種類上色:使用 (interact) 綠、穿戴 / 左手 / 右手 (wear) 藍、丟棄 (drop) 紅
function gpActionKind(action) {
    const verb = String(action?.cmd || '').split(' ')[0];
    if (verb === 'drop' || action?.confirm) return 'is-danger';
    if (verb === 'wear') return 'is-wear';
    if (verb === 'interact') return 'is-use';
    return '';
}

function gpDurability(durability) {
    if (!durability) return null;
    const [current, max] = durability;
    const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
    const bar = gpEl('span', `gp-dur${ratio < 0.4 ? ' is-low' : ratio < 0.7 ? ' is-mid' : ''}`);
    bar.title = `耐久 ${current}/${max}`;
    const fill = gpEl('i');
    fill.style.width = `${Math.round(ratio * 100)}%`;
    bar.append(fill);
    return bar;
}

// 物品名稱 (稀有星數另外上色)
function gpItemName(view) {
    const name = gpEl('span', 'gp-item-name');
    if (view.rare) name.append(gpEl('span', 'gp-rare', '*'.repeat(view.rare)));
    name.append(richText(`${view.cnName}(${view.name})`));
    if (view.count > 1) name.append(` ×${view.count}`);
    return name;
}

function gpItemMeta(view, slotLabel) {
    const meta = gpEl('span', 'gp-item-meta');
    if (slotLabel) meta.append(gpEl('span', 'gp-slot', slotLabel));
    const parts = [];
    if (view.level) parts.push(`Lv${view.level}`);
    // 裝備欄 (有 slotLabel) 的物品一定是裝備,不再寫「裝備」,一行放得下
    if (!slotLabel) parts.push(view.slotName || view.typeName);
    if (view.weaponTypeName) parts.push(view.weaponTypeName);
    if (view.bound) parts.push('綁定');
    meta.append(parts.filter(Boolean).join(' · '));
    const dur = gpDurability(view.durability);
    if (dur) meta.append(dur);
    return meta;
}

function gpItemDetail(view, extra = []) {
    const detail = gpEl('div', 'gp-item-detail');
    if (view.description) detail.append(gpEl('p', '', view.description));
    const facts = [];
    if (view.damage) facts.push(`傷害 ${view.damage[0]}~${view.damage[1]}`);
    if (view.durability) facts.push(`耐久 ${view.durability[0]}/${view.durability[1]}`);
    if (view.classLimit?.length) facts.push(`職業限制：${view.classLimit.join('、')}`);
    if (view.expireTick) facts.push(`剩餘 ${view.expireTick} 回合`);
    if (view.expiry) facts.push(view.expiry);
    if (view.recycle) facts.push(`可回收 ${view.recycle} 金幣 (回收後消失)`);
    else if (!view.sellable) facts.push(view.unsellableText || '無法販售 (已交易過)');
    if (facts.length) detail.append(gpEl('p', '', facts.join('　')));
    if (view.stats?.length) {
        const stats = gpEl('ul', 'gp-stats');
        for (const stat of view.stats) {
            stats.append(gpEl('li', '', `${stat.label} ${stat.value > 0 ? '+' : ''}${stat.value}${stat.percent ? '%' : ''}`));
        }
        detail.append(stats);
    }
    detail.append(...extra.filter(Boolean));
    return detail;
}

// 一列物品:點名稱展開說明 (展開狀態以 key 記住,重畫後保留);right 是列尾的價格 / 快捷按鈕;
// note:名稱下方的紅字 (例如商店不能買的原因;放在按鈕上會把列尾撐開)
function gpItemRow(view, { key, expanded, slotLabel = '', right = [], detailExtra = [], empty = false, note = '' }) {
    const item = gpEl('li', `gp-item${empty ? ' is-empty' : ''}`);
    const head = gpEl('div', 'gp-item-head');
    const main = gpEl('button', 'gp-item-main');
    main.type = 'button';
    if (empty) {
        main.disabled = true;
        const meta = gpEl('span', 'gp-item-meta');
        meta.append(gpEl('span', 'gp-slot', slotLabel), '（空）');
        main.append(meta);
        head.append(main);
        item.append(head);
        return item;
    }
    main.append(gpItemName(view), gpItemMeta(view, slotLabel));
    if (note) main.append(gpEl('span', 'gp-item-note', note));
    main.setAttribute('aria-expanded', String(expanded.has(key)));
    head.append(main, ...right.filter(Boolean));
    const detail = gpItemDetail(view, detailExtra);
    detail.hidden = !expanded.has(key);
    main.addEventListener('click', () => {
        const open = detail.hidden;
        detail.hidden = !open;
        main.setAttribute('aria-expanded', String(open));
        if (open) expanded.add(key); else expanded.delete(key);
    });
    item.append(head, detail);
    return item;
}

// ============================================================
// 行囊:背包 / 裝備 (資料來自 eqinv,伺服器在背包或裝備變動時推送)
// ============================================================
const inventoryState = { data: null, expanded: new Set() };

// 背包上方的展開說明:哪些地方可以增加背包格數 (內容與 score bag 相同)
function renderBagSources(b) {
    $('inventoryBagInfo').hidden = !b;
    $('inventoryBagHistory').hidden = !b?.history?.length;
    $('inventoryMailBonus').hidden = !b?.mailBonus;
    if (b?.mailBonus) $('inventoryMailBonusText').textContent = `完成信箱驗證，背包上限 +${b.mailBonus} 格！`;
    if (!b) return;
    const milestones = (b.milestones || []).map(m => gpEl('li', '', `${m.label},獲得 ${m.slots} 格背包擴充 (${m.done ? '已達成' : `${m.count}/${m.need}`})`));
    $('inventoryBagRecords').replaceChildren(...(b.history || []).map(h => gpEl('li', '', `${h.at}　${h.source} +${h.slots}`)));
    $('inventoryBagSources').replaceChildren(
        gpEl('li', '', `目前上限 ${b.max} 格:基本 ${b.base}、遊戲內容 +${b.gifted}、商會擴充 +${b.bought}。`),
        gpEl('li', '', b.next
            ? `冒險者商會擴充 (${b.tier}/${b.maxTier} 階):下一階 +${b.next.slots} 格,${gpFormat(b.next.fee)} 金幣。${b.where}。`
            : `冒險者商會擴充 (${b.tier}/${b.maxTier} 階):已經全部買完。`),
        ...milestones
    );
}

// 行囊的「前往驗證」:關掉行囊、打開設定的帳號分群,游標放在信箱欄
$('inventoryMailBonusButton').addEventListener('click', () => {
    gpClosePanel('inventory');
    setSettingsPanelOpen(true);
    const group = $('mailRow').closest('.settings-group');
    group.classList.add('is-open');
    group.querySelector('.settings-group-toggle').setAttribute('aria-expanded', 'true');
    $('mailInput').focus();
});

function renderInventoryPanel() {
    const data = inventoryState.data;
    const items = data?.items || [];
    const count = data?.capacity ? `${items.length}/${data.capacity}` : String(items.length);
    $('inventoryBagCount').textContent = count;
    $('inventoryBagCountWide').textContent = count;
    renderBagSources(data?.bag);

    const bag = $('inventoryBagList');
    bag.replaceChildren(...items.map(view => {
        const actions = view.actions || [];
        // 列尾放第一個主要操作 (使用 / 穿戴 / 左手…),其餘在展開的說明裡;
        // 手機版列尾另外放「丟棄」(網頁版由 layout-web.css 隱藏,丟棄在展開的說明裡)
        const primary = actions.find(action => !action.confirm);
        const drop = actions.find(action => gpActionKind(action) === 'is-danger');
        const buttons = gpEl('div', 'gp-actions');
        buttons.append(...actions.map(action => gpCommandButton(action, gpActionKind(action))));
        return gpItemRow(view, {
            key: view.uid,
            expanded: inventoryState.expanded,
            right: [
                primary ? gpCommandButton(primary, gpActionKind(primary) || 'is-primary') : null,
                drop ? gpCommandButton(drop, 'is-danger gp-row-drop') : null
            ],
            detailExtra: [buttons]
        });
    }));
    // 展開的說明裡加「上架」(跳到拍賣場的上架表單);綁定的物品不能交易
    [...bag.children].forEach((row, index) => {
        const view = items[index];
        if (view.bound) return;
        const button = gpEl('button', 'gp-btn ah-list-btn', '上架');
        button.type = 'button';
        button.addEventListener('click', () => ahOpenSell(view.uid));
        row.querySelector('.gp-item-detail .gp-actions')?.append(button);
    });
    $('inventoryBagEmpty').hidden = items.length > 0;

    const equip = $('inventoryEquipList');
    equip.replaceChildren(...(data?.slots || []).map(slot => {
        if (!slot.item) return gpItemRow(null, { empty: true, slotLabel: slot.slotName, expanded: inventoryState.expanded });
        const buttons = gpEl('div', 'gp-actions');
        buttons.append(...slot.actions.map(action => gpCommandButton(action)));
        return gpItemRow(slot.item, {
            key: `slot-${slot.slot}-${slot.item.uid}`,
            expanded: inventoryState.expanded,
            slotLabel: slot.slotName,
            right: slot.actions.slice(0, 1).map(action => gpCommandButton(action)),
            detailExtra: [buttons]
        });
    }));
}

function updateInventoryPanel(data) {
    inventoryState.data = data;
    // 已經不在背包裡的物品不必記住展開狀態
    const keys = new Set([...(data.items || []).map(i => i.uid), ...(data.slots || []).filter(s => s.item).map(s => `slot-${s.slot}-${s.item.uid}`)]);
    for (const key of inventoryState.expanded) if (!keys.has(key)) inventoryState.expanded.delete(key);
    if (!GP_PANELS.inventory.hidden) renderInventoryPanel();
}

function openInventoryPanel(tab = 'bag') {
    ahSwitchTab(tab);
    renderInventoryPanel();
    gpOpenPanel('inventory');
}

// ============================================================
// 商店 / 維修
// ============================================================
const shopState = { data: null, mode: '', pending: false, expanded: new Set() };
const shopBanner = $('shopPanelBanner');

function sendShop(payload) {
    if (shopState.pending) return;
    if (!gpSend('shop', payload)) {
        gpSetBanner(shopBanner, '尚未連線，請稍候再試', 'error');
        return;
    }
    shopState.pending = true;
    GP_PANELS.shop.querySelectorAll('.gp-list .gp-btn, #shopRepairAll, #shopMealBtn').forEach(button => { button.disabled = true; });
}

function shopActionButton(label, disabled, payload) {
    const button = gpEl('button', 'gp-btn is-primary', label);
    button.type = 'button';
    button.disabled = Boolean(disabled) || shopState.pending;
    if (disabled) button.title = disabled;
    button.addEventListener('click', () => sendShop(payload));
    return button;
}

function renderShop() {
    const d = shopState.data;
    $('shopPanelTitle').textContent = '商店';
    $('shopPanelSub').textContent = `${d.merchant || '商人'} · 持有 ${gpFormat(d.balance)} ${d.currency}${d.currency !== '金幣' ? `　金幣 ${gpFormat(d.gold)}` : ''}${d.discount ? `　${d.discount}` : ''}`
        + (d.inventory?.max ? `　背包 ${d.inventory.used}/${d.inventory.max}` : '');
    $('shopTrade').hidden = false;
    $('shopRepair').hidden = true;
    $('shopTabBuy').hidden = !d.canBuy;
    $('shopTabSell').hidden = !d.canSell;

    // 餐廳吃飽飯:{ price, disabled? } (伺服器 shopUi.getMealView)
    const meal = d.meal;
    $('shopMeal').hidden = !meal;
    if (meal) {
        $('shopMealNote').textContent = meal.disabled
            || `吃一頓飽飯 ${gpFormat(meal.price)} 金幣：補滿飽食度與口渴度，用餐 30 秒無法動彈 (被攻擊會中斷)`;
        $('shopMealNote').classList.toggle('is-error', Boolean(meal.disabled));
        $('shopMealBtn').disabled = Boolean(meal.disabled) || shopState.pending;
    }

    $('shopBuyList').replaceChildren(...(d.buy || []).map(view => gpItemRow(view, {
        key: `buy-${view.key}`,
        expanded: shopState.expanded,
        // limitText:流浪商人的每日限購 (今日剩 n/m)
        right: [view.limitText ? gpEl('span', 'gp-item-meta', view.limitText) : null,
            gpEl('span', 'gp-price', `${gpFormat(view.price)}`),
            shopActionButton('買', view.disabled, { action: 'buy', key: view.key })].filter(Boolean),
        // 不能買的原因 (聲望不足、已買過、金幣不足、背包已滿…) 用紅字放在名稱下方
        note: view.disabled || '',
        detailExtra: [view.limitDetail ? gpEl('p', '', view.limitDetail) : null,
            view.equipped ? gpEl('p', 'gp-compare', `目前穿著：${view.equipped.label} (Lv${view.equipped.level})`) : null]
    })));
    $('shopBuyEmpty').hidden = (d.buy || []).length > 0;

    $('shopSellList').replaceChildren(...(d.sell || []).map(view => gpItemRow(view, {
        key: `sell-${view.uid}`,
        expanded: shopState.expanded,
        right: [gpEl('span', 'gp-price', `${gpFormat(view.price)}`), shopActionButton(view.recycle ? '回收' : '賣', '', { action: 'sell', uid: view.uid }),
            ...(view.count > 1 ? [shopActionButton('全部', '', { action: 'sell', uid: view.uid, all: true })] : [])]
    })));
    $('shopSellCount').textContent = d.canSell ? `(${(d.sell || []).length})` : '';
    $('shopSellEmpty').hidden = (d.sell || []).length > 0;
    $('shopSellEmpty').textContent = d.canSell ? '身上沒有可以賣的物品' : '這位商人不收購物品';
}

function renderRepair() {
    const d = shopState.data;
    $('shopPanelTitle').textContent = '鐵匠維修';
    $('shopPanelSub').textContent = `${d.smith || '鐵匠'} · 持有 ${gpFormat(d.gold)} 金幣${d.discount ? `　${d.discount}` : ''}`;
    $('shopTrade').hidden = true;
    $('shopRepair').hidden = false;
    const items = d.items || [];
    const coupon = d.coupon ? `持有修裝折價券：下一次維修打 ${Math.round(d.coupon.rate * 10)} 折並用掉一張。` : '';
    $('shopRepairNote').textContent = items.length ? `${items.length} 件裝備需要維修。${coupon}` : coupon;
    const all = $('shopRepairAll');
    all.textContent = items.length ? `全部維修 (${gpFormat(d.totalPrice)} 金幣)` : '全部維修';
    all.disabled = !items.length || shopState.pending || d.gold < d.totalPrice;
    all.title = d.gold < d.totalPrice ? '金幣不足' : '';
    $('shopRepairList').replaceChildren(...items.map(view => gpItemRow(view, {
        key: `repair-${view.uid}`,
        expanded: shopState.expanded,
        right: [gpEl('span', 'gp-price', `${gpFormat(view.price)}`),
            shopActionButton('維修', d.gold < view.price ? '金幣不足' : '', { action: 'repair', uid: view.uid })]
    })));
    $('shopRepairEmpty').hidden = items.length > 0;
}

function updateShopPanel(data) {
    if (data.action === 'shop' || data.action === 'repair') {
        // buy / sell / repair 指令打開,或畫面開著時的更新 (伺服器只在畫面開著時推送,關閉時前端會通知伺服器)
        const opening = data.action !== shopState.mode || GP_PANELS.shop.hidden;
        shopState.data = data;
        shopState.mode = data.action;
        shopState.pending = false;
        GP_PANELS.shop.dataset.mode = data.action;
        if (data.action === 'shop') {
            const tab = data.tab && (data.tab === 'sell' ? data.canSell : data.canBuy) ? data.tab : (data.canBuy ? 'buy' : 'sell');
            if (opening || !GP_PANELS.shop.dataset.tab) gpSetTab(GP_PANELS.shop, tab);
            renderShop();
        } else {
            delete GP_PANELS.shop.dataset.tab;
            renderRepair();
        }
        gpSetBanner(shopBanner, data.message || '', data.message ? 'ok' : '');
        gpOpenPanel('shop');
    } else if (data.action === 'error') {
        shopState.pending = false;
        if (data.close) {
            gpClosePanel('shop');
            return;
        }
        if (GP_PANELS.shop.hidden) return;
        gpSetBanner(shopBanner, data.message || '操作失敗', 'error');
        if (shopState.mode === 'shop') renderShop(); else if (shopState.mode === 'repair') renderRepair();
    } else if (data.action === 'close') {
        gpClosePanel('shop');
    }
}

gpOnClose.shop = () => {
    shopState.pending = false;
    gpSend('shop', { action: 'close' });
};

// ============================================================
// 任務日誌
// ============================================================
const questState = { data: null, tab: 'active' };
const QUEST_PERIOD = { daily: ['每日', 'is-daily'], weekly: ['每週', 'is-weekly'] };

function questCard(quest, kind) {
    const card = gpEl('li', `gp-item gp-quest${quest.main ? ' is-main' : ''}`);
    const head = gpEl('div', 'gp-quest-head');
    head.append(gpEl('h3', 'gp-quest-title', quest.title));
    if (quest.main) head.append(gpEl('span', 'gp-badge is-main', '主要任務'));
    const period = QUEST_PERIOD[quest.period];
    if (quest.badge) head.append(gpEl('span', 'gp-badge is-hero', quest.badge));
    if (period) head.append(gpEl('span', `gp-badge ${period[1]}`, period[0]));
    if (quest.level) head.append(gpEl('span', 'gp-badge', `Lv${quest.level}`));
    if (kind === 'active' && quest.stageCount) head.append(gpEl('span', 'gp-item-meta', `階段 ${Math.min(quest.stageIndex, quest.stageCount)}/${quest.stageCount}`));
    if (kind === 'active' && quest.objective && quest.objective.type === 'puzzle') head.append(gpEl('span', 'gp-badge is-puzzle', '謎題'));
    card.append(head);

    if (kind === 'done') {
        card.append(gpEl('p', 'gp-quest-hint', quest.time ? `完成於 ${quest.time}` : '已完成'));
        return card;
    }
    if (kind === 'available') {
        card.append(gpEl('p', 'gp-quest-content', quest.summary));
        card.append(gpEl('p', 'gp-quest-hint', `委託人：${quest.giver}`));
    } else {
        card.append(gpEl('p', 'gp-quest-content', quest.content));
        const o = quest.objective;
        // 一個階段有多個目標 (例如兩種怪,不限順序) 時每個目標一條進度
        const progressList = Array.isArray(quest.objectives) && quest.objectives.length ? quest.objectives : [o];
        for (const item of progressList) {
            // count:冒險者公會任務的進度 (伺服器給好文字 label)
            if (!item || !['kill', 'give', 'count'].includes(item.type)) continue;
            const progress = gpEl('div', 'gp-progress');
            const bar = gpEl('span', 'gp-progress-bar');
            const fill = gpEl('i');
            fill.style.width = `${Math.round((item.progress / Math.max(1, item.required)) * 100)}%`;
            bar.append(fill);
            const label = item.type === 'count' ? item.label
                : item.type === 'kill' ? `擊殺 ${item.target} ${item.progress}/${item.required}` : `交出 ${item.item} ${item.progress}/${item.required}（身上 ${item.owned}）`;
            progress.append(gpEl('span', '', label), bar);
            card.append(progress);
        }
        // 謎題:伺服器不給目標與按鈕;只在第 1 階段 (謎題起點) 說明這是謎題,進到下一階段就不再顯示
        if (o && o.type === 'puzzle' && quest.puzzleStart) card.append(gpEl('p', 'gp-quest-hint', '這是謎題：沒有目標清單，線索藏在文字裡'));
        if (!quest.action && o && (o.type === 'whisper' || o.type === 'give')) {
            const where = o.type === 'whisper' ? `${o.target} 不在這裡` : (o.type === 'give' && !o.owned ? `身上還沒有${o.item}` : '收件人不在這裡');
            card.append(gpEl('p', 'gp-quest-hint', where));
        }
    }
    const actions = gpEl('div', 'gp-actions');
    if (kind === 'active' && quest.drop) actions.append(gpCommandButton({ ...quest.drop, confirm: '再按一次放棄' }, 'is-danger'));
    if (quest.action) actions.append(gpCommandButton(quest.action, 'is-primary'));
    if (actions.childElementCount) card.append(actions);
    return card;
}

// 分頁內容:[任務, 卡片樣式]。主要任務 (進行中 / 這裡可接 / 已完成) 只列在「主要任務」分頁,其他分頁只列一般任務
function questEntries(d, tab) {
    if (tab === 'main') return ['active', 'available', 'done'].flatMap(kind => d[kind].filter(q => q.main).map(quest => [quest, kind]));
    return d[tab].filter(q => !q.main).map(quest => [quest, tab]);
}

function renderQuestPanel() {
    const d = questState.data || { available: [], active: [], done: [] };
    for (const [tab, id] of [['main', 'questCountMain'], ['available', 'questCountAvailable'], ['active', 'questCountActive'], ['done', 'questCountDone']]) {
        const count = questEntries(d, tab).length;
        $(id).textContent = count ? `(${count})` : '';
    }
    gpSetTab(GP_PANELS.quest, questState.tab);
    $('questDoneNote').hidden = questState.tab !== 'done';
    const list = questEntries(d, questState.tab);
    $('questList').replaceChildren(...list.map(([quest, kind]) => questCard(quest, kind)));
    const empty = { main: '還沒有主要任務', available: '這裡沒有可以接的任務', active: '目前沒有進行中的任務', done: '還沒有完成過任務' };
    $('questEmpty').hidden = list.length > 0;
    $('questEmpty').textContent = questState.data ? empty[questState.tab] : '讀取中…';
}

function updateQuestPanel(data) {
    if (data.action === 'open') {
        // 眼前有主要任務可接時先開主要任務;其次一般任務的可接、進行中,只剩主要任務時也開它
        const count = tab => questEntries(data, tab).length;
        questState.tab = data.available.some(q => q.main && q.action && !q.action.disabled) ? 'main'
            : count('available') ? 'available' : (count('active') || !count('main') ? 'active' : 'main');
    } else if (GP_PANELS.quest.hidden) {
        return;
    }
    questState.data = data;
    renderQuestPanel();
    if (data.action === 'open') gpOpenPanel('quest');
}

function openQuestPanel() {
    if (!gpSend('quest', { action: 'open' })) {
        appendOutput('<span class="c-red">尚未連線，請稍候重新連線或重新整理頁面。</span>\n');
    }
}

gpOnClose.quest = () => gpSend('quest', { action: 'close' });

// ============================================================
// 事件
// ============================================================
// 快捷列的「狀態」「物品」「任務」「技能」「社交」「活動」(狀態、技能、社交、活動的面板在 charpanels.js,點擊時才查找);
// 「狀態」打開角色畫面 (網頁版與手機版相同),稱號、貨幣是角色畫面的子頁面 (charpanels.js 的 cp-char-nav);
// 「社交」打開名單,聲望、留言是社交畫面的子頁面 (charpanels.js 的 cp-social-nav;留言板看板由伺服器開啟);
// 裝備在「物品」打開的行囊裡切換分頁
// 純文字模式改送文字指令 (會回顯):物品同時送 inventory 與 equipment,技能同時送 spell 與 spell help,社交送 who 並提示聲望、留言板的指令
const QUICK_PANEL_TEXT = { inventory: ['inventory', 'equipment'], spell: ['spell', 'spell help'], social: ['who'] };
const QUICK_PANEL_TEXT_HINT = { social: '聲望與公會等級：guild　留言板：board' };
const QUICK_PANEL_OPEN = {
    inventory: () => openInventoryPanel('bag'),
    equipment: () => openInventoryPanel('equip'),
    quest: () => openQuestPanel(),
    spell: () => openSpellPanel(),
    social: () => openSocialSubpage('who'),
    activity: () => openActivityPanel(),
    score: () => openStatusPanel()
};
document.querySelectorAll('#quickBarItems [data-panel]').forEach(button => {
    button.addEventListener('click', () => {
        const panel = button.dataset.panel;
        if (isTextMode) {
            (QUICK_PANEL_TEXT[panel] || [panel]).forEach(cmd => sendMessage(cmd));
            if (QUICK_PANEL_TEXT_HINT[panel]) appendOutput(`${QUICK_PANEL_TEXT_HINT[panel]}\n`);
            return;
        }
        QUICK_PANEL_OPEN[panel]?.();
    });
});
GP_PANELS.inventory.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => ahSwitchTab(tab.dataset.tab)));
GP_PANELS.shop.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => gpSetTab(GP_PANELS.shop, tab.dataset.tab)));
GP_PANELS.quest.querySelectorAll('.gp-tab').forEach(tab => tab.addEventListener('click', () => {
    questState.tab = tab.dataset.tab;
    renderQuestPanel();
}));
$('shopRepairAll').addEventListener('click', () => sendShop({ action: 'repairAll' }));
$('shopMealBtn').addEventListener('click', () => sendShop({ action: 'meal' }));
for (const name of Object.keys(GP_PANELS)) {
    GP_PANELS[name].querySelector('.gp-close').addEventListener('click', () => gpClosePanel(name, { refocus: true }));
    GP_PANELS[name].addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        gpClosePanel(name, { refocus: true });
    });
}

// ============================================================
// 拍賣場 (行囊的第三個分頁;資料是 { type: 'auction' },見 src/service/ui/auctionUi.js)
// 分類篩選、翻頁、上架表單在前端;直購、出價、撤下、廣告、上架都送文字指令 (auction …)
// ============================================================
const AH_PAGE_SIZE = 20;
const AH_CATEGORIES = [['', '全部'], ['equip', '裝備'], ['food', '食物'], ['potion', '藥水'], ['elixir', '藥劑'], ['material', '原料']];
const AH_FOOD_SUBS = [['', '全部'], ['food', '食物'], ['drink', '飲料'], ['mixed', '混合']];
const ahState = {
    data: null, receivedAt: 0, watching: false,
    view: 'browse', adTimer: 0, category: '', sub: '', usable: false, page: 1,
    bids: new Map(), sell: { uid: '', count: 1, buyout: '', startBid: '', days: 3 },
    expanded: new Set()
};

// 切換行囊的分頁;離開拍賣場時告訴伺服器不用再推送
function ahSwitchTab(tab) {
    gpSetTab(GP_PANELS.inventory, tab);
    if (tab !== 'auction') { ahStopWatching(); return; }
    ahState.watching = true;
    gpSend('auction', { action: 'refresh' });
    renderAuction();
}

function ahStopWatching() {
    if (!ahState.watching) return;
    ahState.watching = false;
    gpSend('auction', { action: 'close' });
}
gpOnClose.inventory = () => ahStopWatching();

function updateAuctionPanel(data) {
    ahState.data = data;
    ahState.receivedAt = Date.now();
    // 廣告冷卻結束時重畫,讓按鈕恢復可按
    clearTimeout(ahState.adTimer);
    if (data.account.adCooldownMs > 0) {
        ahState.adTimer = setTimeout(() => {
            if (!GP_PANELS.inventory.hidden && GP_PANELS.inventory.dataset.tab === 'auction') renderAuction();
        }, data.account.adCooldownMs + 100);
    }
    if (data.action === 'open') {
        ahState.watching = true;
        ahState.view = 'browse';
        ahState.page = 1;
        gpSetTab(GP_PANELS.inventory, 'auction');
        renderInventoryPanel();
        gpOpenPanel('inventory');
    }
    if (!GP_PANELS.inventory.hidden && GP_PANELS.inventory.dataset.tab === 'auction') renderAuction();
}

// 背包分頁的「上架」:跳到上架表單並選好物品
function ahOpenSell(uid) {
    ahState.view = 'sell';
    ahState.sell = { uid, count: 1, buyout: '', startBid: '', days: ahState.data?.rules?.defaultDays || 3 };
    ahSwitchTab('auction');
}

function ahRemaining(expiresAt) {
    const now = ahState.data.now + (Date.now() - ahState.receivedAt);
    const minutes = Math.max(0, Math.floor((expiresAt - now) / 60000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    if (days > 0) return `${days}天${hours}時`;
    return hours > 0 ? `${hours}時${minutes % 60}分` : `${minutes % 60}分`;
}

function ahChips(container, options, current, pick) {
    container.replaceChildren(...options.map(([key, label]) => {
        const chip = gpEl('button', 'ah-chip', label);
        chip.type = 'button';
        chip.dataset.key = key;
        chip.setAttribute('aria-pressed', String(key === current));
        chip.addEventListener('click', () => pick(key));
        return chip;
    }));
}

// 數字欄位:field 用來在重畫後找回焦點
function ahNumber(field, value, placeholder, onInput) {
    const input = gpEl('input', 'ah-input');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = '1';
    input.dataset.field = field;
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.addEventListener('input', () => onInput(input.value));
    return input;
}

function ahButton(label, className, confirm, run, disabled = '') {
    const button = gpEl('button', `gp-btn ${className}`.trim(), label);
    button.type = 'button';
    button.disabled = Boolean(disabled);
    if (disabled) button.title = disabled;
    button.addEventListener('click', () => gpArmOrRun(button, confirm, run));
    return button;
}

function ahListingRow(listing) {
    const price = gpEl('span', 'ah-price');
    price.append(gpEl('span', 'gp-price', `直購 ${gpFormat(listing.buyout)}`));
    if (listing.startBid) {
        price.append(gpEl('span', 'gp-item-meta', listing.bid ? `出價 ${gpFormat(listing.bid)}` : `起標 ${gpFormat(listing.startBid)}`));
    }
    price.append(gpEl('span', 'gp-item-meta', `剩 ${ahRemaining(listing.expiresAt)}`));
    const row = gpItemRow(listing.item, {
        key: `ah-${listing.id}`,
        expanded: ahState.expanded,
        right: [price],
        detailExtra: [gpEl('p', 'gp-compare', `編號 #${listing.id}　賣家：${listing.seller}`)]
    });

    const actions = gpEl('div', 'ah-actions');
    if (listing.mine) {
        const gold = ahState.data.gold;
        const cooling = ahState.data.account.adCooldownMs - (Date.now() - ahState.receivedAt) > 0;
        actions.append(gpEl('span', 'gp-item-meta', listing.bid ? '有人出價，不能撤下' : '無人出價'));
        // 廣告只放在「我的拍賣」
        if (ahState.view === 'mine') {
            actions.append(ahButton(`廣告 ${gpFormat(listing.adFee)}`, 'is-wear', `確認花 ${gpFormat(listing.adFee)} 打廣告？`,
                () => sendMessage(`auction ad ${listing.id}`), gold < listing.adFee ? '金幣不足' : cooling ? '廣告冷卻中' : ''));
        }
        actions.append(
            ahButton('撤下', 'is-danger', listing.bid ? '' : '確認撤下 (上架費不退)',
                () => sendMessage(`auction cancel ${listing.id}`), listing.bid ? '已經有人出價' : ''));
    } else if (listing.ownAccount) {
        actions.append(gpEl('span', 'gp-item-meta', `同帳號的 ${listing.seller} 上架`));
    } else {
        const gold = ahState.data.gold + (listing.leading ? listing.bid : 0);
        actions.append(ahButton(`直購 ${gpFormat(listing.buyout)}`, 'is-primary', `確認直購 ${gpFormat(listing.buyout)}？`,
            () => sendMessage(`auction buy ${listing.id}`), gold < listing.buyout ? '金幣不足' : ''));
        if (listing.leading) {
            actions.append(gpEl('span', 'gp-item-meta', `你出價 ${gpFormat(listing.bid)} (最高)`));
        } else if (listing.startBid) {
            const value = ahState.bids.get(listing.id) ?? listing.minBid;
            const input = ahNumber(`bid-${listing.id}`, value, `出價 (最低 ${listing.minBid})`,
                text => ahState.bids.set(listing.id, text));
            actions.append(input, ahButton('出價', 'is-wear', '', () => {
                const amount = Math.floor(Number(input.value));
                ahState.bids.delete(listing.id);
                if (amount > 0) sendMessage(`auction bid ${listing.id} ${amount}`);
            }));
        }
    }
    row.append(actions);
    return row;
}

const ahHeading = text => gpEl('li', 'ah-head', text);

function ahRenderBrowse() {
    const all = ahState.data.listings;
    ahChips($('ahFilters'), AH_CATEGORIES, ahState.category, key => {
        Object.assign(ahState, { category: key, sub: '', page: 1 });
        renderAuction();
    });
    const subs = $('ahSubFilters');
    if (ahState.category === 'food') {
        ahChips(subs, AH_FOOD_SUBS, ahState.sub, key => {
            Object.assign(ahState, { sub: key, page: 1 });
            renderAuction();
        });
    } else if (ahState.category === 'equip') {
        ahChips(subs, [['usable', ahState.usable ? '☑ 只看可用' : '☐ 只看可用']], ahState.usable ? 'usable' : '', () => {
            Object.assign(ahState, { usable: !ahState.usable, page: 1 });
            renderAuction();
        });
    } else {
        subs.replaceChildren();
    }
    const list = all.filter(listing => (!ahState.category || listing.category === ahState.category)
        && (ahState.category !== 'food' || !ahState.sub || listing.sub === ahState.sub)
        && (ahState.category !== 'equip' || !ahState.usable || listing.usable));
    const pages = Math.max(1, Math.ceil(list.length / AH_PAGE_SIZE));
    ahState.page = Math.min(ahState.page, pages);
    $('ahPager').hidden = pages <= 1;
    $('ahPage').textContent = `${ahState.page} / ${pages}`;
    $('ahPrev').disabled = ahState.page <= 1;
    $('ahNext').disabled = ahState.page >= pages;
    return {
        rows: list.slice((ahState.page - 1) * AH_PAGE_SIZE, ahState.page * AH_PAGE_SIZE).map(ahListingRow),
        empty: '目前沒有商品'
    };
}

function ahRenderMine() {
    const { listings, account } = ahState.data;
    const own = listings.filter(listing => listing.ownAccount);
    const bidding = listings.filter(listing => listing.leading);
    return {
        rows: [
            ahHeading(account.verified ? `我掛的 (帳號 ${account.used}/${account.max})` : '我掛的'),
            ...(own.length ? own.map(ahListingRow) : [ahHeading('沒有上架中的商品')]),
            ahHeading('我出價中的'),
            ...(bidding.length ? bidding.map(ahListingRow) : [ahHeading('沒有')])
        ],
        empty: ''
    };
}

// 上架表單 (展開在選到的背包物品底下)
function ahSellForm(view) {
    const { rules, account } = ahState.data;
    const form = gpEl('div', 'ah-form');
    const sell = ahState.sell;
    const preview = gpEl('p', 'ah-preview');
    const ahCount = () => Math.min(view.maxCount, Math.max(1, Math.floor(Number(sell.count)) || 1));
    const feeOf = days => Math.max(rules.minFee, Math.floor(view.value * ahCount() * rules.feeRate)) * rules.durations[days];
    const days = gpEl('div', 'ah-chips');
    const submit = ahButton('確認上架', 'is-primary', '', () => {
        const buyout = Math.floor(Number(sell.buyout));
        const startBid = Math.floor(Number(sell.startBid));
        const count = ahCount();
        sendMessage(`auction sell ${view.keyword} ${buyout} ${sell.days}`
            + (startBid > 0 ? ` bid ${startBid}` : '') + (count > 1 ? ` x${count}` : ''));
        ahState.sell = { uid: '', count: 1, buyout: '', startBid: '', days: sell.days };
    });
    const refresh = () => {
        ahChips(days, Object.keys(rules.durations).map(d => [d, `${d}天 ${gpFormat(feeOf(d))}`]), String(sell.days), key => {
            sell.days = Number(key);
            refresh();
        });
        const buyout = Math.floor(Number(sell.buyout)) || 0;
        const startBid = Math.floor(Number(sell.startBid)) || 0;
        const cut = Math.round(buyout * rules.cutRate);
        const fee = feeOf(sell.days);
        let problem = '';
        if (buyout <= 0) problem = '請輸入直購價';
        else if (startBid && startBid >= buyout) problem = '起標價要低於直購價';
        else if (ahState.data.gold < fee) problem = '金幣不足以支付上架費';
        else if (account.used >= account.max) problem = `帳號已上架 ${account.max} 件`;
        preview.textContent = problem || `上架費 ${gpFormat(fee)}　售出佣金 ${gpFormat(cut)} → 實收 ${gpFormat(buyout - cut)}`;
        submit.disabled = Boolean(problem);
    };
    const field = (label, input) => {
        const wrap = gpEl('label', 'ah-field');
        wrap.append(gpEl('span', '', label), input);
        return wrap;
    };
    const input = (name, placeholder) => ahNumber(`sell-${name}`, sell[name], placeholder, text => { sell[name] = text; refresh(); });
    if (view.maxCount > 1) form.append(field(`數量 (最多 ${view.maxCount})`, input('count', '數量')));
    form.append(field('直購價', input('buyout', '整筆價格')), field('起標價', input('startBid', '選填')), days, preview, submit);
    refresh();
    return form;
}

function ahRenderSell() {
    const { bag, rules, level, account } = ahState.data;
    let note = '';
    if (level < rules.listLevel) note = `需要達到等級 ${rules.listLevel} 才能上架物品。`;
    else if (!account.verified) note = '請先完成信箱驗證才能上架 (指令：config mail <信箱>，或到冒險者設定)。';
    if (note) return { rows: [], empty: '', note };
    return {
        note: `帳號已上架 ${account.used}/${account.max}。點物品設定價格。`,
        empty: '背包是空的',
        rows: bag.map(view => {
            const selected = !view.reason && view.uid === ahState.sell.uid;
            const row = gpEl('li', `gp-item${view.reason ? ' ah-locked' : ''}`);
            const head = gpEl('div', 'gp-item-head');
            const main = gpEl('button', 'gp-item-main');
            main.type = 'button';
            main.disabled = Boolean(view.reason);
            main.setAttribute('aria-expanded', String(selected));
            main.append(gpItemName(view), gpItemMeta(view, ''));
            head.append(main);
            if (view.reason) head.append(gpEl('span', 'gp-item-meta', view.reason));
            main.addEventListener('click', () => {
                ahState.sell = { uid: selected ? '' : view.uid, count: view.maxCount, buyout: '', startBid: '', days: ahState.sell.days };
                renderAuction();
            });
            row.append(head);
            if (selected) row.append(ahSellForm(view));
            return row;
        })
    };
}

function renderAuction() {
    const root = $('inventoryAuction');
    root.querySelectorAll('#ahViews .ah-chip').forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.view === ahState.view)));
    const browsing = ahState.view === 'browse';
    $('ahFilters').hidden = !browsing;
    $('ahSubFilters').hidden = !browsing;
    if (!ahState.data) {
        $('ahList').replaceChildren();
        $('ahEmpty').hidden = false;
        $('ahEmpty').textContent = '讀取中…';
        return;
    }
    // 重畫時保留正在輸入的欄位與清單捲動位置
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset.field : '';
    const scroll = $('ahList').scrollTop;
    $('ahGold').textContent = `金幣 ${gpFormat(ahState.data.gold)}`;
    if (!browsing) $('ahPager').hidden = true;
    const view = browsing ? ahRenderBrowse() : ahState.view === 'mine' ? ahRenderMine() : ahRenderSell();
    $('ahNote').hidden = !view.note;
    $('ahNote').textContent = view.note || '';
    $('ahList').replaceChildren(...view.rows);
    $('ahList').scrollTop = scroll;
    $('ahEmpty').hidden = view.rows.length > 0 || !view.empty;
    $('ahEmpty').textContent = view.empty;
    if (focused) root.querySelector(`[data-field="${focused}"]`)?.focus({ preventScroll: true });
}

$('ahViews').querySelectorAll('.ah-chip').forEach(chip => chip.addEventListener('click', () => {
    ahState.view = chip.dataset.view;
    ahState.page = 1;
    renderAuction();
}));
$('ahPrev').addEventListener('click', () => { ahState.page -= 1; $('ahList').scrollTop = 0; renderAuction(); });
$('ahNext').addEventListener('click', () => { ahState.page += 1; $('ahList').scrollTop = 0; renderAuction(); });
