// 留言板畫面 (board 指令 / 留言板 [互動] / 社交的子頁面「留言」)。由 index.html 在 game.js 之後載入
// 外觀與其他畫面相同 (gp-panel,gamepanels.css),開關由這裡處理 (不在 gamepanels.js 的 GP_PANELS)
// 使用 game.js 的 $、ws、isOpen、getClientView、resetInactivityTimer、inputBox
// 伺服器送 { type: 'bulletin', action } (見 src/service/ui/bulletinUi.js):
//   open / list { articles: [摘要], draft: 摘要+content | null, rules, canCreate: { ok, reason }, gold, message?, show?, article? }
//   article { article: { id, author, title, created, updated, draft, content: [行], replies: [{ author, created, content }] } }
//   error { message, close }、close
// 送出 { bulletin: { action: 'list' | 'read' | 'save' | 'post' | 'delete' | 'textMode', ... } }
// 標題與內容在伺服器端是跳脫過的 HTML 文字:這裡還原後一律用 textContent 顯示,不插入 HTML
const bulletinPanel = $('bulletinPanel');
const bulletinBanner = $('bulletinBanner');
const bulletinTitleInput = $('bulletinTitleInput');
const bulletinContentInput = $('bulletinContentInput');

const bulletinState = {
    data: null,          // 最近一次 open / list 的資料
    view: 'list',        // 'list' | 'article' | 'compose'
    article: null,       // 正在閱讀的留言
    pending: false,      // 等伺服器回覆中 (按鈕停用)
    composeDraftId: 0,   // 編輯欄位目前載入的草稿 (0 = 新留言);草稿變了才覆蓋玩家正在打的內容
    composeDirty: false
};
const BULLETIN_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const bulletinText = s => String(s ?? '').replace(/&(?:amp|lt|gt|quot|#39);/g, m => BULLETIN_ENTITIES[m]);
const bulletinFormat = value => Number(value || 0).toLocaleString('en-US');

function sendBulletin(payload) {
    if (!isOpen()) {
        setBulletinBanner('尚未連線，請稍候再試', 'error');
        return false;
    }
    ws.send(JSON.stringify({ bulletin: payload, view: getClientView() }));
    resetInactivityTimer();
    bulletinState.pending = true;
    renderBulletinButtons();
    return true;
}

function setBulletinBanner(message, state = '') {
    bulletinBanner.hidden = !message;
    bulletinBanner.textContent = message || '';
    bulletinBanner.className = `gp-banner${state ? ` is-${state}` : ''}`;
}

function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

// ---------- 留言列表 ----------
function renderBulletinList() {
    const { articles = [], draft } = bulletinState.data || {};
    const list = $('bulletinList');
    list.replaceChildren();
    const notes = draft ? [{ ...draft, isDraft: true }, ...articles] : articles;
    for (const note of notes) {
        const button = element('button', `gp-item bb-note${note.isDraft ? ' is-draft' : ''}`);
        button.type = 'button';
        button.dataset.id = note.id;
        const title = bulletinText(note.title) || '(未命名)';
        const head = element('span', 'bb-note-head');
        head.append(element('span', 'bb-note-id', `#${note.id}`), element('span', 'bb-note-title', title));
        if (note.isDraft) head.append(element('span', 'gp-badge', '草稿'));
        button.append(
            head,
            element('span', 'bb-note-meta', note.isDraft
                ? `我的草稿 · ${note.updated}`
                : `${note.author} · ${note.updated}${note.replies ? ` · 回覆 ${note.replies}` : ''}`)
        );
        button.setAttribute('aria-label', `${note.isDraft ? '我的草稿' : `${note.author} 的留言`}:${title}`);
        const item = element('li');
        item.append(button);
        list.append(item);
    }
    $('bulletinEmpty').hidden = notes.length > 0;
}

// ---------- 閱讀 ----------
function renderBulletinArticle() {
    const a = bulletinState.article;
    if (!a) return;
    $('bulletinArticleTitle').textContent = bulletinText(a.title) || '(未命名)';
    $('bulletinArticleMeta').textContent = `#${a.id} · ${a.author} · 發佈 ${a.created}${a.updated !== a.created ? ` · 更新 ${a.updated}` : ''}${a.draft ? ' · 草稿 (只有你看得到)' : ''}`;
    const body = $('bulletinArticleBody');
    body.textContent = (a.content || []).map(bulletinText).join('\n') || '(無內容)';
    const replies = $('bulletinReplies');
    replies.replaceChildren();
    replies.hidden = !a.replies?.length;
    if (a.replies?.length) {
        replies.append(element('h4', '', `回覆 (${a.replies.length})`));
        a.replies.forEach((reply, index) => {
            const box = element('div', 'bb-reply');
            box.append(
                element('p', 'bb-reply-meta', `${index + 1}. ${reply.author} · ${reply.created}`),
                element('p', 'bb-reply-body', (reply.content || []).map(bulletinText).join('\n'))
            );
            replies.append(box);
        });
    }
    $('bulletinDraftActions').hidden = !a.draft;
}

// ---------- 寫留言 ----------
function bulletinRules() {
    return bulletinState.data?.rules || { fee: 0, level: 0, maxLines: 8, maxLineLength: 60, maxTitleLength: 30 };
}

function bulletinComposeLines() {
    const lines = bulletinContentInput.value.replace(/\r/g, '').split('\n').map(line => line.replace(/\s+$/, ''));
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    while (lines.length && !lines[0]) lines.shift();
    return lines;
}

// 與伺服器相同的檢查;回傳錯誤訊息 (沒有錯誤回傳空字串)
function validateBulletinCompose() {
    const rules = bulletinRules();
    const title = bulletinTitleInput.value.trim();
    const lines = bulletinComposeLines();
    const longest = lines.reduce((max, line, i) => (line.length > max.length ? { length: line.length, index: i } : max), { length: 0, index: -1 });
    const titleError = !title ? '請輸入標題' : (title.length > rules.maxTitleLength ? `標題最多 ${rules.maxTitleLength} 字` : '');
    let contentError = '';
    if (!lines.length) contentError = '請輸入內容';
    else if (lines.length > rules.maxLines) contentError = `內容最多 ${rules.maxLines} 行`;
    else if (longest.length > rules.maxLineLength) contentError = `第 ${longest.index + 1} 行超過 ${rules.maxLineLength} 字`;

    const titleCount = $('bulletinTitleCount');
    titleCount.textContent = titleError && title ? titleError : `${title.length} / ${rules.maxTitleLength} 字`;
    titleCount.classList.toggle('is-error', Boolean(title) && Boolean(titleError));
    bulletinTitleInput.setAttribute('aria-invalid', String(Boolean(title) && Boolean(titleError)));
    const contentCount = $('bulletinContentCount');
    contentCount.textContent = contentError && lines.length ? contentError
        : `${lines.length} / ${rules.maxLines} 行，每行最多 ${rules.maxLineLength} 字${longest.length ? ` (最長 ${longest.length} 字)` : ''}`;
    contentCount.classList.toggle('is-error', Boolean(lines.length) && Boolean(contentError));
    bulletinContentInput.setAttribute('aria-invalid', String(Boolean(lines.length) && Boolean(contentError)));
    return titleError || contentError;
}

function renderBulletinCompose() {
    const { draft, canCreate, rules, gold } = bulletinState.data || {};
    // 草稿換了 (剛儲存、剛刪除) 或玩家還沒改過欄位:用伺服器的草稿內容
    const draftId = draft?.id || 0;
    if (draftId !== bulletinState.composeDraftId || !bulletinState.composeDirty) {
        bulletinTitleInput.value = bulletinText(draft?.title || '');
        bulletinContentInput.value = (draft?.content || []).map(bulletinText).join('\n');
        bulletinState.composeDraftId = draftId;
        bulletinState.composeDirty = false;
    }
    bulletinTitleInput.maxLength = (rules?.maxTitleLength || 30) + 20; // 超過時顯示提示,不硬截斷
    const info = $('bulletinComposeInfo');
    if (draft) {
        info.textContent = `正在編輯草稿 #${draft.id}：發文費已付過，可以隨時儲存修改，按「釘上看板」後所有人都看得到。`;
    } else if (canCreate?.ok) {
        info.textContent = `第一次儲存或釘上看板時支付發文費 ${bulletinFormat(rules?.fee)} 金幣 (持有 ${bulletinFormat(gold)})。需要 ${rules?.level} 級以上。`;
    } else {
        info.textContent = `無法寫留言：${canCreate?.reason || ''}。發文費 ${bulletinFormat(rules?.fee)} 金幣，需要 ${rules?.level} 級以上。`;
    }
    $('bulletinDeleteDraft').hidden = !draft;
    validateBulletinCompose();
}

// ---------- 按鈕狀態與「按兩次確認」 ----------
const BULLETIN_ARM_MS = 4000;
const bulletinArmed = new Map(); // button → timer
function disarmBulletin(button) {
    clearTimeout(bulletinArmed.get(button));
    bulletinArmed.delete(button);
    button.classList.remove('is-armed');
    button.textContent = button.dataset.label || button.textContent;
}
// 需要確認時,第一次按只改成確認文字;4 秒內再按一次才執行
function armBulletin(button, confirmText, action) {
    if (!confirmText || bulletinArmed.has(button)) {
        if (bulletinArmed.has(button)) disarmBulletin(button);
        action();
        return;
    }
    button.dataset.label = button.dataset.label || button.textContent;
    button.textContent = confirmText;
    button.classList.add('is-armed');
    bulletinArmed.set(button, setTimeout(() => disarmBulletin(button), BULLETIN_ARM_MS));
}

function renderBulletinButtons() {
    const { draft, canCreate } = bulletinState.data || {};
    const pending = bulletinState.pending;
    const invalid = Boolean(validateBulletinCompose());
    const blocked = !draft && !canCreate?.ok;
    $('bulletinSaveDraft').disabled = pending || invalid || blocked;
    $('bulletinPost').disabled = pending || invalid || blocked;
    $('bulletinDeleteDraft').disabled = pending;
    $('bulletinTextMode').disabled = pending;
    $('bulletinEditDraft').disabled = pending;
}

// ---------- 切換畫面 ----------
function showBulletinView(view) {
    bulletinState.view = view;
    $('bulletinListView').hidden = view !== 'list';
    $('bulletinArticleView').hidden = view !== 'article';
    $('bulletinComposeView').hidden = view !== 'compose';
    $('bulletinShowList').setAttribute('aria-selected', String(view !== 'compose'));
    $('bulletinShowCompose').setAttribute('aria-selected', String(view === 'compose'));
    $('bulletinShowCompose').textContent = bulletinState.data?.draft ? '編輯草稿' : '寫留言';
    if (view === 'list') renderBulletinList();
    if (view === 'article') renderBulletinArticle();
    if (view === 'compose') renderBulletinCompose();
    [...bulletinArmed.keys()].forEach(disarmBulletin);
    renderBulletinButtons();
    bulletinPanel.querySelector('.bb-body').scrollTop = 0;
}

function openBulletinPanel() {
    const wasHidden = bulletinPanel.hidden;
    bulletinPanel.hidden = false;
    // 社交畫面同時只開一個子頁面 (charpanels.js)
    if (typeof closeSocialGpPanels === 'function') closeSocialGpPanels();
    if (wasHidden) $('bulletinClose').focus();
}

function closeBulletinPanel() {
    bulletinPanel.hidden = true;
    bulletinState.pending = false;
    bulletinState.article = null;
    [...bulletinArmed.keys()].forEach(disarmBulletin);
}

function submitBulletinCompose(action) {
    if (validateBulletinCompose()) return;
    sendBulletin({ action, title: bulletinTitleInput.value.trim(), content: bulletinComposeLines() });
    setBulletinBanner('處理中…');
}

// 沒有草稿時第一次儲存 / 發佈要付費:按兩次確認
function bulletinFeeConfirm() {
    const { draft, rules } = bulletinState.data || {};
    return draft ? '' : `確定支付 ${bulletinFormat(rules?.fee)} 金幣？`;
}

function updateBulletinPanel(data) {
    if (data.action === 'open' || data.action === 'list') {
        bulletinState.data = data;
        bulletinState.pending = false;
        setBulletinBanner(data.message || '', data.message ? 'ok' : '');
        openBulletinPanel();
        if (data.article) bulletinState.article = data.article;
        showBulletinView(data.article ? 'article' : (data.show || 'list'));
    } else if (data.action === 'article') {
        bulletinState.pending = false;
        bulletinState.article = data.article;
        if (bulletinPanel.hidden) openBulletinPanel();
        showBulletinView('article');
    } else if (data.action === 'error') {
        if (bulletinPanel.hidden) return;
        bulletinState.pending = false;
        if (data.close) {
            closeBulletinPanel();
            return;
        }
        setBulletinBanner(data.message || '操作失敗', 'error');
        renderBulletinButtons();
    } else if (data.action === 'close') {
        closeBulletinPanel();
        restoreInputFocus();
    }
}

// ---------- 事件 ----------
$('bulletinList').addEventListener('click', event => {
    const note = event.target.closest('.bb-note');
    if (!note || bulletinState.pending) return;
    sendBulletin({ action: 'read', id: Number(note.dataset.id) });
});
$('bulletinShowList').addEventListener('click', () => {
    setBulletinBanner('');
    showBulletinView('list');
    if (!bulletinState.pending) sendBulletin({ action: 'list' }); // 順便更新別人剛發的留言
});
$('bulletinShowCompose').addEventListener('click', () => {
    setBulletinBanner('');
    showBulletinView('compose');
    bulletinTitleInput.focus();
});
$('bulletinBack').addEventListener('click', () => showBulletinView('list'));
$('bulletinEditDraft').addEventListener('click', () => showBulletinView('compose'));
[bulletinTitleInput, bulletinContentInput].forEach(input => input.addEventListener('input', () => {
    bulletinState.composeDirty = true;
    renderBulletinButtons();
}));
$('bulletinSaveDraft').addEventListener('click', event => {
    armBulletin(event.currentTarget, bulletinFeeConfirm(), () => submitBulletinCompose('save'));
});
$('bulletinComposeView').addEventListener('submit', event => {
    event.preventDefault();
    armBulletin($('bulletinPost'), bulletinFeeConfirm(), () => submitBulletinCompose('post'));
});
$('bulletinDeleteDraft').addEventListener('click', event => {
    const draft = bulletinState.data?.draft;
    if (!draft) return;
    armBulletin(event.currentTarget, '再按一次刪除草稿 (發文費不退還)', () => {
        bulletinState.composeDirty = false;
        sendBulletin({ action: 'delete', id: draft.id });
    });
});
$('bulletinTextMode').addEventListener('click', () => sendBulletin({ action: 'textMode' }));
$('bulletinClose').addEventListener('click', () => {
    closeBulletinPanel();
    restoreInputFocus();
});
bulletinPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.stopPropagation();
        closeBulletinPanel();
        restoreInputFocus();
    }
});
