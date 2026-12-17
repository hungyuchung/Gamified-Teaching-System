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
        let html = `<div class="q-lines ${noMath}">${$('qText').value || '<span class="hint">（題目內容）</span>'}</div>`;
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

// =====================================================================
// 匯入題目 (JSON)
// =====================================================================
const AI_PROMPT = `請幫我出題，只輸出一個 JSON 陣列，不要加任何說明文字、不要加註解。格式範例：
[
  {
    "bank": "一元二次方程式",
    "subject": "math",
    "type": "input",
    "text": "$x^2-5x+6=0$\\n請問較大的一解為？",
    "answers": ["3"]
  },
  {
    "bank": "一元二次方程式",
    "subject": "math",
    "type": "choice",
    "text": "方程式 $\\\\left(x-1\\\\right)^2=-4$ 的解的情形為何？",
    "options": ["相異兩實數解", "重根", "無實數解"],
    "answers": ["無實數解"]
  }
]

欄位說明：
- bank：題庫名稱 (同一批題目用同一個名稱)
- subject：math (數學) / science (自然) / language (語文)
- type：input (簡答，自動批改) / choice (選擇) / manual (老師手動批改，answers 給 [])
- text：題目文字，要換行請用 \\n
- options：只有選擇題需要，2～6 個選項文字，不要加 A. B. 這類編號
- answers：簡答題列出所有可接受的答案；選擇題填正確選項的「完整文字」

規則：
1. 數學式用 LaTeX，並用一個 $ 包起來，例如 $\\\\frac{3}{4}$、$\\\\sqrt{2}$。因為是 JSON，反斜線一律要寫兩個 (\\\\frac、\\\\sqrt、\\\\left()。
2. 數學與自然的簡答題，學生只能用數字鍵盤作答 (數字、負號 -、小數點 .、分數線 /)，所以答案只能用這些符號；分數請化成最簡分數 (例如 -3/2)，並在題目中提醒「以最簡分數作答」。
3. 語文科 (language) 的簡答題，學生用鍵盤打字；answers 可列出多種可接受的寫法。
4. 不要輸出 id 欄位。
5. 請逐題驗算答案是否正確。

我的需求：`;

let importChecked = null; // 最近一次檢查的內容 (內容改了就要重新檢查)

function openImport() {
    $('importDialog').hidden = false;
    $('importText').focus();
}
function closeImport() { $('importDialog').hidden = true; }

// AI 常把 JSON 包在 ```json ... ``` 裡，或前後多一段說明，這裡盡量取出陣列本體
function extractJson(text) {
    let t = text.replace(/^\uFEFF/, '').trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) t = fence[1].trim();
    if (!/^[\[{]/.test(t)) {
        const start = t.search(/[\[{]/);
        if (start >= 0) t = t.slice(start, Math.max(t.lastIndexOf(']'), t.lastIndexOf('}')) + 1);
    }
    return JSON.parse(t);
}

function importRequestBody(dryRun) {
    return JSON.stringify({ questions: importChecked.data, bank: $('importBank').value.trim(), dryRun });
}

function resetImportCheck() {
    importChecked = null;
    $('importDoBtn').disabled = true;
    $('importDoBtn').innerHTML = `${icon('check')}匯入`;
}

$('openImportBtn').onclick = openImport;
$('importCloseBtn').onclick = closeImport;
$('importDialog').addEventListener('mousedown', e => { if (e.target === $('importDialog')) closeImport(); });
$('importText').oninput = () => { resetImportCheck(); $('importResult').innerHTML = ''; };
$('importBank').oninput = () => { if (importChecked) resetImportCheck(); };

$('copyPromptBtn').onclick = async () => {
    const btn = $('copyPromptBtn');
    try {
        await navigator.clipboard.writeText(AI_PROMPT);
    } catch {
        // 非 https / localhost 時瀏覽器不讓網頁直接寫入剪貼簿，改用舊方法
        const ta = document.createElement('textarea');
        ta.value = AI_PROMPT; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove();
    }
    btn.innerHTML = `${icon('check')}已複製！`;
    setTimeout(() => btn.innerHTML = `${icon('copy')}複製 AI 提示詞`, 1800);
};

$('importFile').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('importText').value = await file.text();
    e.target.value = '';
    $('importText').dispatchEvent(new Event('input'));
    $('importCheckBtn').click();
};

$('importCheckBtn').onclick = async () => {
    const out = $('importResult');
    resetImportCheck();
    let data;
    try {
        data = extractJson($('importText').value);
    } catch (e) {
        out.innerHTML = `<p class="import-summary"><span class="bad">${icon('circle-alert')} JSON 格式有誤：${escapeHtml(e.message)}</span></p>
            <p class="hint">常見原因：少了逗號或括號、最後一項後面多了逗號、反斜線只寫了一個 (要寫 \\\\frac)。可以把錯誤訊息貼給 AI 請它修正。</p>`;
        return;
    }
    if (!Array.isArray(data) && Array.isArray(data?.questions)) data = data.questions;
    if (!Array.isArray(data)) data = [data];
    importChecked = { data };

    const res = await fetch('/api/questions/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: importRequestBody(true) });
    const r = await res.json();
    if (!r.success) { out.innerHTML = `<p class="import-summary"><span class="bad">${escapeHtml(r.message)}</span></p>`; resetImportCheck(); return; }

    const label = (x) => `第 ${x.index + 1} 題${x.text ? `「${escapeHtml(x.text.replace(/\s+/g, ' ').slice(0, 40))}」` : ''}`;
    out.innerHTML = `
        <p class="import-summary">共 ${r.total} 題：<span class="ok">可匯入 ${r.valid.length} 題</span>
            ${r.errors.length ? `、<span class="bad">有問題 ${r.errors.length} 題 (不會匯入)</span>` : ''}
            ${r.duplicates.length ? `、<span class="dup">題庫已有相同題目 ${r.duplicates.length} 題 (略過)</span>` : ''}</p>
        ${r.errors.length ? `<ul class="import-errors">${r.errors.map(x => `<li>${label(x)}：${escapeHtml(x.message)}</li>`).join('')}</ul>` : ''}
        ${r.duplicates.length ? `<ul class="import-errors" style="color:#b45309">${r.duplicates.map(x => `<li>${label(x)}</li>`).join('')}</ul>` : ''}
        <div class="import-preview">${r.valid.map(q => `
            <div class="q-item">
                <div class="q-tags">${subjectTag(q.subject)}${typeTag(q.type)}${bankTag(q.bank)}</div>
                ${questionBody(q)}
                <div class="q-actions">${answerHint(q)}</div>
            </div>`).join('')}</div>`;
    typeset(out);
    if (r.valid.length) {
        $('importDoBtn').disabled = false;
        $('importDoBtn').innerHTML = `${icon('check')}匯入 ${r.valid.length} 題`;
    }
};

$('importDoBtn').onclick = async () => {
    if (!importChecked) return;
    $('importDoBtn').disabled = true;
    const res = await fetch('/api/questions/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: importRequestBody(false) });
    const r = await res.json();
    if (!r.success) { alert(r.message); return; }
    closeImport();
    $('importText').value = '';
    $('importResult').innerHTML = '';
    resetImportCheck();
    showMsg(`已匯入 ${r.added} 題`);
};
