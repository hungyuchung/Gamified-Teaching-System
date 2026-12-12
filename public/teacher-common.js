// 老師端兩個頁面共用的小工具

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const TYPE_NAMES = { input: '簡答題', choice: '選擇題', manual: '手動批改' };
function typeTag(type) {
    return `<span class="tag type-${type}">${TYPE_NAMES[type] || type}</span>`;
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

// MathJax 載入失敗 (例如沒網路) 時不影響操作
function typeset(el) {
    window.MathJax?.typesetPromise?.(el ? [el] : undefined).catch(() => {});
}
