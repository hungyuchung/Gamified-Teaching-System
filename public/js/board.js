// 觀戰視窗 (board.html)
const socket = io();
socket.emit('joinRole', 'board');
let MAX = { hp: 100, wall: 100, ap: 10 };

const IDLE_TITLE = icon('castle') + '沙子城堡數學攻防戰 — 準備開始！';
document.getElementById('boardQ').innerHTML = IDLE_TITLE;

// 沙堡外觀共用 castle.js：依 HP / 城牆佔上限的比例分階段變化
function renderCastleSVG(hp, wall, teamColor) {
    return CastleArt.render({ hp, maxHp: MAX.hp, wall, maxWall: MAX.wall, color: teamColor, className: 'castle-svg', showLabel: true });
}

// 投石拋物線動畫
function launchBoulder(fromTeam, toTeam) {
    const boulder = document.getElementById('boulder');
    const fromEl = document.getElementById(fromTeam + 'Stage').getBoundingClientRect();
    const toEl = document.getElementById(toTeam + 'Stage').getBoundingClientRect();
    const targetPanel = document.getElementById(toTeam + 'Panel');

    const startX = fromEl.left + fromEl.width / 2;
    const startY = fromEl.top + 60;
    const endX = toEl.left + toEl.width / 2;
    const endY = toEl.top + 80;

    boulder.style.display = 'block';
    const duration = 600;
    const startTime = performance.now();

    function step(now) {
        const t = Math.min(1, (now - startTime) / duration);
        const x = startX + (endX - startX) * t;
        // 拋物線高度偏移
        const arc = -160 * 4 * t * (1 - t);
        const y = startY + (endY - startY) * t + arc;

        boulder.style.left = (x - 18) + 'px';
        boulder.style.top = (y - 18) + 'px';

        if (t < 1) {
            requestAnimationFrame(step);
        } else {
            boulder.style.display = 'none';
            targetPanel.classList.remove('hit-shake');
            void targetPanel.offsetWidth; // 觸發重繪
            targetPanel.classList.add('hit-shake');
        }
    }
    requestAnimationFrame(step);
}

socket.on('newQuestion', (q) => {
    const noMath = q.subject === 'language' ? 'no-math' : ''; // 語文科不排版算式
    document.getElementById('boardQ').innerHTML = `<span class="q-lines ${noMath}">目前題目：${q.text}</span>`;
    const grid = document.getElementById('boardOptions');
    if (q.type === 'choice' && q.options.length) {
        // 4 個以內排一列；更多時分兩列
        const n = q.options.length;
        const cols = n <= 4 ? n : Math.ceil(n / 2);
        grid.style.display = 'grid';
        grid.className = 'options-grid ' + noMath;
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        grid.innerHTML = q.options.map((o, i) =>
            `<div class="opt"><span class="opt-label">${String.fromCharCode(65 + i)}.</span>${o}</div>`).join('');
    } else {
        grid.style.display = 'none';
        grid.innerHTML = '';
    }
    typeset(document.querySelector('.question-banner'));
});

// 雙方送出的答案 / 手繪，顯示在各自沙堡上方
const STATUS = {
    correct: ['circle-check', '答對！'],
    wrong: ['circle-x', '答錯'],
    pending: ['hourglass', '等待老師批改']
};
socket.on('boardSubmissions', (view) => {
    for (const team of ['red', 'blue']) {
        const el = document.getElementById(team + 'Bubble');
        const s = view[team];
        if (!s) { el.className = 'answer-bubble glass'; el.innerHTML = ''; continue; }
        el.className = `answer-bubble glass show ${s.status}`;
        const [ic, text] = STATUS[s.status];
        const head = `<div class="bubble-status">${icon(ic)}${text}（${s.elapsedTime} 秒）</div>`;
        if (s.hidden) {
            el.innerHTML = head + `<div class="bubble-answer">${icon('eye-off')}</div><div class="bubble-status" style="color:#64748b;">答案稍後公開</div>`;
        } else {
            el.innerHTML = head +
                (s.sketchData ? `<img class="bubble-sketch" src="${s.sketchData}">` : '') +
                (s.answer ? `<div class="bubble-answer" style="${s.sketchData ? 'font-size:24px;' : ''}">${escapeHtml(s.answer)}</div>` : '');
        }
    }
});

socket.on('actionAnimation', ({ team, action }) => {
    const enemy = team === 'red' ? 'blue' : 'red';
    if (action === 'attack') {
        launchBoulder(team, enemy);
    } else if (action === 'sandstorm') {
        const storm = document.getElementById(enemy + 'Storm');
        storm.style.display = 'flex';
        setTimeout(() => { storm.style.display = 'none'; }, 3000);
    }
});

socket.on('syncState', (state) => {
    MAX = { hp: state.settings.maxHp, wall: state.settings.maxWall, ap: state.settings.maxAp };
    if (!state.currentQuestion) {
        document.getElementById('boardQ').innerHTML = IDLE_TITLE;
        document.getElementById('boardOptions').style.display = 'none';
    }
    ['red', 'blue'].forEach(t => {
        const d = state[t];
        const color = t === 'red' ? '#dc2626' : '#2563eb';
        document.getElementById(t + 'Hp').innerText = `${d.hp}/${MAX.hp}`;
        document.getElementById(t + 'HpBar').style.width = Math.min(100, d.hp / MAX.hp * 100) + '%';
        document.getElementById(t + 'Wall').innerText = `${d.wall}/${MAX.wall}`;
        document.getElementById(t + 'Ap').innerText = `${d.ap}/${MAX.ap}`;
        document.getElementById(t + 'Stage').innerHTML = renderCastleSVG(d.hp, d.wall, color);
    });
});
