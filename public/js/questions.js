// 題目管理 (questions.html)
const socket = io();
socket.emit('joinRole', 'teacher');

let allQuestions = [];
let editingId = null;
const $ = (id) => document.getElementById(id);

// =====================================================================
// 檢視切換：只看表單 / 只看題庫 / 並排 (記住上次的選擇)
// =====================================================================
function setView(view) {
    $('qMain').dataset.view = view;
    document.querySelectorAll('.view-tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    localStorage.setItem('questionsView', view);
}
document.querySelectorAll('.view-tabs button').forEach(b => b.onclick = () => setView(b.dataset.view));
setView(localStorage.getItem('questionsView') || 'split');

// =====================================================================
// 選項列 / 可接受答案列
// =====================================================================
function rowButtons(mathTargetId) {
    return `<button type="button" class="icon-btn math-only" title="插入算式" data-math-target="${mathTargetId}">${icon('sigma')}</button>
            <button type="button" class="icon-btn danger" title="刪除" data-remove-row>${icon('trash-2')}</button>`;
}

let rowSeq = 0;
function addOptionRow(text = '', checked = false) {
    const id = 'opt' + (++rowSeq);
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `<input type="radio" name="correctOpt" ${checked ? 'checked' : ''} title="設為正確答案">
        <span class="letter"></span>
        <input type="text" id="${id}" class="opt-text" placeholder="選項內容">
        ${rowButtons(id)}`;
    row.querySelector('.opt-text').value = text;
    $('optionList').appendChild(row);
    relabelOptions();
    return row;
}
function addAnswerRow(text = '') {
    const id = 'ans' + (++rowSeq);
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `<input type="text" id="${id}" class="ans-text" placeholder="例：5、3/4、apple">${rowButtons(id)}`;
    row.querySelector('.ans-text').value = text;
    $('answerList').appendChild(row);
    return row;
}
function relabelOptions() {
    $('optionList').querySelectorAll('.letter').forEach((el, i) => el.innerText = String.fromCharCode(65 + i) + '.');
}

$('addOptionBtn').onclick = () => { addOptionRow().querySelector('.opt-text').focus(); updatePreview(); };
$('addAnswerBtn').onclick = () => { addAnswerRow().querySelector('.ans-text').focus(); updatePreview(); };

// 刪除列、插入算式 (事件委派)
document.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-remove-row]');
    if (removeBtn) {
        removeBtn.closest('.item-row').remove();
        relabelOptions();
        updatePreview();
        return;
    }
    const mathBtn = e.target.closest('[data-math-target]');
    if (mathBtn) openMathEditor($(mathBtn.dataset.mathTarget));
});

function readOptions() {
    return [...$('optionList').querySelectorAll('.item-row')].map(row => ({
        text: row.querySelector('.opt-text').value.trim(),
        correct: row.querySelector('input[type="radio"]').checked
    })).filter(o => o.text);
}
function readAnswers() {
    return [...$('answerList').querySelectorAll('.ans-text')].map(i => i.value.trim()).filter(Boolean);
}

// =====================================================================
// 欄位顯示：依題型 / 科目切換
// =====================================================================
function toggleFields() {
    const type = $('qType').value;
    const subject = $('qSubject').value;
    $('choiceFields').style.display = type === 'choice' ? 'block' : 'none';
    $('answerFields').style.display = type === 'input' ? 'block' : 'none';
    $('answerModeField').style.visibility = type === 'choice' ? 'hidden' : 'visible';
    // 語文科不需要算式編輯器
    document.querySelectorAll('.math-only').forEach(el => el.style.display = subject === 'language' ? 'none' : '');
    if (type === 'choice' && !$('optionList').children.length) { addOptionRow('', true); addOptionRow(); addOptionRow(); addOptionRow(); }
    if (type === 'input' && !$('answerList').children.length) addAnswerRow();
    updatePreview();
}
$('qType').onchange = toggleFields;

// 換科目時套用適合的預設值 (語文：文字輸入、忽略大小寫與空白)
$('qSubject').onchange = () => {
    const lang = $('qSubject').value === 'language';
    $('qAnswerMode').value = lang ? 'text' : 'numpad';
    $('qIgnoreCase').checked = lang;
    $('qIgnoreSpaces').checked = lang;
    toggleFields();
};

// =====================================================================
// 預覽
// =====================================================================
let previewTimer = null;
function updatePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
        const type = $('qType').value;
        const noMath = $('qSubject').value === 'language' ? 'no-math' : '';
        let html = `<div class="${noMath}">${$('qText').value || '<span class="hint">（題目內容）</span>'}</div>`;
        if (type === 'choice') {
            html += `<div class="pv-opts ${noMath}">${readOptions().map((o, i) =>
                `<div class="pv-opt ${o.correct ? 'correct' : ''}"><b>${String.fromCharCode(65 + i)}.</b> ${o.text}</div>`).join('')}</div>`;
        } else if (type === 'input') {
            const answers = readAnswers();
            if (answers.length) html += `<div class="pv-answers ${noMath}">${icon('circle-check')} 正確答案：${answers.map(escapeHtml).join(' ／ ')}</div>`;
        }
        $('preview').innerHTML = html;
        typeset($('preview'));
    }, 250);
}
$('qForm').addEventListener('input', updatePreview);
$('qForm').addEventListener('change', updatePreview);

// =====================================================================
// 算式編輯器 (MathLive)：把算式以 $...$ 插入到文字中
// =====================================================================
const mathField = $('mathField');
let mathTarget = null;   // 要插入算式的輸入框
let mathRange = null;    // 要取代的文字範圍 [start, end]

if (window.MathfieldElement) {
    MathfieldElement.soundsDirectory = null;        // 關閉按鍵音效
    mathField.mathVirtualKeyboardPolicy = 'manual';  // 鍵盤由我們控制顯示
}

// 找出游標所在的 $...$ / $$...$$ 算式
function formulaAt(text, pos) {
    const re = /\$\$([^$]+)\$\$|\$([^$]+)\$/g;
    let m;
    while ((m = re.exec(text))) {
        if (pos >= m.index && pos <= m.index + m[0].length) {
            return { start: m.index, end: m.index + m[0].length, latex: m[1] ?? m[2] };
        }
    }
    return null;
}

function openMathEditor(target) {
    if (!target) return;
    mathTarget = target;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    const found = formulaAt(target.value, start);
    if (found) {
        mathRange = [found.start, found.end];
        mathField.value = found.latex;
    } else {
        mathRange = [start, end];
        mathField.value = '';
    }
    $('mathEditor').hidden = false;
    setTimeout(() => {
        mathField.focus();
        window.mathVirtualKeyboard?.show();
    }, 50);
}

function closeMathEditor() {
    $('mathEditor').hidden = true;
    window.mathVirtualKeyboard?.hide();
    mathTarget?.focus();
}

$('mathInsertBtn').onclick = () => {
    const latex = mathField.value.trim();
    if (mathTarget && latex) {
        const v = mathTarget.value;
        const insert = `$${latex}$`;
        mathTarget.value = v.slice(0, mathRange[0]) + insert + v.slice(mathRange[1]);
        const caret = mathRange[0] + insert.length;
        mathTarget.setSelectionRange(caret, caret);
        updatePreview();
    }
    closeMathEditor();
};
$('mathCancelBtn').onclick = closeMathEditor;
mathField.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('mathInsertBtn').click(); }
    if (e.key === 'Escape') { e.preventDefault(); closeMathEditor(); }
});

// =====================================================================
// 表單：新增 / 編輯 / 刪除
// =====================================================================
function showMsg(text, color = '#16a34a') {
    const m = $('formMsg');
    m.innerText = text;
    m.style.color = color;
    setTimeout(() => { if (m.innerText === text) m.innerText = ''; }, 2500);
}

// 儲存後只清空題目內容，題庫、科目、題型、作答方式保留，方便連續出同類題目
function resetForm() {
    editingId = null;
    $('qText').value = '';
    $('qImage').value = '';
    $('removeImage').checked = false;
    $('currentImageBox').style.display = 'none';
    $('optionList').innerHTML = '';
    $('answerList').innerHTML = '';
    $('formTitle').innerHTML = icon('plus') + '新增題目';
    $('submitBtn').innerHTML = icon('save') + '儲存至題庫';
    $('cancelEditBtn').style.display = 'none';
    toggleFields();
    renderQuestions();
}
$('cancelEditBtn').onclick = resetForm;

function startEdit(id) {
    const q = allQuestions.find(x => x.id === id);
    if (!q) return;
    editingId = id;
    $('qBank').value = q.bank;
    $('qSubject').value = q.subject;
    $('qType').value = q.type;
    $('qAnswerMode').value = q.answerMode;
    $('qText').value = q.text;
    $('qIgnoreCase').checked = q.ignoreCase;
    $('qIgnoreSpaces').checked = q.ignoreSpaces;
    $('qImage').value = '';
    $('removeImage').checked = false;
    $('currentImageBox').style.display = q.image ? 'block' : 'none';
    $('currentImage').src = q.image || '';

    $('optionList').innerHTML = '';
    $('answerList').innerHTML = '';
    if (q.type === 'choice') q.options.forEach(o => addOptionRow(o, q.answers.includes(o)));
    if (q.type === 'input') q.answers.forEach(a => addAnswerRow(a));

    $('formTitle').innerHTML = icon('square-pen') + '編輯題目';
    $('submitBtn').innerHTML = icon('save') + '儲存修改';
    $('cancelEditBtn').style.display = 'inline-flex';
    if ($('qMain').dataset.view === 'list') setView('form'); // 只顯示題庫時，自動切到表單
    toggleFields();
    renderQuestions();
}

async function deleteQ(id) {
    const q = allQuestions.find(x => x.id === id);
    if (!q || !confirm(`確定要刪除這題嗎？\n\n${q.text.slice(0, 60)}`)) return;
    await fetch(`/api/questions/${id}`, { method: 'DELETE' });
    if (editingId === id) resetForm();
    showMsg('已刪除');
}

$('qForm').onsubmit = async (e) => {
    e.preventDefault();
    const type = $('qType').value;
    let options = [], answers = [];
    if (type === 'choice') {
        const opts = readOptions();
        options = opts.map(o => o.text);
        answers = opts.filter(o => o.correct).map(o => o.text);
        if (options.length < 2) return showMsg('選擇題至少需要 2 個選項', '#dc2626');
        if (new Set(options).size !== options.length) return showMsg('選項內容不能重複', '#dc2626');
        if (!answers.length) return showMsg('請點選項左邊的圓點，設定正確答案', '#dc2626');
    } else if (type === 'input') {
        answers = readAnswers();
        if (!answers.length) return showMsg('請至少填一個可接受的答案', '#dc2626');
    }

    const formData = new FormData();
    formData.append('bank', $('qBank').value.trim());
    formData.append('subject', $('qSubject').value);
    formData.append('type', type);
    formData.append('answerMode', $('qAnswerMode').value);
    formData.append('text', $('qText').value);
    formData.append('options', JSON.stringify(options));
    formData.append('answers', JSON.stringify(answers));
    formData.append('ignoreCase', $('qIgnoreCase').checked);
    formData.append('ignoreSpaces', $('qIgnoreSpaces').checked);
    formData.append('removeImage', $('removeImage').checked);
    const file = $('qImage').files[0];
    if (file) formData.append('image', file);

    const url = editingId ? `/api/questions/${editingId}` : '/api/questions';
    const res = await fetch(url, { method: editingId ? 'PUT' : 'POST', body: formData });
    if (!res.ok) return showMsg('儲存失敗，請重試', '#dc2626');
    showMsg(editingId ? '已儲存修改' : '已新增至題庫');
    resetForm();
};

// =====================================================================
// 題庫列表
// =====================================================================
function renderQuestions() {
    const list = filterQuestions(allQuestions, $('bankFilter').value, $('searchBox').value);
    const box = $('questionList');
    box.innerHTML = list.length ? list.map(q => `
        <div class="q-item ${q.id === editingId ? 'editing' : ''}">
            <div class="q-tags">${subjectTag(q.subject)}${typeTag(q.type)}${bankTag(q.bank)}</div>
            ${questionBody(q)}
            <div class="q-actions">
                <button onclick="startEdit(${q.id})" class="gbtn blue">${icon('square-pen')}編輯</button>
                <button onclick="deleteQ(${q.id})" class="gbtn red">${icon('trash-2')}刪除</button>
                ${answerHint(q)}
            </div>
        </div>`).join('') : '<p class="hint">沒有符合的題目。</p>';
    typeset(box);
}
$('searchBox').oninput = renderQuestions;

function applyQuestions(list) {
    allQuestions = list;
    fillBankFilter($('bankFilter'), allQuestions);
    $('bankList').innerHTML = bankNames(allQuestions).map(n => `<option value="${escapeHtml(n)}">`).join('');
    renderQuestions();
}
socket.on('questionsUpdated', applyQuestions);
fetch('/api/questions').then(r => r.json()).then(applyQuestions);
toggleFields();
