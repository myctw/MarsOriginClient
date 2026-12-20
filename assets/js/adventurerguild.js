// 冒險者商會的畫面 (各王國主城的服務生,adventurerGuild 指令)。由 index.html 在 game.js 之後載入
// 使用 game.js 的 $、ws、isOpen、getClientView、resetInactivityTimer
// 伺服器送 { type: 'adventurerGuild', action }:
//   locker  { capacity, baseCapacity, guildBonus, repBonus, subBonus, overCapacity, gold, storedGold, inventoryMax, locker: [物品], inventory: [物品],
//             subscription: { level, paidUntil, renew, periodDays, levels: [{ level, slots, fee }] } | null, message?, warn? }  寄物櫃畫面
//             warn:message 是超過格數的警告 (紅色)
//   bag     { tier, maxTier, gold, inventoryMax, bonus, tiers: [{ tier, slots, total, fee }], title, message? }  背包擴充畫面
//           購買送 { adventurerGuild: { action: 'buyBag', tier } } (按兩次確認)
//   error   { message, close }
//   物品 { uid, label, count, locked?, reason? }
// 點選物品在兩區之間移動 (只改畫面),按儲存 / 確認才送出結構化訊息:
//   { adventurerGuild: { action: 'applyLocker', deposit: [uid], withdraw: [uid] } }
// 存款、訂閱與購買立即送出 (訂閱 / 取消續訂 / 購買要按兩次確認):
//   { adventurerGuild: { action: 'depositGold' | 'withdrawGold', amount } }
//   { adventurerGuild: { action: 'subscribe', level } }、{ adventurerGuild: { action: 'cancelSubscription' } }
const adventurerGuildPanel = $('adventurerGuildPanel');
const adventurerGuildConfirm = $('adventurerGuildConfirm');
const adventurerGuildBanner = $('adventurerGuildBanner');

const adventurerGuild = {
    mode: '',            // 'locker' | 'bag'
    data: null,          // 伺服器送來的原始資料
    left: [],            // 寄物櫃
    right: [],           // 背包
    pending: false
};

const adventurerGuildFormat = value => Number(value || 0).toLocaleString('en-US');

function sendAdventurerGuild(payload) {
    if (!isOpen()) return false;
    ws.send(JSON.stringify({ adventurerGuild: payload, view: getClientView() }));
    resetInactivityTimer();
    return true;
}

function setAdventurerGuildBanner(message, state = '') {
    adventurerGuildBanner.hidden = !message;
    adventurerGuildBanner.textContent = message || '';
    adventurerGuildBanner.className = `adventurerguild-banner${state ? ` is-${state}` : ''}`;
}

// 寄物櫃模式:原本在寄物櫃、現在在背包的物品 = 取出
function adventurerGuildWithdrawUids() {
    const original = new Set(adventurerGuild.data.locker.map(i => i.uid));
    return adventurerGuild.right.filter(i => original.has(i.uid)).map(i => i.uid);
}

function adventurerGuildDepositUids() {
    const original = new Set(adventurerGuild.data.inventory.map(i => i.uid));
    return adventurerGuild.left.filter(i => original.has(i.uid)).map(i => i.uid);
}

function adventurerGuildCost() {
    if (!adventurerGuild.data) return 0;
    const fees = new Map(adventurerGuild.data.locker.map(i => [i.uid, i.fee]));
    return adventurerGuildWithdrawUids().reduce((sum, uid) => sum + fees.get(uid), 0);
}

function adventurerGuildChanged() {
    if (!adventurerGuild.data) return false;
    return adventurerGuildWithdrawUids().length > 0 || adventurerGuildDepositUids().length > 0;
}

function adventurerGuildItemLabel(item) {
    const fee = item.fee ? `取出 ${adventurerGuildFormat(item.fee)} 金幣` : '';
    return { main: item.label, sub: [item.count > 1 ? `×${item.count}` : '', fee, item.reason || ''].filter(Boolean).join('・') };
}

function renderAdventurerGuildList(listEl, items, side) {
    listEl.textContent = '';
    if (items.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'adventurerguild-empty';
        empty.textContent = '(空)';
        listEl.appendChild(empty);
        return;
    }
    items.forEach((item, index) => {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'adventurerguild-item';
        const { main, sub } = adventurerGuildItemLabel(item);
        const mainEl = document.createElement('span');
        mainEl.className = 'adventurerguild-item-main';
        setRichText(mainEl, main);
        const subEl = document.createElement('span');
        subEl.className = 'adventurerguild-item-sub';
        subEl.textContent = sub;
        button.append(mainEl, subEl);
        const moved = (side === 'left') !== adventurerGuild.data.locker.some(i => i.uid === item.uid);
        if (moved) button.classList.add('is-moved');
        if (item.locked) {
            button.disabled = true;
            button.title = item.reason || '';
        }
        const target = side === 'left' ? '背包' : '寄物櫃';
        button.setAttribute('aria-label', `${main}，移到${target}`);
        button.addEventListener('click', () => moveAdventurerGuildItem(side, index));
        li.appendChild(button);
        listEl.appendChild(li);
    });
}

function moveAdventurerGuildItem(side, index) {
    if (adventurerGuild.pending) return;
    const from = side === 'left' ? adventurerGuild.left : adventurerGuild.right;
    const to = side === 'left' ? adventurerGuild.right : adventurerGuild.left;
    const item = from[index];
    if (!item || item.locked) return;
    let error = '';
    if (side === 'right') {
        // 移入寄物櫃:檢查格數
        if (adventurerGuild.left.length >= adventurerGuild.data.capacity) error = `寄物櫃只有 ${adventurerGuild.data.capacity} 格`;
    } else if (adventurerGuild.data.inventoryMax && adventurerGuild.right.length >= adventurerGuild.data.inventoryMax) {
        error = `背包只能放 ${adventurerGuild.data.inventoryMax} 件`;
    }
    if (error) {
        setAdventurerGuildBanner(error, 'error');
        return;
    }
    from.splice(index, 1);
    to.push(item);
    setAdventurerGuildBanner('');
    renderAdventurerGuild();
}

function renderAdventurerGuild() {
    const d = adventurerGuild.data;
    $('adventurerGuildBagBox').hidden = adventurerGuild.mode !== 'bag';
    if (adventurerGuild.mode === 'bag') {
        renderAdventurerGuildBag();
        return;
    }
    $('adventurerGuildTitle').textContent = "冒險者寄物櫃";
    $('adventurerGuildSub').textContent = "冒險者商會・Adventurer's Locker (帳號共用)";
    $('adventurerGuildLeftName').textContent = '寄物櫃';
    $('adventurerGuildRightName').textContent = '背包';
    $('adventurerGuildLeftCount').textContent = `${adventurerGuild.left.length}/${d.capacity}`;
    $('adventurerGuildRightCount').textContent = `${adventurerGuild.right.length}/${d.inventoryMax ?? '-'}`;
    $('adventurerGuildNote').textContent = '點選物品即可在寄物櫃與背包之間移動，按「確認」才生效。存入免費；取出每件收物品價值 10% (最低 100 金幣)。已綁定的物品不能存入。';
    renderAdventurerGuildList($('adventurerGuildLeftList'), adventurerGuild.left, 'left');
    renderAdventurerGuildList($('adventurerGuildRightList'), adventurerGuild.right, 'right');

    const cost = adventurerGuildCost();
    const enough = (d.gold || 0) >= cost;
    $('adventurerGuildCost').textContent = adventurerGuildFormat(cost);
    $('adventurerGuildCost').classList.toggle('is-short', !enough);
    $('adventurerGuildGold').textContent = adventurerGuildFormat(d.gold);
    adventurerGuildConfirm.textContent = adventurerGuild.pending ? '處理中…' : '確認';
    adventurerGuildConfirm.disabled = adventurerGuild.pending || !adventurerGuildChanged() || !enough;
    $('adventurerGuildReset').disabled = adventurerGuild.pending || !adventurerGuildChanged();
    if (adventurerGuildChanged() && !enough) setAdventurerGuildBanner(`金幣不足，需要 ${adventurerGuildFormat(cost)} 金幣`, 'error');
    renderAdventurerGuildGold();
    renderAdventurerGuildSubscription();
}

// ---------- 寄物櫃存款 ----------
function renderAdventurerGuildGold() {
    const box = $('adventurerGuildGoldBox');
    box.hidden = adventurerGuild.mode !== 'locker';
    if (box.hidden) return;
    $('adventurerGuildStored').textContent = adventurerGuildFormat(adventurerGuild.data.storedGold);
    $('adventurerGuildGoldIn').disabled = adventurerGuild.pending;
    $('adventurerGuildGoldOut').disabled = adventurerGuild.pending;
}

function sendAdventurerGuildGold(action) {
    if (adventurerGuild.pending) return;
    const amount = Number($('adventurerGuildGoldInput').value);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        setAdventurerGuildBanner('請輸入正確的金額', 'error');
        return;
    }
    if (action === 'depositGold' && amount > (adventurerGuild.data.gold || 0)) {
        setAdventurerGuildBanner(`你身上只有 ${adventurerGuildFormat(adventurerGuild.data.gold)} 金幣`, 'error');
        return;
    }
    if (action === 'withdrawGold' && amount > (adventurerGuild.data.storedGold || 0)) {
        setAdventurerGuildBanner(`寄物櫃存款只有 ${adventurerGuildFormat(adventurerGuild.data.storedGold)} 金幣`, 'error');
        return;
    }
    if (!sendAdventurerGuild({ action, amount })) {
        setAdventurerGuildBanner('尚未連線，請稍候再試', 'error');
        return;
    }
    adventurerGuild.pending = true;
    setAdventurerGuildBanner('處理中…');
    renderAdventurerGuild();
}

// ---------- 訂閱擴充 ----------
// 按兩次才送出:第一次按下改成「再按一次確認」,4 秒內再按才送出
const GUILD_ARM_MS = 4000;
let adventurerGuildArmed = null; // { key, timer }

function armAdventurerGuild(key, button, label, send) {
    if (adventurerGuildArmed?.key === key) {
        clearTimeout(adventurerGuildArmed.timer);
        adventurerGuildArmed = null;
        send();
        return;
    }
    if (adventurerGuildArmed) clearTimeout(adventurerGuildArmed.timer);
    button.textContent = '再按一次確認';
    button.classList.add('is-armed');
    adventurerGuildArmed = {
        key,
        timer: setTimeout(() => {
            adventurerGuildArmed = null;
            button.textContent = label;
            button.classList.remove('is-armed');
        }, GUILD_ARM_MS)
    };
}

function adventurerGuildDate(ms) {
    const d = new Date(ms);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 寄物櫃格數的組成 (基本、冒險者公會等級、公會聲望崇拜)
function adventurerGuildBonusText(d) {
    const parts = [];
    if (d.guildBonus) parts.push(`冒險者公會等級 +${d.guildBonus}`);
    if (d.repBonus) parts.push(`公會聲望崇拜 +${d.repBonus}`);
    return parts.length ? `，含${parts.join('、')}` : '';
}

function adventurerGuildSubHead(labels) {
    const head = $('adventurerGuildSubHead');
    head.textContent = '';
    [...labels, ''].forEach(text => {
        const th = document.createElement('th');
        th.textContent = text;
        head.appendChild(th);
    });
}

// 一列:文字欄位 + 按鈕 (按兩次確認)
function adventurerGuildSubRow(tbody, { cells, rowClass, label, disabled, title, ariaLabel, armKey, payload }) {
    const tr = document.createElement('tr');
    if (rowClass) tr.className = rowClass;
    cells.forEach(text => {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
    });
    const td = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'adventurerguild-mini';
    button.textContent = label;
    button.disabled = disabled;
    if (title) button.title = title;
    button.setAttribute('aria-label', ariaLabel);
    button.addEventListener('click', () => armAdventurerGuild(armKey, button, label, () => sendAdventurerGuildSub(payload)));
    td.appendChild(button);
    tr.appendChild(td);
    tbody.appendChild(tr);
}

function renderAdventurerGuildSubscription() {
    const d = adventurerGuild.data;
    const info = adventurerGuild.mode === 'locker' ? d.subscription : null;
    const box = $('adventurerGuildSubBox');
    box.hidden = !info;
    if (!info) return;
    if (adventurerGuildArmed) {
        clearTimeout(adventurerGuildArmed.timer);
        adventurerGuildArmed = null;
    }
    const tbody = $('adventurerGuildSubTable');
    tbody.textContent = '';
    const cancel = $('adventurerGuildSubCancel');
    cancel.textContent = '取消續訂';
    cancel.classList.remove('is-armed');
    renderAdventurerGuildLockerSub(info, tbody, cancel);
}

// 寄物櫃擴充訂閱 (1~3 級,每期從寄物櫃存款扣款)
function renderAdventurerGuildLockerSub(sub, tbody, cancel) {
    const d = adventurerGuild.data;
    const current = sub.levels.find(l => l.level === sub.level);
    $('adventurerGuildSubTitle').textContent = '寄物櫃擴充訂閱';
    $('adventurerGuildSubState').textContent = current
        ? `目前 Lv${sub.level} (+${current.slots} 格)，已付費到 ${adventurerGuildDate(sub.paidUntil)}${sub.renew ? '' : '・已取消續訂'}`
        : '未訂閱';
    $('adventurerGuildSubRule').textContent =
        `基本 ${d.baseCapacity} 格${adventurerGuildBonusText(d)}。訂閱或變更等級時立即從寄物櫃存款扣除一期 (${sub.periodDays} 天) 的費用，從當下起算；`
        + `到期後，帳號內的角色登入時自動從寄物櫃存款續扣一期，存款不足就結束訂閱。`
        + '取消續訂後已付費的期間照常有效，到期前可以恢復續訂。訂閱結束後，超過格數的物品只能取出，直到回到格數以內或重新訂閱。變更等級不退還剩餘天數的費用。';
    adventurerGuildSubHead(['等級', '效果', `費用 / ${sub.periodDays} 天`]);
    sub.levels.forEach(({ level, slots, fee }) => {
        const isCurrent = level === sub.level;
        const label = isCurrent ? (sub.renew ? '目前等級' : '恢復續訂') : (sub.level ? '變更' : '訂閱');
        const needGold = !(isCurrent && !sub.renew);
        const short = needGold && (d.storedGold || 0) < fee;
        adventurerGuildSubRow(tbody, {
            cells: [`Lv${level}`, `+${slots} 格`, `${adventurerGuildFormat(fee)} 金幣`],
            rowClass: isCurrent ? 'is-current' : '',
            label,
            disabled: adventurerGuild.pending || (isCurrent && sub.renew) || short,
            title: short ? '寄物櫃存款不足' : '',
            ariaLabel: `${label}寄物櫃擴充 Lv${level}，+${slots} 格，每 ${sub.periodDays} 天 ${adventurerGuildFormat(fee)} 金幣`,
            armKey: `sub-${level}`,
            payload: { action: 'subscribe', level }
        });
    });
    cancel.hidden = !(sub.level && sub.renew);
    cancel.disabled = adventurerGuild.pending;
    cancel.onclick = () => armAdventurerGuild('cancel', cancel, '取消續訂', () => sendAdventurerGuildSub({ action: 'cancelSubscription' }));
}

// ---------- 背包擴充 ----------
// 依序購買:只有下一階可以按 (按兩次確認),送出 { action: 'buyBag', tier }
function renderAdventurerGuildBag() {
    const d = adventurerGuild.data;
    if (adventurerGuildArmed) {
        clearTimeout(adventurerGuildArmed.timer);
        adventurerGuildArmed = null;
    }
    $('adventurerGuildTitle').textContent = '背包擴充';
    $('adventurerGuildSub').textContent = '冒險者商會・每個角色各自購買，永久有效';
    $('adventurerGuildBagMax').textContent = d.inventoryMax ?? '-';
    $('adventurerGuildBagBonus').textContent = d.bonus || 0;
    $('adventurerGuildBagGold').textContent = adventurerGuildFormat(d.gold);
    $('adventurerGuildNote').textContent = `依序購買，每一階增加背包上限。`
        + (d.title ? `買完第 ${d.maxTier} 階獲得稱號「${d.title.name}」(${d.title.stats})。` : '');
    $('adventurerGuildGoldBox').hidden = true;
    $('adventurerGuildSubBox').hidden = true;
    const tbody = $('adventurerGuildBagTable');
    tbody.textContent = '';
    (d.tiers || []).forEach(({ tier, slots, total, fee }) => {
        const tr = document.createElement('tr');
        const bought = tier <= d.tier;
        const next = tier === d.tier + 1;
        if (bought) tr.className = 'is-bought';
        else if (next) tr.className = 'is-current';
        [`第 ${tier} 階`, `+${slots} 格 (累計 +${total})`, `${adventurerGuildFormat(fee)} 金幣`].forEach(text => {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
        });
        const td = document.createElement('td');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'adventurerguild-mini';
        const label = bought ? '已購買' : '購買';
        button.textContent = label;
        button.disabled = !next || adventurerGuild.pending || (d.gold || 0) < fee;
        if (next && (d.gold || 0) < fee) button.title = '金幣不足';
        button.setAttribute('aria-label', `${label}第 ${tier} 階背包擴充，+${slots} 格，${adventurerGuildFormat(fee)} 金幣`);
        button.addEventListener('click', () => armAdventurerGuild(`bag-${tier}`, button, label, () => sendAdventurerGuildSub({ action: 'buyBag', tier })));
        td.appendChild(button);
        tr.appendChild(td);
        tbody.appendChild(tr);
    });
}

function sendAdventurerGuildSub(payload) {
    if (adventurerGuild.pending) return;
    if (!sendAdventurerGuild(payload)) {
        setAdventurerGuildBanner('尚未連線，請稍候再試', 'error');
        return;
    }
    adventurerGuild.pending = true;
    setAdventurerGuildBanner('處理中…');
    renderAdventurerGuild();
}

function openAdventurerGuildPanel(mode, data) {
    adventurerGuild.mode = mode;
    adventurerGuild.data = data;
    adventurerGuild.pending = false;
    if (mode === 'bag') {
        adventurerGuild.left = [];
        adventurerGuild.right = [];
    } else {
        adventurerGuild.left = [...(data.locker || [])];
        adventurerGuild.right = [...(data.inventory || [])];
    }
    adventurerGuildPanel.dataset.mode = mode;
    setAdventurerGuildBanner(data.message || '', data.warn ? 'error' : (data.message ? 'ok' : ''));
    if (data.message) $('adventurerGuildGoldInput').value = '';
    renderAdventurerGuild();
    adventurerGuildPanel.hidden = false;
    $('adventurerGuildClose').focus();
}

// 關閉畫面就放棄還沒送出的暫存
function closeAdventurerGuildPanel() {
    adventurerGuildPanel.hidden = true;
    adventurerGuild.pending = false;
    adventurerGuild.mode = '';
    adventurerGuild.data = null;
    adventurerGuild.left = [];
    adventurerGuild.right = [];
}

function resetAdventurerGuild() {
    if (!adventurerGuild.data || adventurerGuild.pending) return;
    openAdventurerGuildPanel(adventurerGuild.mode, { ...adventurerGuild.data, message: '' });
}

function confirmAdventurerGuild() {
    if (!adventurerGuild.data || adventurerGuild.pending || !adventurerGuildChanged()) return;
    const payload = { action: 'applyLocker', deposit: adventurerGuildDepositUids(), withdraw: adventurerGuildWithdrawUids() };
    if (!sendAdventurerGuild(payload)) {
        setAdventurerGuildBanner('尚未連線，請稍候再試', 'error');
        return;
    }
    adventurerGuild.pending = true;
    setAdventurerGuildBanner('處理中…');
    renderAdventurerGuild();
}

function updateAdventurerGuildPanel(data) {
    if (data.action === 'locker' || data.action === 'bag') {
        openAdventurerGuildPanel(data.action, data);
    } else if (data.action === 'error') {
        if (adventurerGuildPanel.hidden) return;
        adventurerGuild.pending = false;
        if (data.close) {
            closeAdventurerGuildPanel();
            return;
        }
        setAdventurerGuildBanner(data.message || '操作失敗', 'error');
        renderAdventurerGuild();
    }
}

adventurerGuildConfirm.addEventListener('click', confirmAdventurerGuild);
$('adventurerGuildGoldIn').addEventListener('click', () => sendAdventurerGuildGold('depositGold'));
$('adventurerGuildGoldOut').addEventListener('click', () => sendAdventurerGuildGold('withdrawGold'));
$('adventurerGuildReset').addEventListener('click', resetAdventurerGuild);
$('adventurerGuildClose').addEventListener('click', closeAdventurerGuildPanel);
adventurerGuildPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.stopPropagation();
        closeAdventurerGuildPanel();
        restoreInputFocus();
    }
});
