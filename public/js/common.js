// 各頁面共用的小工具

// 單色圖示 (來源 /assets/icons.svg，Lucide)，例：icon('save')
function icon(name) {
    return `<svg class="ic"><use href="/assets/icons.svg#i-${name}"></use></svg>`;
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 用 MathJax 排版數學式；MathJax 還沒載入時略過 (載入完成後會自動排版整頁)
function typeset(el) {
    window.MathJax?.typesetPromise?.(el ? [el] : undefined).catch(() => {});
}
