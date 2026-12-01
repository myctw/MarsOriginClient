// 封測角色查詢 (armory.html):讀 assets/data/cb-armory.json (tools/build_cb_armory.js 產生),
// 以 ?name=<角色 ID> 查詢 (可直接分享網址);只收錄 10 級以上的角色,其餘一律顯示「角色不存在」。
// 「下載紀念圖」用 canvas 畫一張 1080×1350 的角色卡,角落附上封測字樣與網址
(() => {
    'use strict';
    const DATA_URL = './assets/data/cb-armory.json?v=20261126';
    const SITE_URL = 'https://marsorigin.myctw.cc/';
    const WATERMARK = 'Mars:Origin 封閉測試角色 2026/11/26';
    const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
    const LEFT_SLOTS = [1, 2, 3, 4, 5, 0];
    const RIGHT_SLOTS = [7, 6, 8, 9, 15, 16];
    const EXTRA_SLOTS = [17, 18];
    const WEAPON_SLOTS = [11, 12, 13];
    // 職業顏色 (與遊戲內職業名稱的顏色一致)
    const CLASS_COLORS = { 0: '#69ccf0', 1: '#f58cba', 2: '#fff569', 3: '#c79c6e', 4: '#ff7d0a', 5: '#b56cff', 6: '#abd473' };

    const $ = id => document.getElementById(id);
    const form = $('armorySearch');
    const input = $('armoryName');
    const status = $('armoryStatus');
    const card = $('armoryCard');
    let dataPromise = null;
    let current = null;

    const loadData = () => {
        dataPromise ??= fetch(DATA_URL).then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        });
        return dataPromise;
    };

    // 物品名稱可能帶顏色前綴 (#33FF00綠色礦石);沒有時依等級上色
    function itemDisplay(item) {
        const match = /^#([0-9a-f]{6})(.*)$/i.exec(item.cn || '');
        const name = match ? match[2] : (item.cn || item.name);
        if (match) return { name, color: `#${match[1]}` };
        const lv = item.lv || 0;
        const color = lv >= 50 ? '#ff9a3c' : lv >= 40 ? '#c77dff' : lv >= 25 ? '#5aa9ff' : lv >= 10 ? '#6fdc6f' : '#f1e7d3';
        return { name, color };
    }

    function formatStats(stats, labels) {
        return Object.keys(labels)
            .filter(key => stats[key])
            .map(key => `${labels[key]} ${stats[key] > 0 ? '+' : ''}${stats[key]}`);
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function slotItem(slot, item, data) {
        const li = el('li', `armory-slot${item ? '' : ' is-empty'}`);
        li.append(el('span', 'armory-slot-label', data.slots[slot] || ''));
        if (!item) {
            li.append(el('span', 'armory-slot-name', '—'));
            return li;
        }
        const { name, color } = itemDisplay(item);
        const nameEl = el('span', 'armory-slot-name', name);
        nameEl.style.color = color;
        if (item.lv) nameEl.append(el('small', '', `Lv${item.lv}`));
        li.append(nameEl);
        const stats = formatStats(item.stats || {}, data.stats);
        if (stats.length) li.append(el('span', 'armory-slot-stats', stats.join('、')));
        return li;
    }

    function totalStats(eq) {
        const total = {};
        for (const item of eq) for (const [key, value] of Object.entries(item.stats || {})) total[key] = (total[key] || 0) + value;
        return total;
    }

    function fillDl(dl, rows) {
        dl.replaceChildren(...rows.flatMap(([label, value]) => [el('dt', '', label), el('dd', '', String(value))]));
    }

    function render(c, data) {
        current = { c, data };
        const color = CLASS_COLORS[c.cls] || '#f1e7d3';
        $('armoryCnName').textContent = c.cn;
        $('armoryId').textContent = `(${c.name})`;
        $('armoryLevel').textContent = `Lv${c.lv}`;
        $('armoryClass').textContent = data.classes[c.cls] || '';
        $('armoryClass').style.color = color;
        $('armoryCreated').textContent = c.created ? `建立於 ${c.created}` : '';
        $('armoryEmblemLevel').textContent = c.lv;

        const bySlot = new Map(c.eq.map(item => [item.slot, item]));
        const extra = EXTRA_SLOTS.filter(slot => bySlot.has(slot));
        // 雙手武器時不列左右手;反之不列雙手
        const weapons = bySlot.has(13) ? [13] : [11, 12];
        $('armoryGearLeft').replaceChildren(...LEFT_SLOTS.map(slot => slotItem(slot, bySlot.get(slot), data)));
        $('armoryGearRight').replaceChildren(...[...RIGHT_SLOTS, ...extra].map(slot => slotItem(slot, bySlot.get(slot), data)));
        $('armoryGearWeapons').replaceChildren(...weapons.filter(slot => WEAPON_SLOTS.includes(slot)).map(slot => slotItem(slot, bySlot.get(slot), data)));

        const total = totalStats(c.eq);
        const statRows = Object.keys(data.stats).filter(key => total[key]).map(key => [data.stats[key], `${total[key] > 0 ? '+' : ''}${total[key]}`]);
        if (statRows.length) fillDl($('armoryStats'), statRows);
        else $('armoryStats').replaceChildren(el('dd', 'armory-empty-note', '沒有裝備加成'));
        fillDl($('armoryRecord'), [['等級', c.lv], ['菁英擊殺', c.kills.elite], ['首領擊殺', c.kills.boss], ['完成任務', c.quests]]);

        const spells = $('armorySpells');
        spells.replaceChildren(...c.spells.map(sp => {
            const li = el('li');
            const row = el('span', 'row');
            row.append(el('span', '', sp.cn), el('span', '', `${sp.p}`));
            const bar = el('span', 'bar');
            const fill = el('i');
            fill.style.width = `${Math.min(100, sp.p)}%`;
            bar.append(fill);
            li.append(row, bar);
            return li;
        }));
        if (!c.spells.length) spells.replaceChildren(el('li', 'armory-empty-note', '沒有技能紀錄'));

        $('armoryPreview').hidden = true;
        status.textContent = '';
        status.className = 'armory-status';
        card.hidden = false;
        document.title = `${c.cn}(${c.name}) Lv${c.lv} ${data.classes[c.cls] || ''} | 封測角色查詢 | 瑪爾斯群英傳：起源`;
    }

    function showNotFound() {
        current = null;
        card.hidden = true;
        status.textContent = '角色不存在';
        status.className = 'armory-status is-error';
        document.title = '封測角色查詢 | 瑪爾斯群英傳：起源';
    }

    async function lookup(rawName, { updateUrl = true } = {}) {
        const name = String(rawName || '').trim().toLowerCase();
        if (!name) return;
        input.value = name;
        if (updateUrl) {
            const url = new URL(location.href);
            url.searchParams.set('name', name);
            history.replaceState(null, '', url);
        }
        status.textContent = '查詢中…';
        status.className = 'armory-status';
        try {
            const data = await loadData();
            const c = Object.hasOwn(data.characters, name) ? data.characters[name] : null;
            if (!c || c.lv < data.minLevel) return showNotFound();
            render(c, data);
        } catch (error) {
            card.hidden = true;
            status.textContent = `資料載入失敗，請稍後再試 (${error.message})`;
            status.className = 'armory-status is-error';
        }
    }

    // ---------- 紀念圖 ----------
    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error(`圖片載入失敗:${src}`));
            img.src = src;
        });
    }

    // 超過寬度時截斷並加上 …
    function fitText(ctx, text, maxWidth) {
        if (ctx.measureText(text).width <= maxWidth) return text;
        let out = text;
        while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
        return `${out}…`;
    }

    async function drawCard() {
        const { c, data } = current;
        const W = 1080, H = 1350, PAD = 64;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        const color = CLASS_COLORS[c.cls] || '#f1e7d3';

        // 背景與橫幅
        ctx.fillStyle = '#0d0907';
        ctx.fillRect(0, 0, W, H);
        // 橫幅只取上半部 (標題與龍),底部的署名字樣不畫,免得和角色名稱重疊
        const BANNER_H = 420;
        try {
            const banner = await loadImage('./assets/images/og-image.jpg');
            ctx.drawImage(banner, 0, 0, banner.width, BANNER_H * banner.width / W, 0, 0, W, BANNER_H);
        } catch { /* 沒有橫幅也照樣畫 */ }
        const fade = ctx.createLinearGradient(0, 240, 0, BANNER_H);
        fade.addColorStop(0, 'rgba(13,9,7,0)');
        fade.addColorStop(1, 'rgba(13,9,7,1)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, W, BANNER_H + 2);
        ctx.strokeStyle = '#8a6d3b';
        ctx.lineWidth = 6;
        ctx.strokeRect(18, 18, W - 36, H - 36);
        ctx.strokeStyle = '#3a2c1f';
        ctx.lineWidth = 2;
        ctx.strokeRect(30, 30, W - 60, H - 60);

        // 角色名稱
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#fff3d6';
        ctx.font = `700 72px ${FONT}`;
        ctx.fillText(fitText(ctx, c.cn, W - PAD * 2), W / 2, 468);
        ctx.fillStyle = '#d8c8a6';
        ctx.font = `400 32px ${FONT}`;
        ctx.fillText(`(${c.name})`, W / 2, 518);
        ctx.font = `700 40px ${FONT}`;
        const lvText = `Lv${c.lv}  `;
        const clsText = data.classes[c.cls] || '';
        const lvW = ctx.measureText(lvText).width;
        const clsW = ctx.measureText(clsText).width;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f3dc9b';
        ctx.fillText(lvText, W / 2 - (lvW + clsW) / 2, 574);
        ctx.fillStyle = color;
        ctx.fillText(clsText, W / 2 - (lvW + clsW) / 2 + lvW, 574);
        if (c.created) {
            ctx.textAlign = 'center';
            ctx.fillStyle = '#b9a98a';
            ctx.font = `400 22px ${FONT}`;
            ctx.fillText(`建立於 ${c.created}`, W / 2, 608);
        }
        ctx.shadowBlur = 0;

        // 裝備 (兩欄)
        const bySlot = new Map(c.eq.map(item => [item.slot, item]));
        const weapons = bySlot.has(13) ? [13] : [11, 12];
        const extra = EXTRA_SLOTS.filter(slot => bySlot.has(slot));
        const left = [...LEFT_SLOTS, ...weapons.slice(0, 1)];
        const right = [...RIGHT_SLOTS, ...weapons.slice(1), ...extra];
        const colW = (W - PAD * 2 - 32) / 2;
        const rowH = 50;
        const top = 636;
        ctx.textAlign = 'left';
        [left, right].forEach((slots, col) => {
            const x = PAD + col * (colW + 32);
            slots.forEach((slot, i) => {
                const y = top + i * rowH;
                const item = bySlot.get(slot);
                ctx.fillStyle = 'rgba(27,20,14,0.92)';
                ctx.fillRect(x, y, colW, rowH - 8);
                ctx.fillStyle = '#9c8a6a';
                ctx.font = `400 20px ${FONT}`;
                ctx.fillText(data.slots[slot] || '', x + 14, y + 31);
                if (!item) {
                    ctx.fillStyle = '#5c4a26';
                    ctx.fillText('—', x + 110, y + 31);
                    return;
                }
                const { name, color: itemColor } = itemDisplay(item);
                ctx.font = `700 24px ${FONT}`;
                ctx.fillStyle = itemColor;
                const lvLabel = item.lv ? `Lv${item.lv}` : '';
                ctx.fillText(fitText(ctx, name, colW - 110 - 70), x + 110, y + 32);
                ctx.textAlign = 'right';
                ctx.fillStyle = '#b9a98a';
                ctx.font = `400 18px ${FONT}`;
                ctx.fillText(lvLabel, x + colW - 12, y + 31);
                ctx.textAlign = 'left';
            });
        });

        // 裝備加成、熟練技能、戰績:標題在左,內容超過一行時自動換行
        const rows = Math.max(left.length, right.length);
        let y = top + rows * rowH + 30;
        const LABEL_W = 130;
        const LINE_H = 36;
        const section = (label, parts) => {
            ctx.textAlign = 'left';
            ctx.fillStyle = '#f3dc9b';
            ctx.font = `700 26px ${FONT}`;
            ctx.fillText(label, PAD, y);
            ctx.fillStyle = '#eadfc8';
            ctx.font = `400 24px ${FONT}`;
            const maxW = W - PAD * 2 - LABEL_W;
            let line = '';
            for (const part of parts.length ? parts : ['—']) {
                const next = line ? `${line}   ${part}` : part;
                if (line && ctx.measureText(next).width > maxW) {
                    ctx.fillText(line, PAD + LABEL_W, y);
                    y += LINE_H;
                    line = part;
                } else {
                    line = next;
                }
            }
            ctx.fillText(fitText(ctx, line, maxW), PAD + LABEL_W, y);
            y += LINE_H + 12;
        };
        const total = totalStats(c.eq);
        section('裝備加成', Object.keys(data.stats).filter(key => total[key])
            .map(key => `${data.stats[key]} ${total[key] > 0 ? '+' : ''}${total[key]}`));
        section('熟練技能', c.spells.slice(0, 3).map(sp => `${sp.cn} ${sp.p}`));
        section('戰績', [`菁英擊殺 ${c.kills.elite}`, `首領擊殺 ${c.kills.boss}`, `完成任務 ${c.quests}`]);

        // 右下角:封測字樣與網址
        ctx.textAlign = 'right';
        ctx.fillStyle = '#f3dc9b';
        ctx.font = `700 26px ${FONT}`;
        ctx.fillText(WATERMARK, W - 52, H - 88);
        ctx.fillStyle = '#b9a98a';
        ctx.font = `400 22px ${FONT}`;
        ctx.fillText(SITE_URL, W - 52, H - 54);
        return canvas;
    }

    async function downloadCard() {
        if (!current) return;
        const button = $('armoryDownload');
        button.disabled = true;
        button.textContent = '產生中…';
        try {
            if (document.fonts?.ready) await document.fonts.ready;
            const canvas = await drawCard();
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!blob) throw new Error('無法產生圖片');
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `MarsOrigin-CB-${current.c.name}.png`;
            document.body.append(link);
            link.click();
            link.remove();
            // 同時顯示在頁面上:手機瀏覽器不一定會下載,可以長按圖片儲存
            const preview = $('armoryPreviewImage');
            if (preview.dataset.url) URL.revokeObjectURL(preview.dataset.url);
            preview.dataset.url = url;
            preview.src = url;
            $('armoryPreview').hidden = false;
        } catch (error) {
            status.textContent = `紀念圖產生失敗：${error.message}`;
            status.className = 'armory-status is-error';
        } finally {
            button.disabled = false;
            button.textContent = '下載紀念圖';
        }
    }

    async function copyLink() {
        const button = $('armoryCopy');
        try {
            await navigator.clipboard.writeText(location.href);
            button.textContent = '已複製！';
        } catch {
            // 不支援剪貼簿時改用提示框讓玩家自己複製
            window.prompt('複製這個連結分享給朋友：', location.href);
        }
        setTimeout(() => { button.textContent = '複製連結'; }, 1600);
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        lookup(input.value);
    });
    $('armoryDownload').addEventListener('click', downloadCard);
    $('armoryCopy').addEventListener('click', copyLink);

    const initial = new URL(location.href).searchParams.get('name');
    if (initial) lookup(initial, { updateUrl: false });
    else input.focus();
})();
