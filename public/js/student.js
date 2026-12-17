// 學生端 (index.html)
const socket = io();
let myTeam = '';
let currentAns = '';

function selectTeam(team) {
    myTeam = team;
    document.getElementById('teamSelect').style.display = 'none';
    document.body.classList.add(team === 'red' ? 'team-red' : 'team-blue');
    document.getElementById('myTeamLabel').innerText = team === 'red' ? '紅隊沙堡' : '藍隊沙堡';
    // 🔴🔵
    socket.emit('joinTeam', team);
}

// 迷你沙堡繪製 (共用 castle.js，外觀依 HP / 城牆佔上限的比例變化)
function renderMiniCastleSVG(hp, wall, color) {
    return CastleArt.render({ hp, maxHp: STAT_MAX.hp, wall, maxWall: STAT_MAX.wall, color, className: 'mini-castle-svg' });
}

// 草稿紙初始化
const canvas = document.getElementById('sketchpad');
const ctx = canvas.getContext('2d');
let drawing = false;
let sketchDirty = false;

function resizeCanvas() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width === w && canvas.height === h) return;
    // 調整尺寸時保留原有筆跡
    const old = sketchDirty ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
    canvas.width = w;
    canvas.height = h;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (old) ctx.putImageData(old, 0, 0);
}
new ResizeObserver(resizeCanvas).observe(canvas);
resizeCanvas();

canvas.addEventListener('pointerdown', (e) => { drawing = true; sketchDirty = true; canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(e.offsetX, e.offsetY); });
canvas.addEventListener('pointermove', (e) => { if (drawing) { ctx.lineTo(e.offsetX, e.offsetY); ctx.stroke(); } });
canvas.addEventListener('pointerup', () => drawing = false);
canvas.addEventListener('pointercancel', () => drawing = false);
function clearCanvas() { ctx.clearRect(0, 0, canvas.width, canvas.height); sketchDirty = false; }

// ===== 作答狀態 =====
// none: 尚無題目 / open: 可作答 / cooldown: 答錯冷卻 / waiting: 等待老師批改 / done: 已答對
let currentQ = null;
let answerState = 'none';
let cooldownTimer = null;

function setAnswer(v) { currentAns = v; document.getElementById('ansDisplay').innerText = v; }
function pressKey(k) { setAnswer(currentAns + k); }
function backspace() { setAnswer(currentAns.slice(0, -1)); }
function clearAns() {
    setAnswer('');
    document.getElementById('textAnswer').value = '';
    document.querySelectorAll('#choiceContainer button').forEach(b => b.classList.remove('selected'));
}

function updateSubmitBtn(remaining) {
    const btn = document.getElementById('submitBtn');
    const labels = {
        none: icon('clock') + '等待題目...',
        open: icon('send') + '送出作答',
        cooldown: icon('hourglass') + `答錯冷卻中 ${remaining ?? ''} 秒`,
        waiting: icon('hourglass') + '等待老師批改...',
        done: icon('party-popper') + '已答對！'
    };
    btn.innerHTML = labels[answerState];
    btn.disabled = answerState !== 'open';
}

function setState(state) {
    answerState = state;
    if (state !== 'cooldown' && cooldownTimer) { clearInterval(cooldownTimer); cooldownTimer = null; }
    updateSubmitBtn();
}

function startCooldown(seconds) {
    clearAns();
    if (!seconds || seconds <= 0) { setState('open'); return; }
    setState('cooldown');
    const endAt = Date.now() + seconds * 1000;
    const tick = () => {
        const remain = Math.ceil((endAt - Date.now()) / 1000);
        if (remain <= 0) { setState('open'); return; }
        updateSubmitBtn(remain);
    };
    tick();
    cooldownTimer = setInterval(tick, 200);
}

let toastTimer = null;
function showToast(msg, color = '#16a34a', ms = 2500) {
    const t = document.getElementById('toast');
    t.innerText = msg;
    t.style.background = color + 'd9'; // 加一點透明度
    t.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.style.display = 'none', ms);
}

socket.on('newQuestion', (q) => {
    currentQ = q;
    clearAns();
    clearCanvas();
    const box = document.getElementById('questionBox');
    // 語文科不排版算式 (避免文字中的 $ 被當成數學式)
    const noMath = q.subject === 'language' ? 'no-math' : '';
    box.innerHTML = `<div class="q-lines ${noMath}">${q.text}</div>`;
    if (q.image) {
        const img = document.createElement('img');
        img.src = q.image;
        box.appendChild(img);
    }

    // 作答區：選擇題 → 選項按鈕；文字作答 → 文字輸入框；其他 → 數字鍵盤
    const numpad = document.getElementById('numpad');
    const cBox = document.getElementById('choiceContainer');
    const textBox = document.getElementById('textAnswerBox');
    const mode = q.type === 'choice' ? 'choice' : (q.answerMode === 'text' ? 'text' : 'numpad');
    numpad.style.display = mode === 'numpad' ? 'grid' : 'none';
    cBox.style.display = mode === 'choice' ? 'grid' : 'none';
    textBox.style.display = mode === 'text' ? 'flex' : 'none';
    document.getElementById('ansDisplay').style.display = mode === 'text' ? 'none' : '';
    cBox.className = 'choices ' + noMath;
    if (mode === 'choice') {
        // 依選項數量調整：4 個以內單欄，超過則雙欄，按鈕平均填滿作答區
        const n = q.options.length || 1;
        const cols = n > 4 ? 2 : 1;
        cBox.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        cBox.style.gridTemplateRows = `repeat(${Math.ceil(n / cols)}, 1fr)`;
        cBox.innerHTML = '';
        q.options.forEach((opt, i) => {
            const b = document.createElement('button');
            b.className = 'key';
            b.innerHTML = `<span class="choice-label">${String.fromCharCode(65 + i)}.</span>${opt}`;
            b.onclick = () => selectChoice(i);
            cBox.appendChild(b);
        });
    }

    document.getElementById('scratchHint').innerHTML = icon('pencil') +
        (q.type === 'manual' ? '手寫作答區（會連同答案一起送出）' : '計算紙（不會送出）');
    window.MathJax?.typesetPromise?.(); // MathJax 載入失敗(例如沒網路)時不影響作答
    setState('open');
});

// 文字作答：輸入即更新答案，按 Enter 送出
const textAnswer = document.getElementById('textAnswer');
textAnswer.addEventListener('input', () => { currentAns = textAnswer.value; });
textAnswer.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitAns(); }
});

// 選擇題：點選只會「選取」，需按送出才作答
function selectChoice(i) {
    const buttons = document.querySelectorAll('#choiceContainer button');
    buttons.forEach((b, idx) => b.classList.toggle('selected', idx === i));
    setAnswer(currentQ.options[i]);
}

function submitAns() {
    if (answerState !== 'open' || !currentQ) return;
    if (currentQ.type !== 'manual' && currentAns.trim() === '') {
        showToast('請先輸入或選擇答案', '#d97706', 1500);
        return;
    }
    // 只有手動批改題才送出手繪內容
    const sketchData = currentQ.type === 'manual' ? canvas.toDataURL('image/png') : null;
    socket.emit('submitAnswer', { team: myTeam, answer: currentAns, sketchData });
}

socket.on('answerResult', ({ correct, earnedAP, elapsedTime, cooldown, apFull }) => {
    if (correct) {
        setState('done');
        const apMsg = earnedAP > 0 ? `獲得 ${earnedAP} 點行動點數！` : '行動點數已達上限，快使用技能吧！';
        showToast(`答對了！(耗時 ${elapsedTime} 秒)\n${apMsg}${earnedAP > 0 && apFull ? '\n(AP 已滿)' : ''}`, '#16a34a', 3500); // ✅ 
    } else {
        showToast(cooldown > 0 ? `答案不正確！冷卻 ${cooldown} 秒後再試` : '答案不正確，請重新計算！', '#dc2626'); // ❌ 
        startCooldown(cooldown);
    }
});

socket.on('cooldownActive', ({ remaining }) => startCooldown(remaining));

// 重新連線時，伺服器補送本隊目前的作答狀態
socket.on('teamStatus', (status) => setState(status));

socket.on('waitingManualGrade', ({ elapsedTime }) => {
    setState('waiting');
    showToast(`已送出作答！(耗時 ${elapsedTime} 秒)\n等待老師批改中...`, '#2563eb');
});

// 數值上限：由老師端「遊戲設定」決定，伺服器同步過來
const STAT_MAX = { hp: 100, wall: 100, ap: 10 };
function setStatBar(key, value) {
    const max = STAT_MAX[key];
    const pct = max > 0 ? Math.max(0, Math.min(100, value / max * 100)) : 0;
    document.getElementById(key + 'Fill').style.width = pct + '%';
    document.getElementById(key + 'Val').innerText = `${value} / ${max}`;
}

// 依 AP 與城牆是否已滿，決定行動按鈕能不能按
function updateActionButtons(me) {
    document.getElementById('actAttack').disabled = me.ap < 1;
    document.getElementById('actBuild').disabled = me.ap < 1 || me.wall >= STAT_MAX.wall;
    document.getElementById('actSandstorm').disabled = me.ap < 2;
}

function doAction(action) {
    socket.emit('castleAction', { team: myTeam, action });
}

socket.on('triggerSandstorm', ({ target }) => {
    if (target === myTeam) {
        const overlay = document.getElementById('sandstormOverlay');
        overlay.style.display = 'flex';
        setTimeout(() => overlay.style.display = 'none', 3000);
    }
});

socket.on('actionAnimation', ({ team, action }) => {
    if (action === 'attack') {
        const enemy = team === 'red' ? 'blue' : 'red';
        const box = document.getElementById(enemy === 'red' ? 'miniRedBox' : 'miniBlueBox');
        box.classList.remove('mini-shake');
        void box.offsetWidth;
        box.classList.add('mini-shake');
    }
});

socket.on('syncState', (state) => {
    STAT_MAX.hp = state.settings.maxHp;
    STAT_MAX.wall = state.settings.maxWall;
    STAT_MAX.ap = state.settings.maxAp;
    // 老師重置遊戲時清空題目
    if (!state.currentQuestion && currentQ) {
        currentQ = null;
        document.getElementById('questionBox').innerText = '等待老師派發題目...';
        clearAns();
        setState('none');
    }
    document.getElementById('miniRedHp').innerText = state.red.hp;
    document.getElementById('miniBlueHp').innerText = state.blue.hp;
    document.getElementById('miniRedCastle').innerHTML = renderMiniCastleSVG(state.red.hp, state.red.wall, '#dc2626');
    document.getElementById('miniBlueCastle').innerHTML = renderMiniCastleSVG(state.blue.hp, state.blue.wall, '#2563eb');

    if (!myTeam) return;
    const me = state[myTeam];
    setStatBar('hp', me.hp);
    setStatBar('wall', me.wall);
    setStatBar('ap', me.ap);
    updateActionButtons(me);
});
