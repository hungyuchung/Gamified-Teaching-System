// MathJax 設定：必須在載入 MathJax 之前執行
// $...$ 與 $$...$$ 都當作「行內」算式，讓算式能接在文字中間，不會自己換行
window.MathJax = {
    tex: {
        inlineMath: [['$$', '$$'], ['$', '$'], ['\\(', '\\)']],
        displayMath: [['\\[', '\\]']],
        processEscapes: true // 想打出錢字號時寫成 \$
    },
    options: {
        ignoreHtmlClass: 'no-math' // 加上 class="no-math" 的區塊不排版 (語文科題目)
    }
};
