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
app.use(express.json());

// 設定圖片上傳儲存位置
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'public/uploads/'),
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

// 讀取或初始化本地題庫
const DB_FILE = 'questions.json';
let questions = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE)) : [
    {
        id: 1,
        type: 'input',
        text: '計算：$$3x + 5 = 20$$，請問 $$x$$ 是多少？',
        options: [],
        answer: '5',
        image: ''
    }
];

function saveQuestions() {
    fs.writeFileSync(DB_FILE, JSON.stringify(questions, null, 2));
}

// API: 取得題庫
app.get('/api/questions', (req, res) => res.json(questions));

// API: 新增題目（支援圖片上傳）
app.post('/api/questions', upload.single('image'), (req, res) => {
    const newQ = {
        id: Date.now(),
        type: req.body.type, // 'choice', 'input', 'manual'
        text: req.body.text,
        options: req.body.options ? JSON.parse(req.body.options) : [],
        answer: req.body.answer || '',
        image: req.file ? `/uploads/${req.file.filename}` : ''
    };
    questions.push(newQ);
    saveQuestions();
    io.emit('questionsUpdated', questions);
    res.json({ success: true, question: newQ });
});

// 遊戲狀態管理
let gameState = {
    red: { hp: 100, wall: 20, ap: 0, connected: false },
    blue: { hp: 100, wall: 20, ap: 0, connected: false },
    currentQuestion: null,
    questionStartTime: 0,
    submissions: {}, // 記錄各隊作答時間與內容
    cooldownUntil: { red: 0, blue: 0 }, // 各隊答錯後的冷卻結束時間 (ms)
    settings: { wrongCooldown: 5 } // 答錯冷卻秒數 (老師端可調整)
};

// 讓某隊進入答錯冷卻，並通知該隊所有裝置
function startCooldown(team, elapsedTime) {
    const seconds = Number(gameState.settings.wrongCooldown) || 0;
    gameState.cooldownUntil[team] = Date.now() + seconds * 1000;
    io.to(team).emit('answerResult', { correct: false, elapsedTime, cooldown: seconds });
}

io.on('connection', (socket) => {
    socket.emit('syncState', gameState);

    // 學生選擇隊伍
    socket.on('joinTeam', (team) => {
        if (team !== 'red' && team !== 'blue') return;
        socket.team = team;
        socket.join(team); // 同隊多台裝置共用作答狀態
        gameState[team].connected = true;
        io.emit('syncState', gameState);
    });

    // 老師派發題目
    socket.on('pushQuestion', (qId) => {
        const q = questions.find(item => item.id == qId);
        if (!q) return;
        gameState.currentQuestion = q;
        gameState.questionStartTime = Date.now();
        gameState.submissions = {};
        gameState.cooldownUntil = { red: 0, blue: 0 };
        io.emit('newQuestion', q);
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
            const isCorrect = ans.trim() !== '' && ans.trim() === String(q.answer).trim();

            if (isCorrect) {
                // 判斷是否為第一個答對者
                const otherTeam = team === 'red' ? 'blue' : 'red';
                const otherCorrect = gameState.submissions[otherTeam]?.isCorrect;
                const earnedAP = otherCorrect ? 1 : 2;
                gameState.submissions[team] = { team, answer: ans, elapsedTime, isCorrect: true };
                gameState[team].ap += earnedAP;
                io.to(team).emit('answerResult', { correct: true, earnedAP, elapsedTime });
                io.emit('syncState', gameState);
            } else {
                // 答錯：不記錄為已作答，進入冷卻後可再次作答
                startCooldown(team, elapsedTime);
            }
        } else {
            // 手動批改題：即時回傳給老師端顯示時間與草稿
            gameState.submissions[team] = { team, answer: ans, sketchData, elapsedTime, pending: true };
            io.to(team).emit('waitingManualGrade', { elapsedTime });
            io.emit('manualSubmissionReceived', gameState.submissions);
        }
    });

    // 老師手動批改：earnedAP > 0 為答對給分，earnedAP = 0 為答錯 (進入冷卻、可重新作答)
    socket.on('manualGrade', ({ team, earnedAP }) => {
        const sub = gameState.submissions[team];
        if (!sub || !sub.pending) return; // 避免重複給分
        sub.pending = false;

        if (earnedAP > 0) {
            sub.isCorrect = true;
            gameState[team].ap += earnedAP;
            io.to(team).emit('answerResult', { correct: true, earnedAP, elapsedTime: sub.elapsedTime });
            io.emit('manualResultAnnounced', { team, earnedAP });
            io.emit('syncState', gameState);
        } else {
            delete gameState.submissions[team];
            startCooldown(team, sub.elapsedTime);
        }
        io.to(socket.id).emit('gradeConfirmed');
        io.emit('manualSubmissionReceived', gameState.submissions);
    });

    // 老師設定答錯冷卻秒數
    socket.on('setCooldown', (seconds) => {
        const n = Math.max(0, Math.min(120, Number(seconds) || 0));
        gameState.settings.wrongCooldown = n;
        io.emit('syncState', gameState);
    });

    // 學生消耗 AP 執行沙堡攻防動作
    socket.on('castleAction', ({ team, action }) => {
        const enemy = team === 'red' ? 'blue' : 'red';
        if (gameState[team].ap <= 0) return;

        if (action === 'attack' && gameState[team].ap >= 1) {
            gameState[team].ap -= 1;
            let dmg = 20;
            // 先扣城牆，再扣城堡本體
            if (gameState[enemy].wall > 0) {
                const absorb = Math.min(gameState[enemy].wall, dmg);
                gameState[enemy].wall -= absorb;
                dmg -= absorb;
            }
            gameState[enemy].hp = Math.max(0, gameState[enemy].hp - dmg);
        } else if (action === 'build' && gameState[team].ap >= 1) {
            gameState[team].ap -= 1;
            gameState[team].wall += 15;
        } else if (action === 'sandstorm' && gameState[team].ap >= 2) {
            gameState[team].ap -= 2;
            io.emit('triggerSandstorm', { target: enemy });
        }

        io.emit('syncState', gameState);
        io.emit('actionAnimation', { team, action });
    });

    // 重置遊戲
    socket.on('resetGame', () => {
        gameState.red = { hp: 100, wall: 20, ap: 0, connected: gameState.red.connected };
        gameState.blue = { hp: 100, wall: 20, ap: 0, connected: gameState.blue.connected };
        gameState.currentQuestion = null;
        gameState.submissions = {};
        gameState.cooldownUntil = { red: 0, blue: 0 };
        io.emit('syncState', gameState);
    });
});

server.listen(3000, '0.0.0.0', () => {
    console.log('====================================');
    console.log('沙子城堡數學對戰伺服器已啟動！');
    console.log('老師後台：http://localhost:3000/teacher.html');
    console.log('大螢幕戰況：http://localhost:3000/board.html');
    console.log('學生 iPad 請連線至此電腦的區網 IP:3000');
    console.log('terminal : ipconfig');
    console.log('====================================');
});