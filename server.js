const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6 }); // 允許傳輸手寫草稿圖片

app.use(express.static('public'));
app.use(express.json({ limit: '5mb' })); // 匯入題目時內容可能較大
// 數學相關套件由本機提供 (npm install 時下載)，教室沒有網路也能使用
app.use('/vendor/mathjax', express.static(path.join(__dirname, 'node_modules', 'mathjax', 'es5')));
app.use('/vendor/mathlive', express.static(path.join(__dirname, 'node_modules', 'mathlive')));

// ===== 資料存放位置：data/ 資料夾 =====
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
// 舊版把資料放在專案根目錄：自動搬到 data/
for (const name of ['questions.json', 'settings.json']) {
    const oldPath = path.join(__dirname, name);
    const newPath = path.join(DATA_DIR, name);
    if (fs.existsSync(oldPath) && !fs.existsSync(newPath)) fs.renameSync(oldPath, newPath);
}

// 設定圖片上傳儲存位置 (資料夾不存在時自動建立)
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

// 刪除題目用過的圖片檔 (只刪 /uploads/ 底下的檔案)
function removeUploadedImage(imageUrl) {
    if (!imageUrl || !imageUrl.startsWith('/uploads/')) return;
    const file = path.join(UPLOAD_DIR, path.basename(imageUrl));
    fs.unlink(file, () => {});
}

// ===== 題庫 =====
// 題目欄位：
//   bank         題庫標籤 (班級 / 年級 / 單元)
//   subject      科目：math 數學 / science 自然 / language 語文
//   type         題型：input 簡答 / choice 選擇 / manual 手動批改
//   answerMode   學生作答方式 (簡答、手動批改)：numpad 數字鍵盤 / text 文字輸入
//   text         題目內容 (可含 $算式$)
//   options      選擇題選項
//   answers      可接受的答案 (簡答可多個；選擇題為正確選項)
//   ignoreCase   比對時忽略英文大小寫
//   ignoreSpaces 比對時忽略所有空白
//   image        題目圖片
const DB_FILE = path.join(DATA_DIR, 'questions.json');
const DEFAULT_BANK = '未分類';
const SUBJECTS = ['math', 'science', 'language'];
// 讀取題庫檔 (去掉 Windows 記事本可能加上的 BOM)
function readQuestionsFile() {
    const list = JSON.parse(fs.readFileSync(DB_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(list)) throw new Error('最外層必須是 [ ... ] 陣列');
    return list;
}
let questions;
if (fs.existsSync(DB_FILE)) {
    try { questions = readQuestionsFile(); }
    catch (e) {
        console.error('\n[錯誤] data/questions.json 格式有誤，伺服器未啟動 (以免覆蓋你的題庫)：\n  ' + e.message + '\n請修正後再啟動。\n');
        process.exit(1);
    }
}
questions = questions || [
    {
        id: 1,
        bank: DEFAULT_BANK,
        subject: 'math',
        type: 'input',
        answerMode: 'numpad',
        text: '計算：$3x + 5 = 20$，請問 $x$ 是多少？',
        options: [],
        answers: ['5'],
        ignoreCase: false,
        ignoreSpaces: false,
        image: ''
    }
];
// 補齊舊版題目缺少的欄位
function normalizeQuestion(q) {
    q.bank = q.bank || DEFAULT_BANK;
    q.subject = SUBJECTS.includes(q.subject) ? q.subject : 'math';
    q.answerMode = q.answerMode === 'text' ? 'text' : 'numpad';
    q.options = Array.isArray(q.options) ? q.options : [];
    if (!Array.isArray(q.answers)) q.answers = q.answer ? [String(q.answer)] : [];
    delete q.answer;
    q.ignoreCase = !!q.ignoreCase;
    q.ignoreSpaces = !!q.ignoreSpaces;
    q.image = q.image || '';
    return q;
}
questions.forEach(normalizeQuestion);

let lastSavedText = '';
function saveQuestions() {
    lastSavedText = JSON.stringify(questions, null, 2);
    fs.writeFileSync(DB_FILE, lastSavedText);
}

function parseJsonArray(text) {
    try {
        const v = JSON.parse(text || '[]');
        return Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : [];
    } catch { return []; }
}

// 從表單資料整理出題目欄位
function questionFromBody(body) {
    const type = ['choice', 'input', 'manual'].includes(body.type) ? body.type : 'input';
    return normalizeQuestion({
        bank: (body.bank || '').trim(),
        subject: body.subject,
        type,
        answerMode: body.answerMode,
        text: body.text || '',
        options: type === 'choice' ? parseJsonArray(body.options) : [],
        answers: type === 'manual' ? [] : parseJsonArray(body.answers),
        ignoreCase: body.ignoreCase === 'true',
        ignoreSpaces: body.ignoreSpaces === 'true'
    });
}

// 比對答案：全形轉半形、去頭尾空白，再依題目設定忽略大小寫 / 空白
function normalizeAnswer(text, q) {
    let s = String(text ?? '').normalize('NFKC').trim();
    if (q.ignoreSpaces) s = s.replace(/\s+/g, '');
    if (q.ignoreCase) s = s.toLowerCase();
    return s;
}
function isCorrectAnswer(q, answer) {
    const given = normalizeAnswer(answer, q);
    return given !== '' && q.answers.some(a => normalizeAnswer(a, q) === given);
}

// 傳給學生端 / 觀戰視窗的題目：拿掉答案，避免從瀏覽器看到
function publicQuestion(q) {
    if (!q) return null;
    const { answers, ignoreCase, ignoreSpaces, ...rest } = q;
    return rest;
}

function questionsChanged() {
    saveQuestions();
    io.to('teacher').emit('questionsUpdated', questions); // 含答案，只傳給老師端
}

// API: 取得題庫
app.get('/api/questions', (req, res) => res.json(questions));

// API: 新增題目（支援圖片上傳）
app.post('/api/questions', upload.single('image'), (req, res) => {
    const newQ = {
        id: Date.now(),
        ...questionFromBody(req.body),
        image: req.file ? `/uploads/${req.file.filename}` : ''
    };
    questions.push(newQ);
    questionsChanged();
    res.json({ success: true, question: newQ });
});

// API: 編輯題目（可換圖或移除圖片）
app.put('/api/questions/:id', upload.single('image'), (req, res) => {
    const q = questions.find(item => item.id == req.params.id);
    if (!q) return res.status(404).json({ success: false, message: '找不到題目' });

    Object.assign(q, questionFromBody(req.body));
    if (req.file) {
        removeUploadedImage(q.image);
        q.image = `/uploads/${req.file.filename}`;
    } else if (req.body.removeImage === 'true') {
        removeUploadedImage(q.image);
        q.image = '';
    }
    questionsChanged();
    res.json({ success: true, question: q });
});

// ===== 匯入題目 (貼上 AI 產生的 JSON)：先檢查 (dryRun)，確認後才真的加入 =====
const TYPE_ALIASES = { input: 'input', '簡答': 'input', '簡答題': 'input', '填充': 'input',
    choice: 'choice', '選擇': 'choice', '選擇題': 'choice',
    manual: 'manual', '手動': 'manual', '手動批改': 'manual', '申論': 'manual' };
const SUBJECT_ALIASES = { math: 'math', '數學': 'math', science: 'science', '自然': 'science', '理化': 'science',
    language: 'language', '語文': 'language', '國文': 'language', '英文': 'language', '日文': 'language' };
const toList = v => (Array.isArray(v) ? v : (v === undefined || v === null || v === '') ? [] : [v])
    .map(x => String(x).trim()).filter(Boolean);
const sameText = (a, b) => String(a).replace(/\s+/g, '') === String(b).replace(/\s+/g, '');

// 把一筆匯入資料整理成題目；有問題就 throw 說明文字
function importItem(raw, bankOverride) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('每一題都要是 { ... } 物件');
    const text = String(raw.text ?? raw.question ?? '').trim();
    if (!text) throw new Error('缺少題目文字 (text)');
    const options = toList(raw.options);
    const typeKey = String(raw.type ?? '').trim();
    const type = TYPE_ALIASES[typeKey] || TYPE_ALIASES[typeKey.toLowerCase()] || (typeKey ? null : (options.length ? 'choice' : 'input'));
    if (!type) throw new Error(`題型「${typeKey}」看不懂，請用 input / choice / manual`);
    const subjectKey = String(raw.subject ?? '').trim();
    const subject = SUBJECT_ALIASES[subjectKey] || SUBJECT_ALIASES[subjectKey.toLowerCase()] || 'math';
    let answers = toList(raw.answers ?? raw.answer);

    if (type === 'choice') {
        if (options.length < 2) throw new Error('選擇題至少要 2 個選項 (options)');
        if (new Set(options).size !== options.length) throw new Error('選項有重複');
        // 答案寫成 A / B / C… 且選項裡沒有同樣文字時，換成對應選項
        answers = answers.map(a => {
            if (options.includes(a)) return a;
            const i = /^[A-Za-z]$/.test(a) ? a.toUpperCase().charCodeAt(0) - 65 : -1;
            return i >= 0 && i < options.length ? options[i] : a;
        });
        const wrong = answers.filter(a => !options.includes(a));
        if (wrong.length) throw new Error(`答案「${wrong.join('、')}」不在選項裡`);
        if (!answers.length) throw new Error('選擇題要指定正確答案 (answers)');
    } else if (type === 'input') {
        if (!answers.length) throw new Error('簡答題至少要 1 個正確答案 (answers)');
    } else {
        answers = [];
    }
    const isLang = subject === 'language';
    return normalizeQuestion({
        bank: String(bankOverride || raw.bank || '').trim(),
        subject, type,
        answerMode: raw.answerMode ?? (isLang ? 'text' : 'numpad'),
        text,
        options: type === 'choice' ? options : [],
        answers,
        ignoreCase: raw.ignoreCase ?? isLang,
        ignoreSpaces: raw.ignoreSpaces ?? isLang,
        image: ''
    });
}

app.post('/api/questions/import', (req, res) => {
    const body = req.body || {};
    let list = body.questions;
    if (list && !Array.isArray(list) && Array.isArray(list.questions)) list = list.questions;
    if (!Array.isArray(list)) return res.status(400).json({ success: false, message: '最外層必須是 [ ... ] 陣列' });

    const valid = [], errors = [], duplicates = [];
    list.forEach((raw, index) => {
        try {
            const q = importItem(raw, body.bank);
            const dup = questions.some(o => o.bank === q.bank && o.type === q.type && sameText(o.text, q.text))
                || valid.some(o => o.bank === q.bank && o.type === q.type && sameText(o.text, q.text));
            (dup ? duplicates : valid).push(dup ? { index, text: q.text } : q);
        } catch (e) {
            errors.push({ index, text: String(raw?.text ?? raw?.question ?? '').slice(0, 60), message: e.message });
        }
    });

    if (!body.dryRun && valid.length) {
        let id = Date.now();
        const used = new Set(questions.map(q => q.id));
        for (const q of valid) {
            while (used.has(id)) id++;
            used.add(id);
            questions.push({ id, ...q });
        }
        questionsChanged();
    }
    res.json({ success: true, dryRun: !!body.dryRun, total: list.length, valid, errors, duplicates, added: body.dryRun ? 0 : valid.length });
});

// API: 刪除題目
app.delete('/api/questions/:id', (req, res) => {
    const idx = questions.findIndex(item => item.id == req.params.id);
    if (idx === -1) return res.status(404).json({ success: false, message: '找不到題目' });
    const [removed] = questions.splice(idx, 1);
    removeUploadedImage(removed.image);
    questionsChanged();
    res.json({ success: true });
});

// ===== 遊戲設定 (存在 settings.json，重開伺服器也會保留) =====
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const DEFAULT_SETTINGS = {
    wrongCooldown: 5,   // 答錯冷卻秒數
    maxHp: 100,         // 城堡 HP 上限 (重置後從上限開始)
    maxWall: 100,       // 城牆 SHD 上限
    maxAp: 10,          // 行動點數 AP 上限
    attackDamage: 20,   // 投石攻擊傷害 (先扣城牆，再扣 HP)
    buildAmount: 15,    // 加固城牆每次增加的數值
    hideCorrectOnBoard: true // 大螢幕：答對 / 待批改的答案先隱藏，雙方都答對後才公開
};
const START_WALL = 20;  // 開局城牆值 (不超過城牆上限)

let settings = { ...DEFAULT_SETTINGS };
if (fs.existsSync(SETTINGS_FILE)) {
    try { settings = { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE)) }; } catch {}
}
function saveSettings() {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

function freshTeam(connected = false) {
    return { hp: settings.maxHp, wall: Math.min(START_WALL, settings.maxWall), ap: 0, connected };
}

// 遊戲狀態管理
let gameState = {
    red: freshTeam(),
    blue: freshTeam(),
    currentQuestion: null,
    questionStartTime: 0,
    submissions: {}, // 記錄各隊作答狀態 (含手繪圖片，只傳給老師端)
    cooldownUntil: { red: 0, blue: 0 }, // 各隊答錯後的冷卻結束時間 (ms)
    lastShown: {} // 各隊最近一次送出的內容 (給大螢幕顯示)
};

// 廣播給所有人的狀態：不含手繪圖片，避免拖慢學生 iPad
function publicState() {
    return {
        red: gameState.red,
        blue: gameState.blue,
        currentQuestion: publicQuestion(gameState.currentQuestion),
        settings
    };
}
function broadcastState() {
    io.emit('syncState', publicState());
}

// 大螢幕上要顯示的雙方送出內容
function boardView() {
    const bothCorrect = ['red', 'blue'].every(t => gameState.lastShown[t]?.status === 'correct');
    const view = {};
    for (const team of ['red', 'blue']) {
        const s = gameState.lastShown[team];
        if (!s) continue;
        const hidden = settings.hideCorrectOnBoard && s.status !== 'wrong' && !bothCorrect;
        view[team] = hidden
            ? { status: s.status, elapsedTime: s.elapsedTime, hidden: true }
            : { ...s, hidden: false };
    }
    return view;
}
function broadcastBoard() {
    io.to('board').emit('boardSubmissions', boardView());
}
function showOnBoard(team, data) {
    gameState.lastShown[team] = data;
    broadcastBoard();
}

function sendManualSubs(target = io.to('teacher')) {
    target.emit('manualSubmissionReceived', gameState.submissions);
}

// 加 AP，不超過上限；回傳實際增加的點數
function addAp(team, amount) {
    const before = gameState[team].ap;
    gameState[team].ap = Math.min(settings.maxAp, before + amount);
    return gameState[team].ap - before;
}

// 讓某隊進入答錯冷卻，並通知該隊所有裝置
function startCooldown(team, elapsedTime) {
    const seconds = Number(settings.wrongCooldown) || 0;
    gameState.cooldownUntil[team] = Date.now() + seconds * 1000;
    io.to(team).emit('answerResult', { correct: false, elapsedTime, cooldown: seconds });
}

// 學生重新連線 / 晚加入時，補送目前題目與作答狀態
function sendTeamStatus(socket, team) {
    if (!gameState.currentQuestion) return;
    socket.emit('newQuestion', publicQuestion(gameState.currentQuestion));
    const sub = gameState.submissions[team];
    const remainMs = gameState.cooldownUntil[team] - Date.now();
    if (sub?.isCorrect) socket.emit('teamStatus', 'done');
    else if (sub?.pending) socket.emit('teamStatus', 'waiting');
    else if (remainMs > 0) socket.emit('cooldownActive', { remaining: Math.ceil(remainMs / 1000) });
}

function toInt(v, min, max, fallback) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

io.on('connection', (socket) => {
    socket.emit('syncState', publicState());

    // 學生選擇隊伍
    socket.on('joinTeam', (team) => {
        if (team !== 'red' && team !== 'blue') return;
        socket.team = team;
        socket.join(team); // 同隊多台裝置共用作答狀態
        gameState[team].connected = true;
        broadcastState();
        sendTeamStatus(socket, team);
    });

    // 老師端 / 大螢幕登記身分，接收專屬資料
    socket.on('joinRole', (role) => {
        if (role === 'teacher') {
            socket.join('teacher');
            sendManualSubs(socket);
        } else if (role === 'board') {
            socket.join('board');
            if (gameState.currentQuestion) socket.emit('newQuestion', publicQuestion(gameState.currentQuestion));
            socket.emit('boardSubmissions', boardView());
        }
    });

    // 老師派發題目
    socket.on('pushQuestion', (qId) => {
        const q = questions.find(item => item.id == qId);
        if (!q) return;
        gameState.currentQuestion = q;
        gameState.questionStartTime = Date.now();
        gameState.submissions = {};
        gameState.cooldownUntil = { red: 0, blue: 0 };
        gameState.lastShown = {};
        io.emit('newQuestion', publicQuestion(q));
        broadcastBoard();
        sendManualSubs();
    });

    // 學生送出答案
    socket.on('submitAnswer', ({ team, answer, sketchData }) => {
        if (team !== 'red' && team !== 'blue') return;
        if (!gameState.currentQuestion) return;

        const prev = gameState.submissions[team];
        // 已答對，或手動批改題正在等老師批改：不再接受作答
        if (prev && (prev.isCorrect || prev.pending)) return;

        // 冷卻中：拒絕並告知剩餘秒數
        const remainMs = gameState.cooldownUntil[team] - Date.now();
        if (remainMs > 0) {
            socket.emit('cooldownActive', { remaining: Math.ceil(remainMs / 1000) });
            return;
        }

        const elapsedTime = ((Date.now() - gameState.questionStartTime) / 1000).toFixed(2);
        const q = gameState.currentQuestion;
        const ans = String(answer ?? '');

        // 如果是自動批改題型 (選擇題 / 簡答輸入)
        if (q.type !== 'manual') {
            const isCorrect = isCorrectAnswer(q, ans);

            if (isCorrect) {
                // 判斷是否為第一個答對者
                const otherTeam = team === 'red' ? 'blue' : 'red';
                const otherCorrect = gameState.submissions[otherTeam]?.isCorrect;
                const earnedAP = addAp(team, otherCorrect ? 1 : 2);
                gameState.submissions[team] = { team, answer: ans, elapsedTime, isCorrect: true };
                io.to(team).emit('answerResult', { correct: true, earnedAP, elapsedTime, apFull: gameState[team].ap >= settings.maxAp });
                broadcastState();
                showOnBoard(team, { answer: ans, elapsedTime, status: 'correct' });
            } else {
                // 答錯：不記錄為已作答，進入冷卻後可再次作答
                startCooldown(team, elapsedTime);
                showOnBoard(team, { answer: ans, elapsedTime, status: 'wrong' });
            }
        } else {
            // 手動批改題：即時回傳給老師端顯示時間與草稿
            gameState.submissions[team] = { team, answer: ans, sketchData, elapsedTime, pending: true };
            io.to(team).emit('waitingManualGrade', { elapsedTime });
            sendManualSubs();
            showOnBoard(team, { answer: ans, sketchData, elapsedTime, status: 'pending' });
        }
    });

    // 老師手動批改：earnedAP > 0 為答對給分，earnedAP = 0 為答錯 (進入冷卻、可重新作答)
    socket.on('manualGrade', ({ team, earnedAP }) => {
        const sub = gameState.submissions[team];
        if (!sub || !sub.pending) return; // 避免重複給分
        sub.pending = false;

        if (earnedAP > 0) {
            sub.isCorrect = true;
            const gained = addAp(team, earnedAP);
            io.to(team).emit('answerResult', { correct: true, earnedAP: gained, elapsedTime: sub.elapsedTime, apFull: gameState[team].ap >= settings.maxAp });
            io.emit('manualResultAnnounced', { team, earnedAP: gained });
            broadcastState();
            if (gameState.lastShown[team]) gameState.lastShown[team].status = 'correct';
        } else {
            delete gameState.submissions[team];
            startCooldown(team, sub.elapsedTime);
            if (gameState.lastShown[team]) gameState.lastShown[team].status = 'wrong';
        }
        broadcastBoard();
        io.to(socket.id).emit('gradeConfirmed');
        sendManualSubs();
    });

    // 老師更新遊戲設定
    socket.on('updateSettings', (next = {}) => {
        const oldMaxHp = settings.maxHp;
        settings = {
            wrongCooldown: toInt(next.wrongCooldown, 0, 120, settings.wrongCooldown),
            maxHp: toInt(next.maxHp, 1, 9999, settings.maxHp),
            maxWall: toInt(next.maxWall, 0, 9999, settings.maxWall),
            maxAp: toInt(next.maxAp, 1, 99, settings.maxAp),
            attackDamage: toInt(next.attackDamage, 1, 9999, settings.attackDamage),
            buildAmount: toInt(next.buildAmount, 1, 9999, settings.buildAmount),
            hideCorrectOnBoard: next.hideCorrectOnBoard === undefined ? settings.hideCorrectOnBoard : !!next.hideCorrectOnBoard
        };
        saveSettings();

        // 目前數值套用新上限：滿血的城堡跟著新上限回滿，其他數值超過上限就降到上限
        for (const team of ['red', 'blue']) {
            const t = gameState[team];
            t.hp = t.hp >= oldMaxHp ? settings.maxHp : Math.min(t.hp, settings.maxHp);
            t.wall = Math.min(t.wall, settings.maxWall);
            t.ap = Math.min(t.ap, settings.maxAp);
        }
        broadcastState();
        broadcastBoard();
    });

    // 學生消耗 AP 執行沙堡攻防動作
    socket.on('castleAction', ({ team, action }) => {
        if (team !== 'red' && team !== 'blue') return;
        const me = gameState[team];
        const enemy = gameState[team === 'red' ? 'blue' : 'red'];
        const enemyName = team === 'red' ? 'blue' : 'red';

        if (action === 'attack' && me.ap >= 1) {
            me.ap -= 1;
            let dmg = settings.attackDamage;
            // 先扣城牆，再扣城堡本體
            if (enemy.wall > 0) {
                const absorb = Math.min(enemy.wall, dmg);
                enemy.wall -= absorb;
                dmg -= absorb;
            }
            enemy.hp = Math.max(0, enemy.hp - dmg);
        } else if (action === 'build' && me.ap >= 1 && me.wall < settings.maxWall) {
            // 城牆已滿時不能加固
            me.ap -= 1;
            me.wall = Math.min(settings.maxWall, me.wall + settings.buildAmount);
        } else if (action === 'sandstorm' && me.ap >= 2) {
            me.ap -= 2;
            io.emit('triggerSandstorm', { target: enemyName });
        } else {
            return; // 點數不足或無法執行
        }

        broadcastState();
        io.emit('actionAnimation', { team, action });
    });

    // 重置遊戲 (HP 回到上限、城牆回到開局值、AP 歸零)
    socket.on('resetGame', () => {
        gameState.red = freshTeam(gameState.red.connected);
        gameState.blue = freshTeam(gameState.blue.connected);
        gameState.currentQuestion = null;
        gameState.submissions = {};
        gameState.cooldownUntil = { red: 0, blue: 0 };
        gameState.lastShown = {};
        broadcastState();
        broadcastBoard();
        sendManualSubs();
    });
});

// 伺服器執行中直接修改 / 取代 data/questions.json (例如貼上 AI 產生的題目) 時，自動重新載入
fs.watchFile(DB_FILE, { interval: 1000 }, () => {
    let text;
    try { text = fs.readFileSync(DB_FILE, 'utf8'); } catch { return; }
    if (text === lastSavedText) return; // 自己剛存的，不用重讀
    try {
        questions = readQuestionsFile().map(normalizeQuestion);
        console.log(`[題庫] 偵測到 questions.json 被修改，已重新載入 ${questions.length} 題`);
        io.to('teacher').emit('questionsUpdated', questions);
    } catch (e) {
        console.error('[題庫] questions.json 格式有誤，暫不載入 (目前題庫不變)：' + e.message);
    }
});

server.listen(3000, '0.0.0.0', () => {
    console.log('====================================');
    console.log('沙子城堡數學對戰伺服器已啟動！');
    console.log('遊戲設定與控場：http://localhost:3000/teacher.html');
    console.log('題目管理：http://localhost:3000/questions.html');
    console.log('大螢幕戰況：http://localhost:3000/board.html');
    console.log('學生 iPad 請連線至此電腦的區網 IP:3000');
    console.log('terminal : ipconfig');
    console.log('====================================');
});
