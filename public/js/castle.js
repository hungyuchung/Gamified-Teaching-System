// 沙堡繪製 (學生端迷你戰況與大螢幕共用)
// 依「HP / HP 上限」比例分 8 個外觀階段，城牆高度依「城牆 / 城牆上限」比例
//   ≥90%  宏偉完整：主塔尖頂、四座塔樓、旗幟、貝殼裝飾
//   75~90 外側旗幟被打落、主堡出現裂痕
//   60~75 左外塔崩落
//   45~60 兩座外塔都崩落、主塔尖頂斷裂
//   30~45 內側塔樓崩落、主塔只剩殘段、主堡頂部缺角
//   15~30 只剩主堡下半部殘骸
//   0~15  一堆沙丘與一根殘旗
//   0     完全崩塌
(function () {
    const SAND = '#fcd34d', SAND_SIDE = '#fbbf24', SAND_DARK = '#f59e0b', LINE = '#b45309', DOOR = '#78350f';

    function stageOf(ratio) {
        if (ratio <= 0) return -1;
        if (ratio < 0.15) return 0;
        if (ratio < 0.30) return 1;
        if (ratio < 0.45) return 2;
        if (ratio < 0.60) return 3;
        if (ratio < 0.75) return 4;
        if (ratio < 0.90) return 5;
        return 6;
    }

    // 城垛 (頂部凹凸)
    function crenels(x, w, y, size = 7) {
        let s = '';
        const n = Math.max(2, Math.floor(w / (size * 1.6)));
        const step = w / n;
        for (let i = 0; i < n; i++) {
            const cx = x + i * step + (step - size) / 2;
            s += `<rect x="${cx}" y="${y - size}" width="${size}" height="${size}" fill="${SAND}" stroke="${LINE}" stroke-width="2"/>`;
        }
        return s;
    }

    // 參差不齊的斷裂頂部 (崩塌的塔或牆)
    function brokenBlock(x, w, top, bottom, fill, seed = 1) {
        const pts = [[x, bottom], [x, top + 6 * (seed % 2)]];
        const n = 5;
        for (let i = 1; i < n; i++) {
            const dy = ((i * 7 + seed * 5) % 4) * 5;
            pts.push([x + (w * i) / n, top + dy]);
        }
        pts.push([x + w, top + 8 * ((seed + 1) % 2)], [x + w, bottom]);
        return `<polygon points="${pts.map(p => p.join(',')).join(' ')}" fill="${fill}" stroke="${LINE}" stroke-width="2.5" stroke-linejoin="round"/>`;
    }

    // 完整塔樓：塔身 + 陰影 + 窗 + 尖頂 (+ 旗)
    function tower(x, w, top, roofH, color, flag) {
        const cx = x + w / 2;
        let s = `<rect x="${x}" y="${top}" width="${w}" height="${228 - top}" fill="${SAND_SIDE}" stroke="${LINE}" stroke-width="2.5"/>`;
        s += `<rect x="${x + w * 0.68}" y="${top}" width="${w * 0.32}" height="${228 - top}" fill="${SAND_DARK}" opacity="0.35"/>`;
        s += `<rect x="${cx - 3.5}" y="${top + 16}" width="7" height="12" rx="3.5" fill="${DOOR}"/>`;
        s += `<polygon points="${x - 4},${top} ${cx},${top - roofH} ${x + w + 4},${top}" fill="${color}" stroke="${LINE}" stroke-width="2" stroke-linejoin="round"/>`;
        if (flag) {
            s += `<line x1="${cx}" y1="${top - roofH}" x2="${cx}" y2="${top - roofH - 16}" stroke="${DOOR}" stroke-width="2.5"/>`;
            s += `<polygon points="${cx},${top - roofH - 16} ${cx + 14},${top - roofH - 11} ${cx},${top - roofH - 6}" fill="${color}"/>`;
        }
        return s;
    }
    function brokenTower(x, w, top, seed) {
        return brokenBlock(x, w, top, 228, SAND_SIDE, seed) +
            `<rect x="${x + w * 0.68}" y="${top + 12}" width="${w * 0.32}" height="${216 - top}" fill="${SAND_DARK}" opacity="0.3"/>`;
    }

    // 牆面上的貝殼與海星裝飾
    function shells(x, y) {
        return `<circle cx="${x}" cy="${y}" r="3.2" fill="#fff7ed" stroke="${LINE}" stroke-width="1"/>` +
               `<circle cx="${x + 12}" cy="${y + 4}" r="2.4" fill="#fecaca" stroke="${LINE}" stroke-width="1"/>`;
    }
    function crack(path) {
        return `<path d="${path}" fill="none" stroke="#92400e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    function castleBody(stage, color) {
        let s = '';
        if (stage === -1) {
            return `<path d="M30 228 Q130 196 230 228 Z" fill="${SAND_DARK}" stroke="${LINE}" stroke-width="2"/>` +
                   `<path d="M70 228 Q110 214 140 228 Z" fill="${SAND_SIDE}"/>`;
        }
        if (stage === 0) {
            s += `<path d="M36 228 Q80 190 120 212 Q150 186 224 228 Z" fill="${SAND_SIDE}" stroke="${LINE}" stroke-width="2.5"/>`;
            s += `<line x1="150" y1="196" x2="156" y2="160" stroke="${DOOR}" stroke-width="3"/>`;
            s += `<polygon points="156,160 170,166 154,172" fill="${color}" opacity="0.85"/>`;
            return s;
        }

        // ---- 外側塔樓 (最遠，最先畫) ----
        if (stage >= 5) {
            s += tower(14, 32, 96, 40, color, stage >= 6);
            s += tower(214, 32, 96, 40, color, stage >= 6);
        } else if (stage === 4) {
            s += brokenTower(14, 32, 150, 1);
            s += tower(214, 32, 96, 40, color, false);
        } else if (stage >= 2) {
            s += brokenTower(14, 32, 168, 1);
            s += brokenTower(214, 32, 160, 2);
        }

        // ---- 外側連接牆 ----
        if (stage >= 3) {
            s += `<rect x="40" y="160" width="180" height="68" fill="${SAND}" stroke="${LINE}" stroke-width="2.5"/>`;
            s += crenels(40, 180, 160);
            s += shells(52, 192) + shells(196, 192);
        } else if (stage >= 1) {
            s += brokenBlock(40, 180, 184, 228, SAND, 3);
        }

        // ---- 內側塔樓 ----
        if (stage >= 3) {
            s += tower(56, 30, 118, 34, color, stage >= 6);
            s += tower(174, 30, 118, 34, color, stage >= 6);
        } else if (stage === 2) {
            s += brokenTower(56, 30, 150, 2);
            s += brokenTower(174, 30, 146, 1);
        }

        // ---- 主堡 ----
        if (stage >= 2) {
            const keepTop = 100;
            if (stage >= 3) {
                s += `<rect x="86" y="${keepTop}" width="88" height="${228 - keepTop}" fill="${SAND}" stroke="${LINE}" stroke-width="3"/>`;
                s += crenels(86, 88, keepTop, 8);
            } else {
                s += brokenBlock(86, 88, keepTop + 18, 228, SAND, 4);
            }
            // 窗戶
            s += `<rect x="100" y="136" width="10" height="16" rx="5" fill="${DOOR}"/><rect x="150" y="136" width="10" height="16" rx="5" fill="${DOOR}"/>`;
            s += shells(136, 160);
            if (stage >= 3) {
                // 立體陰影 + 橫向裝飾帶 + 貝殼
                s += `<rect x="148" y="${keepTop + 2}" width="25" height="${226 - keepTop}" fill="${SAND_DARK}" opacity="0.25"/>`;
                s += `<line x1="86" y1="128" x2="174" y2="128" stroke="${LINE}" stroke-width="2" stroke-dasharray="4 4"/>`;
                s += shells(118, 116);
            }
        } else if (stage === 1) {
            s += brokenBlock(80, 100, 166, 228, SAND, 5);
            s += `<line x1="150" y1="176" x2="154" y2="140" stroke="${DOOR}" stroke-width="3"/>`;
            s += `<polygon points="154,140 168,146 152,152" fill="${color}" opacity="0.85"/>`;
        }

        // ---- 城門 ----
        s += `<path d="M114 228 L114 196 A16 16 0 0 1 146 196 L146 228 Z" fill="${DOOR}" stroke="${LINE}" stroke-width="2"/>`;
        if (stage >= 3) {
            s += `<path d="M118 228 V198 M124 228 V192 M130 228 V190 M136 228 V192 M142 228 V198 M116 208 H144 M116 218 H144" stroke="#a16207" stroke-width="1.5" opacity="0.8"/>`;
        }

        // ---- 主塔 (中央最高) ----
        if (stage >= 4) {
            s += `<rect x="112" y="44" width="36" height="58" fill="${SAND_SIDE}" stroke="${LINE}" stroke-width="2.5"/>`;
            s += `<rect x="137" y="44" width="11" height="58" fill="${SAND_DARK}" opacity="0.3"/>`;
            s += `<rect x="125" y="60" width="10" height="16" rx="5" fill="${DOOR}"/>`;
            if (stage >= 5) {
                s += `<polygon points="106,44 130,4 154,44" fill="${color}" stroke="${LINE}" stroke-width="2" stroke-linejoin="round"/>`;
                s += `<line x1="130" y1="4" x2="130" y2="-14" stroke="${DOOR}" stroke-width="3"/>`;
                s += `<polygon points="130,-14 152,-7 130,0" fill="${color}"/>`;
            } else {
                s += crenels(112, 36, 44, 7);
            }
        } else if (stage === 3) {
            s += brokenBlock(112, 36, 70, 102, SAND_SIDE, 2);
        }

        // ---- 裂痕 ----
        if (stage >= 3 && stage <= 5) s += crack('M160 104 l-6 12 l5 8 l-7 10');
        if (stage >= 2 && stage <= 4) s += crack('M96 170 l8 10 l-4 8 l9 10');
        if (stage === 2 || stage === 3) s += crack('M64 190 l6 -10 l7 6') + crack('M190 186 l-6 9 l5 8');
        return s;
    }

    // 城牆護盾：前方的石牆，高度依比例 (最高 70)
    function wallLayer(wall, maxWall, showLabel) {
        if (wall <= 0) return '';
        const h = Math.max(14, 70 * Math.min(1, wall / Math.max(1, maxWall)));
        const y = 228 - h;
        let s = `<rect x="22" y="${y}" width="216" height="${h}" rx="4" fill="rgba(120,113,108,0.82)" stroke="#44403c" stroke-width="3"/>`;
        // 石磚紋路
        for (let row = y + 12; row < 226; row += 12) {
            s += `<line x1="24" y1="${row}" x2="236" y2="${row}" stroke="#57534e" stroke-width="1" opacity="0.6"/>`;
        }
        s += crenels(22, 216, y, 8).replaceAll(SAND, '#a8a29e').replaceAll(LINE, '#44403c');
        if (showLabel) {
            s += `<text x="130" y="${y + h / 2 + 6}" text-anchor="middle" fill="#fff" font-size="16" font-weight="bold">城牆 ${wall}</text>`;
        }
        return s;
    }

    function render({ hp, maxHp, wall, maxWall, color, className = '', showLabel = false }) {
        const stage = hp <= 0 ? -1 : stageOf(hp / Math.max(1, maxHp));
        return `<svg class="${className}" viewBox="0 -20 260 262" preserveAspectRatio="xMidYMax meet">
            <ellipse cx="130" cy="230" rx="124" ry="12" fill="#d97706"/>
            ${castleBody(stage, color)}
            ${wallLayer(wall, maxWall, showLabel)}
            ${stage === -1 && showLabel ? `<text x="130" y="140" text-anchor="middle" fill="#78350f" font-size="20" font-weight="bold">沙堡已崩塌</text>` : ''}
        </svg>`;
    }

    window.CastleArt = { render, stageOf };
})();
