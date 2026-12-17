// 遊戲設定與控場 (teacher.html)
const socket = io();
socket.emit('joinRole', 'teacher');
let allQuestions = [];
let currentQid = null;

// ===== 設定 =====
const SETTING_FIELDS = {
    wrongCooldown: 'setCooldown', maxHp: 'setMaxHp', maxWall: 'setMaxWall', maxAp: 'setMaxAp',
    attackDamage: 'setAttack', buildAmount: 'setBuild'
};
let settingsLoaded = false;
function fillSettings(s) {
    for (const [key, id] of Object.entries(SETTING_FIELDS)) document.getElementById(id).value = s[key];
    document.getElementById('setHideCorrect').checked = s.hideCorrectOnBoard;
}
function saveSettings() {
    const next = { hideCorrectOnBoard: document.getElementById('setHideCorrect').checked };
    for (const [key, id] of Object.entries(SETTING_FIELDS)) next[key] = document.getElementById(id).value;
    socket.emit('updateSettings', next);
    settingsLoaded = false; // 以伺服器回傳 (已檢查範圍) 的數值重新填入
    const msg = document.getElementById('settingsMsg');
    msg.innerText = '已套用';
    setTimeout(() => msg.innerText = '', 2000);
}
function resetGame() {
    if (confirm('確定要重置遊戲嗎？雙方 HP、城牆、AP 都會回到初始值。')) socket.emit('resetGame');
}

socket.on('syncState', (state) => {
    if (!settingsLoaded) { fillSettings(state.settings); settingsLoaded = true; }
    const s = state.settings;
    document.getElementById('liveStats').innerHTML = ['red', 'blue'].map(t => {
        const d = state[t];
        return `<div class="live-team ${t}">
            <strong>${t === 'red' ? '紅隊' : '藍隊'}</strong>
            <span>${icon('heart')}${d.hp}/${s.maxHp}</span>
            <span>${icon('shield')}${d.wall}/${s.maxWall}</span>
            <span>${icon('zap')}${d.ap}/${s.maxAp}</span>
        </div>`;
    }).join('');

    currentQid = state.currentQuestion?.id ?? null;
    const cq = document.getElementById('currentQ');
    cq.innerHTML = state.currentQuestion
        ? `<strong style="white-space:nowrap;">目前題目：</strong><span class="q-lines ${state.currentQuestion.subject === 'language' ? 'no-math' : ''}">${state.currentQuestion.text}</span>`
        : '尚未派發題目';
    highlightCurrent();
    typeset(cq);
});

// ===== 派題 =====
function applyQuestions(list) {
    allQuestions = list;
    fillBankFilter(document.getElementById('bankFilter'), allQuestions);
    renderQuestions();
}
socket.on('questionsUpdated', applyQuestions);
fetch('/api/questions').then(r => r.json()).then(applyQuestions);

function renderQuestions() {
    const list = filterQuestions(allQuestions,
        document.getElementById('bankFilter').value,
        document.getElementById('searchBox').value);
    const box = document.getElementById('questionList');
    box.innerHTML = list.length ? list.map(q => `
        <div class="q-item" data-id="${q.id}">
            <div class="q-tags">${subjectTag(q.subject)}${typeTag(q.type)}${bankTag(q.bank)}</div>
            ${questionBody(q)}
            <div class="q-actions">
                <button onclick="pushQ(${q.id})" class="gbtn blue">${icon('rocket')}派發此題</button>
                ${answerHint(q)}
            </div>
        </div>`).join('') : '<p class="hint">這個題庫沒有題目，請到「題目管理」新增。</p>';
    highlightCurrent();
    typeset(box);
}
function highlightCurrent() {
    document.querySelectorAll('#questionList .q-item').forEach(el =>
        el.classList.toggle('current', el.dataset.id == currentQid));
}
function pushQ(id) {
    socket.emit('pushQuestion', id);
}

// ===== 作答監控 / 手動批改 =====
socket.on('manualSubmissionReceived', (subs) => {
    let html = '';
    for (const team of ['red', 'blue']) {
        const s = subs[team];
        if (!s || s.sketchData === undefined) continue; // 只顯示手動批改題
        const teamName = team === 'red' ? '紅隊' : '藍隊';
        html += `
            <div class="q-item">
                <h3 style="color:${team === 'red' ? '#b91c1c' : '#1d4ed8'};">${icon('flag')}${teamName}（耗時 ${s.elapsedTime} 秒）</h3>
                <p>輸入答案：<strong>${escapeHtml(s.answer) || '(無文字)'}</strong></p>
                ${s.sketchData ? `<img src="${s.sketchData}" class="sketch-preview">` : ''}
                ${s.pending ? `
                <div class="q-actions">
                    <button onclick="grade('${team}', 2)" class="gbtn green">${icon('circle-check')}先答對 (+2 AP)</button>
                    <button onclick="grade('${team}', 1)" class="gbtn yellow">${icon('circle-check')}後答對 (+1 AP)</button>
                    <button onclick="grade('${team}', 0)" class="gbtn red">${icon('circle-x')}答錯 (冷卻後重答)</button>
                </div>` : `<p style="color:#16a34a; font-weight:bold;">${icon('circle-check')} 已批改：答對</p>`}
            </div>`;
    }
    document.getElementById('submissionMonitor').innerHTML =
        html || '<p class="hint">手動批改題的學生作答會顯示在這裡。</p>';
});

function grade(team, ap) {
    socket.emit('manualGrade', { team, earnedAP: ap });
}
