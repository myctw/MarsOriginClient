// 冒險者商會的畫面 (各王國主城的服務生,adventurerGuild 指令)。由 index.html 在 game.js 之後載入
// 使用 game.js 的 $、ws、isOpen、getClientView、resetInactivityTimer
// 伺服器送 { type: 'adventurerGuild', action }:
//   account { mail, limit, baseLimit, guildBonus, expansionBonus, removeFee, gold, storedGold, isMember, members: [角色], others: [角色],
//             expansion: { bought, max, steps: [{ step, fee }] } | null, message? }   帳號角色畫面 (expansion:帳號角色擴充,一次性購買)
//   locker  { capacity, baseCapacity, guildBonus, repBonus, subBonus, overCapacity, gold, storedGold, inventoryMax, locker: [物品], inventory: [物品],
//             subscription: { level, paidUntil, renew, periodDays, levels: [{ level, slots, fee }] } | null, message?, warn? }  寄物櫃畫面
//             warn:message 是超過格數的警告 (紅色)
//   bag     { tier, maxTier, gold, inventoryMax, bonus, tiers: [{ tier, slots, total, fee }], title, message? }  背包擴充畫面
//           購買送 { adventurerGuild: { action: 'buyBag', tier } } (按兩次確認)
//   error   { message, close }
//   account 帶 toggle (角色名稱):文字指令 guild account <角色>,把該角色移到另一區 (畫面已開著就沿用目前的暫存)
//   confirmAccount:文字指令 guild account ok,等同按「儲存」
//   暫存 (left / right) 只在畫面上,關閉畫面就放棄;送出後由伺服器逐一檢查,不符合就全部退回
//   角色 { name, cnName, level, className, online, self };物品 { uid, label, count, locked?, reason? }
// 點選名稱 / 物品在兩區之間移動 (只改畫面),按儲存 / 確認才送出結構化訊息:
//   { adventurerGuild: { action: 'saveAccount', members: [name] } }
//   { adventurerGuild: { action: 'applyLocker', deposit: [uid], withdraw: [uid] } }
// 存款、訂閱與購買立即送出 (訂閱 / 取消續訂 / 購買要按兩次確認):
//   { adventurerGuild: { action: 'depositGold' | 'withdrawGold', amount } }
//   { adventurerGuild: { action: 'subscribe', level } }、{ adventurerGuild: { action: 'cancelSubscription' } }、{ adventurerGuild: { action: 'buyRoster', step } }
const adventurerGuildPanel = $('adventurerGuildPanel');
const adventurerGuildConfirm = $('adventurerGuildConfirm');
const adventurerGuildBanner = $('adventurerGuildBanner');

const adventurerGuild = {
    mode: '',            // 'account' | 'locker' | 'bag'
    data: null,          // 伺服器送來的原始資料
    left: [],            // 帳號角色 / 寄物櫃
    right: [],           // 非帳號角色 / 背包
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

// 帳號模式:原本在帳號內、現在不在的角色 = 移出
function adventurerGuildRemovedCount() {
    const original = new Set(adventurerGuild.data.members.map(c => c.name));
    return [...original].filter(name => !adventurerGuild.left.some(c => c.name === name)).length;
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
    if (adventurerGuild.mode === 'account') return adventurerGuildRemovedCount() * adventurerGuild.data.removeFee;
    const fees = new Map(adventurerGuild.data.locker.map(i => [i.uid, i.fee]));
    return adventurerGuildWithdrawUids().reduce((sum, uid) => sum + fees.get(uid), 0);
}

function adventurerGuildChanged() {
    if (!adventurerGuild.data) return false;
    if (adventurerGuild.mode === 'account') {
        return adventurerGuild.left.map(c => c.name).join('\n') !== adventurerGuild.data.members.map(c => c.name).join('\n');
    }
    return adventurerGuildWithdrawUids().length > 0 || adventurerGuildDepositUids().length > 0;
}

function adventurerGuildItemLabel(item) {
    if (adventurerGuild.mode === 'account') {
        const tags = [item.self ? '目前角色' : '', item.online ? '在線上' : ''].filter(Boolean).join('・');
        return { main: `${item.cnName || item.name}(${item.name})`, sub: `Lv${item.level} ${item.className || ''}${tags ? `・${tags}` : ''}` };
    }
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
        mainEl.textContent = main;
        const subEl = document.createElement('span');
        subEl.className = 'adventurerguild-item-sub';
        subEl.textContent = sub;
        button.append(mainEl, subEl);
        const moved = adventurerGuild.mode === 'account'
            ? (side === 'left') !== adventurerGuild.data.members.some(c => c.name === item.name)
            : (side === 'left') !== adventurerGuild.data.locker.some(i => i.uid === item.uid);
        if (moved) button.classList.add('is-moved');
        if (item.locked) {
            button.disabled = true;
            button.title = item.reason || '';
        }
        const target = adventurerGuild.mode === 'account'
            ? (side === 'left' ? '非帳號角色區' : '帳號角色區')
            : (side === 'left' ? '背包' : '寄物櫃');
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
    if (!item || item.locked) return { ok: false };
    if (side === 'right') {
        // 移入帳號 / 寄物櫃:檢查上限
        const limit = adventurerGuild.mode === 'account' ? adventurerGuild.data.limit : adventurerGuild.data.capacity;
        if (adventurerGuild.left.length >= limit) {
            const message = adventurerGuild.mode === 'account' ? `帳號最多 ${limit} 個角色` : `寄物櫃只有 ${limit} 格`;
            setAdventurerGuildBanner(message, 'error');
            return { ok: false, message };
        }
    } else if (adventurerGuild.mode === 'locker' && adventurerGuild.data.inventoryMax && adventurerGuild.right.length >= adventurerGuild.data.inventoryMax) {
        const message = `背包只能放 ${adventurerGuild.data.inventoryMax} 件`;
        setAdventurerGuildBanner(message, 'error');
        return { ok: false, message };
    }
    from.splice(index, 1);
    to.push(item);
    setAdventurerGuildBanner('');
    renderAdventurerGuild();
    return { ok: true };
}

function renderAdventurerGuild() {
    const isAccount = adventurerGuild.mode === 'account';
    const d = adventurerGuild.data;
    $('adventurerGuildBagBox').hidden = adventurerGuild.mode !== 'bag';
    if (adventurerGuild.mode === 'bag') {
        renderAdventurerGuildBag();
        return;
    }
    $('adventurerGuildTitle').textContent = isAccount ? '帳號角色' : "冒險者寄物櫃";
    $('adventurerGuildSub').textContent = isAccount ? `冒險者商會・${d.mail}` : "冒險者商會・Adventurer's Locker (帳號共用)";
    $('adventurerGuildLeftName').textContent = isAccount ? '帳號角色區' : '寄物櫃';
    $('adventurerGuildRightName').textContent = isAccount ? '非帳號角色區' : '背包';
    $('adventurerGuildLeftCount').textContent = `${adventurerGuild.left.length}/${isAccount ? d.limit : d.capacity}`;
    $('adventurerGuildRightCount').textContent = isAccount ? `${adventurerGuild.right.length}` : `${adventurerGuild.right.length}/${d.inventoryMax ?? '-'}`;
    $('adventurerGuildNote').textContent = isAccount
        ? `點選角色名稱即可在兩區之間移動，按「儲存」才生效。帳號最多 ${d.limit} 個角色 (${adventurerGuildLimitText(d)})；每移出一個角色需要 ${adventurerGuildFormat(d.removeFee)} 金幣，移入免費。`
        : `點選物品即可在寄物櫃與背包之間移動，按「確認」才生效。存入免費；取出每件收物品價值 10% (最低 100 金幣)。已綁定的物品不能存入。`;
    renderAdventurerGuildList($('adventurerGuildLeftList'), adventurerGuild.left, 'left');
    renderAdventurerGuildList($('adventurerGuildRightList'), adventurerGuild.right, 'right');

    const cost = adventurerGuildCost();
    const enough = (d.gold || 0) >= cost;
    $('adventurerGuildCost').textContent = adventurerGuildFormat(cost);
    $('adventurerGuildCost').classList.toggle('is-short', !enough);
    $('adventurerGuildGold').textContent = adventurerGuildFormat(d.gold);
    adventurerGuildConfirm.textContent = adventurerGuild.pending ? '處理中…' : (isAccount ? '儲存' : '確認');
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

// 帳號角色上限的組成 (基本、冒險者公會等級、帳號角色擴充)
function adventurerGuildLimitText(d) {
    const parts = [`基本 ${(d.baseLimit || 0) - (d.guildBonus || 0)}`];
    if (d.guildBonus) parts.push(`冒險者公會等級 +${d.guildBonus}`);
    if (d.expansionBonus) parts.push(`擴充 +${d.expansionBonus}`);
    return parts.join('、');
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
    const isLocker = adventurerGuild.mode === 'locker';
    const info = isLocker ? d.subscription : d.expansion;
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
    if (isLocker) renderAdventurerGuildLockerSub(info, tbody, cancel);
    else renderAdventurerGuildRosterExpansion(info, tbody, cancel);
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

// 帳號角色擴充 (依序購買,每次 +1,永久有效,從寄物櫃存款扣)
function renderAdventurerGuildRosterExpansion(exp, tbody, cancel) {
    const d = adventurerGuild.data;
    $('adventurerGuildSubTitle').textContent = '帳號角色擴充';
    $('adventurerGuildSubState').textContent = `已購買 ${exp.bought}/${exp.max} 次・寄物櫃存款 ${adventurerGuildFormat(d.storedGold)} 金幣`;
    $('adventurerGuildSubRule').textContent =
        `依序購買，每次帳號角色上限 +1，永久有效。費用從寄物櫃存款扣除 (在寄物櫃畫面存入)。`
        + (d.isMember ? '' : ' (只有帳號內的角色可以購買)');
    adventurerGuildSubHead(['次數', '效果', '費用']);
    exp.steps.forEach(({ step, fee }) => {
        const bought = step <= exp.bought;
        const next = step === exp.bought + 1;
        const short = next && (d.storedGold || 0) < fee;
        const label = bought ? '已購買' : '購買';
        adventurerGuildSubRow(tbody, {
            cells: [`第 ${step} 次`, '+1 角色', `${adventurerGuildFormat(fee)} 金幣`],
            rowClass: bought ? 'is-bought' : (next ? 'is-current' : ''),
            label,
            disabled: !next || !d.isMember || adventurerGuild.pending || short,
            title: short ? '寄物櫃存款不足' : '',
            ariaLabel: `${label}第 ${step} 次帳號角色擴充，+1 角色，${adventurerGuildFormat(fee)} 金幣`,
            armKey: `roster-${step}`,
            payload: { action: 'buyRoster', step }
        });
    });
    cancel.hidden = true;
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
    if (mode === 'account') {
        adventurerGuild.left = [...(data.members || [])];
        adventurerGuild.right = [...(data.others || [])];
    } else if (mode === 'bag') {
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

// 關閉畫面就放棄還沒送出的暫存 (之後的 guild account <角色> / ok 都從伺服器的最新資料重新開始)
function closeAdventurerGuildPanel() {
    adventurerGuildPanel.hidden = true;
    adventurerGuild.pending = false;
    adventurerGuild.mode = '';
    adventurerGuild.data = null;
    adventurerGuild.left = [];
    adventurerGuild.right = [];
}

// ---------- 文字指令:guild account <角色> / guild account ok ----------
function isAccountPanelOpen() {
    return !adventurerGuildPanel.hidden && adventurerGuild.mode === 'account' && Boolean(adventurerGuild.data);
}

// 每次切換後在輸出區列出兩區名單、人數、預計費用,並提醒還沒儲存
function printAdventurerGuildAccountStatus(headline) {
    const d = adventurerGuild.data;
    const names = list => list.map(c => escapeHtml(`${c.cnName || c.name}(${c.name})`)).join('、') || '無';
    const cost = adventurerGuildCost();
    const lines = [
        headline,
        `帳號角色 (${adventurerGuild.left.length}/${d.limit}):${names(adventurerGuild.left)}`,
        `非帳號角色:${names(adventurerGuild.right)}`
    ];
    if (adventurerGuildChanged()) {
        lines.push(`預計費用:${adventurerGuildFormat(cost)} 金幣 (持有 ${adventurerGuildFormat(d.gold)})${(d.gold || 0) < cost ? ' <span style="color: red;">金幣不足</span>' : ''}`);
        lines.push('<span style="color: yellow;">尚未儲存:輸入 guild account ok 儲存,關閉畫面即放棄變更。</span>');
    } else {
        lines.push('帳號角色與目前相同,沒有需要儲存的變更。');
    }
    appendOutput(`${lines.join('\n')}\n`);
}

function toggleAdventurerGuildAccount(data) {
    // 畫面已經開著同一個帳號:沿用目前的暫存;否則用伺服器的最新資料開啟
    if (!isAccountPanelOpen() || adventurerGuild.data.mail !== data.mail || adventurerGuild.pending) {
        openAdventurerGuildPanel('account', { ...data, toggle: undefined });
        // 文字指令開的畫面:焦點留在輸入框,方便接著輸入下一個角色或 ok
        restoreInputFocus();
    }
    const name = data.toggle;
    const leftIndex = adventurerGuild.left.findIndex(c => c.name === name);
    const side = leftIndex >= 0 ? 'left' : 'right';
    const index = leftIndex >= 0 ? leftIndex : adventurerGuild.right.findIndex(c => c.name === name);
    if (index < 0) {
        appendOutput(`<span style="color: red;">找不到角色 ${escapeHtml(name)}。</span>\n`);
        return;
    }
    const item = (side === 'left' ? adventurerGuild.left : adventurerGuild.right)[index];
    const label = escapeHtml(`${item.cnName || item.name}(${item.name})`);
    const result = moveAdventurerGuildItem(side, index);
    if (!result.ok) {
        printAdventurerGuildAccountStatus(`<span style="color: red;">無法移入 ${label}:${escapeHtml(result.message || '')}</span>`);
        return;
    }
    printAdventurerGuildAccountStatus(side === 'left' ? `${label} 移到非帳號角色區。` : `${label} 移到帳號角色區。`);
}

function confirmAdventurerGuildAccount() {
    if (!isAccountPanelOpen() || !adventurerGuildChanged()) {
        appendOutput('沒有尚未儲存的帳號角色變更。(先輸入 guild account &lt;角色&gt; 移動角色)\n');
        return;
    }
    confirmAdventurerGuild();
}

function resetAdventurerGuild() {
    if (!adventurerGuild.data || adventurerGuild.pending) return;
    openAdventurerGuildPanel(adventurerGuild.mode, { ...adventurerGuild.data, message: '' });
}

function confirmAdventurerGuild() {
    if (!adventurerGuild.data || adventurerGuild.pending || !adventurerGuildChanged()) return;
    const payload = adventurerGuild.mode === 'account'
        ? { action: 'saveAccount', members: adventurerGuild.left.map(c => c.name) }
        : { action: 'applyLocker', deposit: adventurerGuildDepositUids(), withdraw: adventurerGuildWithdrawUids() };
    if (!sendAdventurerGuild(payload)) {
        setAdventurerGuildBanner('尚未連線，請稍候再試', 'error');
        return;
    }
    adventurerGuild.pending = true;
    setAdventurerGuildBanner('處理中…');
    renderAdventurerGuild();
}

function updateAdventurerGuildPanel(data) {
    if (data.action === 'account' && data.toggle) {
        toggleAdventurerGuildAccount(data);
    } else if (data.action === 'account' || data.action === 'locker' || data.action === 'bag') {
        openAdventurerGuildPanel(data.action, data);
    } else if (data.action === 'confirmAccount') {
        confirmAdventurerGuildAccount();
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
