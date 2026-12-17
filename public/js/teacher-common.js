// 老師端兩個頁面共用的小工具

const TYPE_NAMES = { input: '簡答題', choice: '選擇題', manual: '手動批改' };
const TYPE_ICONS = { input: 'pencil', choice: 'check', manual: 'image' };
function typeTag(type) {
    return `<span class="tag type-${type}">${icon(TYPE_ICONS[type] || 'tag')}${TYPE_NAMES[type] || type}</span>`;
}
function bankTag(bank) {
    return `<span class="tag bank">${icon('tag')}${escapeHtml(bank)}</span>`;
}

const SUBJECTS = {
    math: { name: '數學', icon: 'sigma' },
    science: { name: '自然', icon: 'flask' },
    language: { name: '語文', icon: 'languages' }
};
function subjectTag(subject) {
    const s = SUBJECTS[subject] || SUBJECTS.math;
    return `<span class="tag subject-${subject}">${icon(s.icon)}${s.name}</span>`;
}

// 題目內容 (文字 + 選項 + 圖片)；語文科不排版算式
function questionBody(q) {
    const noMath = q.subject === 'language' ? 'no-math' : '';
    return `<div class="q-text q-lines ${noMath}">${q.text}</div>
        ${q.type === 'choice' ? `<div class="q-opts ${noMath}">${q.options.map((o, i) =>
            `<span class="${q.answers.includes(o) ? 'correct' : ''}">${String.fromCharCode(65 + i)}. ${o}</span>`).join('')}</div>` : ''}
        ${q.image ? `<img src="${q.image}" class="q-img">` : ''}`;
}

// 答案提示 (列表右下角)
function answerHint(q) {
    if (q.type === 'manual') return `<span class="hint">${icon(q.answerMode === 'text' ? 'keyboard' : 'calculator')}老師批改</span>`;
    if (q.type === 'choice') return '';
    const mode = q.answerMode === 'text' ? icon('keyboard') : icon('calculator');
    return `<span class="hint ${q.subject === 'language' ? 'no-math' : ''}">${mode}答案：${q.answers.map(escapeHtml).join(' ／ ')}</span>`;
}

// 取得所有題庫名稱 (依名稱排序)
function bankNames(questions) {
    return [...new Set(questions.map(q => q.bank || '未分類'))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}

// 題庫篩選下拉選單：保留目前選擇
function fillBankFilter(select, questions) {
    const prev = select.value || localStorage.getItem('bankFilter') || '';
    const names = bankNames(questions);
    select.innerHTML = `<option value="">全部題庫 (${questions.length})</option>` +
        names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)} (${questions.filter(q => q.bank === n).length})</option>`).join('');
    select.value = names.includes(prev) ? prev : '';
    // 記住上次選的題庫，切換頁面或重新整理後維持
    select.onchange = () => {
        localStorage.setItem('bankFilter', select.value);
        window.renderQuestions?.();
    };
}

function filterQuestions(questions, bank, keyword) {
    const kw = (keyword || '').trim().toLowerCase();
    return questions.filter(q =>
        (!bank || q.bank === bank) &&
        (!kw || q.text.toLowerCase().includes(kw)));
}
