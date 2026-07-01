// ═══════════════════════════════════════════════════════════════
//  HOÀNG CHESS ANALYSIS ENGINE — script.js (v3, dùng ảnh thật)
//  JS chỉ chạy stockfish.js lấy eval, gửi lên Flask để classifier.py
//  gốc xử lý logic. Bàn cờ & quân được vẽ bằng ảnh trong /chess,
//  nhãn dán đánh giá lấy từ /logo.
// ═══════════════════════════════════════════════════════════════

const $ = id => document.getElementById(id);
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }

/* ── Map quân cờ chess.js -> tên file ảnh trong /chess ──
   chess.js: piece.color = 'w'|'b', piece.type = 'p','n','b','r','q','k'
   File ảnh: wb.png = trắng+tượng, br.png = đen+xe, v.v. */
function pieceImgPath(piece) {
  return `chess/${piece.color}${piece.type}.png`;
}

/* ── Map nhãn phân loại -> tên file logo ── */
const LOGO_MAP = {
  book:       'logo/book.png',
  forced:     'logo/forced.png',
  brilliant:  'logo/brilliant.png',
  great:      'logo/great.png',
  best:       'logo/best.png',
  excellent:  'logo/excellent.png',
  good:       'logo/good.png',
  inaccuracy: 'logo/incorrect.png',
  mistake:    'logo/mistake.png',
  blunder:    'logo/blunder.png',
  miss:       'logo/miss.png',
};

const LABEL_TEXT_VI = {
  book: 'Giáo khoa', forced: 'Bắt buộc', brilliant: 'Thiên tài', great: 'Tuyệt vời',
  best: 'Tốt nhất', excellent: 'Xuất sắc', good: 'Tốt', inaccuracy: 'Không chính xác',
  mistake: 'Sai lầm', blunder: 'Sai lầm nghiêm trọng', miss: 'Bỏ lỡ',
};

/* ────────────────────────────────────────────────────────────
   STOCKFISH ENGINE WRAPPER
   ──────────────────────────────────────────────────────────── */
let engine = null;
let engineReady = false;
let _resolve = null;
let _curScore = null;
let _curBestMove = null;
let _multiPVScores = {};

function initEngine() {
  try {
    engine = new Worker('stockfish.js');
  } catch (e) {
    setStatus('error', 'Không tải được stockfish.js');
    return;
  }

  engine.onmessage = (e) => {
    const msg = e.data;

    if (msg === 'uciok') {
      engine.postMessage('setoption name Hash value 128');
      engine.postMessage('isready');
      return;
    }
    if (msg === 'readyok') {
      engineReady = true;
      setStatus('ready', 'Engine sẵn sàng');
      $('analyzeBtn').disabled = false;
      return;
    }

    const cpM   = msg.match(/score cp (-?\d+)/);
    const mateM = msg.match(/score mate (-?\d+)/);
    const mpvM  = msg.match(/multipv (\d+)/);
    const pvM   = msg.match(/ pv ([a-h][1-8][a-h][1-8]\S*)/);

    if (cpM)   _curScore = { type: 'cp',   value: parseInt(cpM[1]) };
    if (mateM) _curScore = { type: 'mate', value: parseInt(mateM[1]) };

    if (mpvM && (cpM || mateM)) {
      const idx = parseInt(mpvM[1]);
      const sc  = cpM ? { type:'cp', value:parseInt(cpM[1]) } : { type:'mate', value:parseInt(mateM[1]) };
      _multiPVScores[idx] = sc;
      if (idx === 1 && pvM) _curBestMove = pvM[1];
    } else if (pvM && !_curBestMove) {
      _curBestMove = pvM[1];
    }

    if (msg.startsWith('bestmove')) {
      const bmM = msg.match(/^bestmove (\S+)/);
      if (bmM && !_curBestMove) _curBestMove = bmM[1];
      if (_resolve) {
        const lines = [];
        const maxIdx = Math.max(...Object.keys(_multiPVScores).map(Number), 0);
        for (let i = 1; i <= maxIdx; i++) if (_multiPVScores[i]) lines.push(_multiPVScores[i]);
        _resolve({ score: _curScore, bestMove: _curBestMove, lines });
        _resolve = null;
      }
    }
  };

  engine.onerror = (err) => {
    console.error('Stockfish worker error:', err);
    setStatus('error', 'Engine lỗi — kiểm tra console (F12)');
  };
  engine.postMessage('uci');
}

function evalPosition(fen, depth = 14, multiPV = 1) {
  return new Promise(resolve => {
    _curScore = null; _curBestMove = null; _multiPVScores = {};
    _resolve = resolve;
    engine.postMessage(`setoption name MultiPV value ${multiPV}`);
    engine.postMessage(`position fen ${fen}`);
    engine.postMessage(`go depth ${depth}`);
  });
}

/* ────────────────────────────────────────────────────────────
   MAIN ANALYSIS FLOW
   ──────────────────────────────────────────────────────────── */
let analysisResults = [];
let positions = [];
let currentPly = 0;
let isAnalyzing = false;
let serverStats = null;

async function runAnalysis(pgn) {
  const g = new Chess();
  if (!g.load_pgn(pgn, { sloppy: true })) throw new Error('PGN không hợp lệ');

  const whiteName   = getHeader(pgn, 'White') || 'Trắng';
  const blackName   = getHeader(pgn, 'Black') || 'Đen';
  const whiteEloRaw = getHeader(pgn, 'WhiteElo');
  const blackEloRaw = getHeader(pgn, 'BlackElo');
  const whiteElo    = whiteEloRaw ? parseInt(whiteEloRaw) : 0;
  const blackElo    = blackEloRaw ? parseInt(blackEloRaw) : 0;

  $('whiteName').textContent = whiteName;
  $('blackName').textContent = blackName;
  $('whiteElo').textContent  = whiteElo > 0 ? 'ELO ' + whiteElo : 'ELO không rõ';
  $('blackElo').textContent  = blackElo > 0 ? 'ELO ' + blackElo : 'ELO không rõ';
  show('gameInfo'); show('boardArea'); show('navigator');

  const history = g.history({ verbose: true });
  const tmp = new Chess();
  positions = [tmp.fen()];
  for (const mv of history) { tmp.move(mv); positions.push(tmp.fen()); }

  buildCoords();
  currentPly = 0;
  renderBoard(positions[0]);
  updateNavLabel();
  $('scoreTag').classList.add('hidden');

  show('analysisProgress');
  hide('statsPanel'); hide('moveListWrap');

  const total = history.length;
  const ANALYSIS_DEPTH = 14;

  const fens = [], movesUci = [], evalsPre = [], evalsPost = [];

  // ── QUAN TRỌNG: mỗi vị trí (FEN) chỉ được Stockfish phân tích ĐÚNG 1 LẦN.
  // "Điểm sau nước i" và "điểm trước nước i+1" là CÙNG MỘT thế cờ, nên phải
  // dùng chung 1 kết quả phân tích (multipv=2) thay vì gọi engine 2 lần độc
  // lập cho cùng 1 FEN. Trước đây mỗi thế cờ bị phân tích lại 2 lần riêng
  // biệt -> ở độ sâu nông, 2 lần tìm kiếm cho ra điểm hơi khác nhau -> baseline
  // (val_pre) bị lệch -> wp_loss tính sai -> nước thí quân rõ ràng làm điểm
  // xấu đi vẫn bị chấm "Xuất sắc"/"Tốt nhất" một cách sai.
  let cached = await evalPosition(positions[0], ANALYSIS_DEPTH, 2);

  for (let i = 0; i < total; i++) {
    const moveObj = history[i];
    const fenBefore = positions[i];
    const fenAfter  = positions[i + 1];
    const whiteToMoveBefore = moveObj.color === 'w';

    $('progressCount').textContent = `${i + 1} / ${total}`;
    $('progressFill').style.width  = `${(i / total) * 100}%`;
    $('progressMove').textContent  = `Đang phân tích: ${moveObj.san}`;
    $('btnProgress').style.width   = `${(i / total) * 100}%`;

    const preResult = cached;
    const preLines = (preResult.lines.length ? preResult.lines : [preResult.score]).map((sc, idx) => ({
      score: sc, best_move: idx === 0 ? preResult.bestMove : null, white_to_move: whiteToMoveBefore,
    }));

    // Phân tích vị trí SAU nước này (multipv=2) — kết quả được tái sử
    // dụng làm "preResult" cho vòng lặp kế tiếp để đảm bảo tính nhất quán.
    const postResult = await evalPosition(fenAfter, ANALYSIS_DEPTH, 2);
    const postTopScore = postResult.lines.length ? postResult.lines[0] : postResult.score;
    const postLine = { score: postTopScore, white_to_move: !whiteToMoveBefore };

    fens.push(fenBefore);
    movesUci.push(moveObj.from + moveObj.to + (moveObj.promotion || ''));
    evalsPre.push(preLines);
    evalsPost.push(postLine);

    cached = postResult;
  }

  $('progressFill').style.width = '100%';
  $('btnProgress').style.width  = '100%';
  $('progressMove').textContent = 'Đang gửi dữ liệu tới máy chủ phân loại...';

  const resp = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fens, moves_uci: movesUci, evals_pre: evalsPre, evals_post: evalsPost,
      white_player: whiteName, black_player: blackName,
      white_elo: whiteElo, black_elo: blackElo,
    }),
  });

  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new Error(errData.error || `Server lỗi (${resp.status})`);
  }

  const data = await resp.json();
  analysisResults = data.results.map((r, i) => ({ ...r, move: history[i] }));
  serverStats = data.stats;

  $('progressMove').textContent = '✔ Phân tích hoàn tất!';

  renderMoveList();
  renderStats();
  show('statsPanel');
  show('moveListWrap');
  goToPly(0);
}

/* ────────────────────────────────────────────────────────────
   BOARD: tọa độ tự vẽ + quân ảnh định vị tuyệt đối
   ──────────────────────────────────────────────────────────── */
function buildCoords() {
  const filesEl = $('coordFiles');
  const ranksEl = $('coordRanks');
  filesEl.innerHTML = '';
  ranksEl.innerHTML = '';
  const files = 'abcdefgh';
  for (let c = 0; c < 8; c++) {
    const span = document.createElement('span');
    span.textContent = files[c];
    span.className = (c % 2 === 0) ? 'coord-dark' : 'coord-light';
    filesEl.appendChild(span);
  }
  for (let r = 8; r >= 1; r--) {
    const span = document.createElement('span');
    span.textContent = r;
    span.className = ((8 - r) % 2 === 0) ? 'coord-dark' : 'coord-light';
    ranksEl.appendChild(span);
  }
}

function sqToXY(sqName) {
  const file = sqName.charCodeAt(0) - 97; // a=0..h=7
  const rank = parseInt(sqName[1]);       // 1..8
  const x = file * 64;          // sẽ scale theo --sq-size qua CSS var đọc trong JS
  const y = (8 - rank) * 64;
  return { x, y };
}

function getSqSize() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sq-size'));
}

function squareToPixel(sqName) {
  const sq = getSqSize();
  const file = sqName.charCodeAt(0) - 97;
  const rank = parseInt(sqName[1]);
  return { left: file * sq, top: (8 - rank) * sq };
}

let currentPieceEls = {}; // sqName -> <img> element

function renderBoard(fen, lastMove = null, labelInfo = null, animate = false) {
  const tmp = new Chess(fen);
  const layer = $('piecesLayer');

  if (!animate) {
    layer.innerHTML = '';
    currentPieceEls = {};
  }

  const newPieces = {};
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sqName = String.fromCharCode(97 + c) + (8 - r);
      const piece = tmp.get(sqName);
      if (piece) newPieces[sqName] = piece;
    }
  }

  if (!animate) {
    // Vẽ toàn bộ lại (dùng khi nhảy cóc / khởi tạo)
    for (const [sqName, piece] of Object.entries(newPieces)) {
      const img = document.createElement('img');
      img.className = 'piece-img';
      img.src = pieceImgPath(piece);
      const pos = squareToPixel(sqName);
      img.style.left = pos.left + 'px';
      img.style.top  = pos.top + 'px';
      layer.appendChild(img);
      currentPieceEls[sqName] = img;
    }
  } else {
    // Animate: xoá hết, vẽ lại theo target (đơn giản & ổn định cho mọi loại nước đi)
    layer.innerHTML = '';
    currentPieceEls = {};
    for (const [sqName, piece] of Object.entries(newPieces)) {
      const img = document.createElement('img');
      img.className = 'piece-img';
      img.src = pieceImgPath(piece);
      const pos = squareToPixel(sqName);
      img.style.left = pos.left + 'px';
      img.style.top  = pos.top + 'px';
      layer.appendChild(img);
      currentPieceEls[sqName] = img;
    }
  }

  // Highlight ô vừa đi
  document.querySelectorAll('.sq-highlight').forEach(e => e.remove());
  if (lastMove) {
    for (const sqName of [lastMove.from, lastMove.to]) {
      const pos = squareToPixel(sqName);
      const hl = document.createElement('div');
      hl.className = 'sq-highlight';
      hl.style.left = pos.left + 'px';
      hl.style.top  = pos.top + 'px';
      layer.appendChild(hl);
    }
  }

  // Nhãn dán logo trên đầu quân vừa đi
  document.querySelectorAll('.label-badge-img').forEach(e => e.remove());
  if (lastMove && labelInfo && LOGO_MAP[labelInfo.classification]) {
    const pos = squareToPixel(lastMove.to);
    const sq = getSqSize();
    const badge = document.createElement('img');
    badge.className = 'label-badge-img';
    badge.src = LOGO_MAP[labelInfo.classification];
    badge.title = LABEL_TEXT_VI[labelInfo.classification] || labelInfo.classification;
    badge.style.left = (pos.left + sq - 20) + 'px';
    badge.style.top  = (pos.top - 10) + 'px';
    layer.appendChild(badge);
  }
}

/* ── Score tag hiển thị sau mỗi nước (+1.15 / -2.35) ── */
function updateScoreTag(r) {
  const tag = $('scoreTag');
  if (!r || !r.score_display) { tag.classList.add('hidden'); return; }

  tag.textContent = r.score_display;
  tag.classList.remove('hidden', 'positive', 'negative', 'neutral');

  if (r.score_display.startsWith('#')) {
    tag.classList.add(r.score_display.includes('+') ? 'positive' : 'negative');
  } else {
    const val = parseFloat(r.score_display);
    if (val > 0.05) tag.classList.add('positive');
    else if (val < -0.05) tag.classList.add('negative');
    else tag.classList.add('neutral');
  }

  // Định vị tag trên ô vừa đi
  const pos = squareToPixel(r.move.to);
  const sq = getSqSize();
  tag.style.left = (pos.left + sq / 2) + 'px';
  tag.style.top  = pos.top + 'px';
}

/* ── Eval bar ── */
function updateEvalBar(scoreDisplay) {
  const fill = $('evalBarFill');
  const lw = $('evalLabelW'), lb = $('evalLabelB');

  if (!scoreDisplay) { fill.style.height = '50%'; lw.textContent = '0.0'; lb.textContent = ''; return; }

  if (scoreDisplay.startsWith('#')) {
    const whiteWinning = scoreDisplay.includes('+');
    fill.style.height = whiteWinning ? '95%' : '5%';
    const lbl = 'M' + scoreDisplay.replace('#', '').replace('+', '').replace('-', '');
    lw.textContent = whiteWinning ? lbl : '';
    lb.textContent = whiteWinning ? '' : lbl;
  } else {
    const cpWhite = parseFloat(scoreDisplay) * 100;
    const wp = 1 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cpWhite))));
    fill.style.height = (wp * 100) + '%';
    if (cpWhite >= 0) { lw.textContent = scoreDisplay; lb.textContent = ''; }
    else              { lw.textContent = '';            lb.textContent = scoreDisplay; }
  }
}

/* ────────────────────────────────────────────────────────────
   MOVE LIST
   ──────────────────────────────────────────────────────────── */
function renderMoveList() {
  const ml = $('moveList'); ml.innerHTML = '';
  let pairEl = null;

  for (const r of analysisResults) {
    const isWhite = r.turn === 'White';
    if (isWhite) {
      pairEl = document.createElement('div');
      pairEl.className = 'move-pair';
      const numEl = document.createElement('div');
      numEl.className = 'move-num';
      numEl.textContent = Math.ceil(r.ply / 2);
      pairEl.appendChild(numEl);
      ml.appendChild(pairEl);
    }

    const logoSrc = LOGO_MAP[r.classification] || '';
    const txtCls  = 'txt-' + r.classification;
    const scoreCls = r.score_display
      ? (r.score_display.startsWith('#')
          ? (r.score_display.includes('+') ? 'positive' : 'negative')
          : (parseFloat(r.score_display) > 0.05 ? 'positive' : parseFloat(r.score_display) < -0.05 ? 'negative' : 'neutral'))
      : 'neutral';

    const cell = document.createElement('div');
    cell.className = 'move-cell';
    cell.dataset.ply = r.ply;
    cell.innerHTML = `
      ${logoSrc ? `<img class="move-icon" src="${logoSrc}" alt="">` : ''}
      <span class="move-san">${r.move_san}</span>
      <span class="move-badge-text ${txtCls}">${LABEL_TEXT_VI[r.classification] || r.classification}</span>
      <span class="move-score ${scoreCls}">${r.score_display || ''}</span>
    `;
    cell.addEventListener('click', () => goToPly(r.ply));
    if (pairEl) pairEl.appendChild(cell);
  }
}

function highlightMoveCell(ply) {
  document.querySelectorAll('.move-cell').forEach(el => el.classList.remove('active'));
  if (ply > 0) {
    const el = document.querySelector(`.move-cell[data-ply="${ply}"]`);
    if (el) { el.classList.add('active'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
}

/* ────────────────────────────────────────────────────────────
   STATS
   ──────────────────────────────────────────────────────────── */
const FULL_TABLE_LABELS = ['brilliant', 'great', 'book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

function renderStats() {
  renderSide('statsWhite', serverStats.White, 'chess/wk.png');
  renderSide('statsBlack', serverStats.Black, 'chess/bk.png');
  renderFullStatsTable();
  drawEvalSparkline();
}

function renderFullStatsTable() {
  const wCounts = serverStats.White ? serverStats.White.label_counts : {};
  const bCounts = serverStats.Black ? serverStats.Black.label_counts : {};

  let html = '';
  for (const lbl of FULL_TABLE_LABELS) {
    const w = wCounts[lbl] || 0;
    const b = bCounts[lbl] || 0;
    if (w === 0 && b === 0) continue;
    html += `
      <div class="sft-row">
        <div class="sft-val txt-${lbl}">${w}</div>
        <div class="sft-label"><img src="${LOGO_MAP[lbl]}" alt="">${LABEL_TEXT_VI[lbl]}</div>
        <div class="sft-val right txt-${lbl}">${b}</div>
      </div>
    `;
  }
  $('statsFullTable').innerHTML = html;
}

/* ── Biểu đồ mini thể hiện diễn biến điểm số (win%) toàn ván ── */
function drawEvalSparkline() {
  const canvas = $('evalSparkline');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.parentElement.clientWidth;
  const h = canvas.clientHeight || 56;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // wp: tỉ lệ thắng của Trắng (0..1) tại mỗi ply, dùng score_display quy đổi
  const wp = [0.5];
  for (const r of analysisResults) {
    if (!r.score_display) { wp.push(wp[wp.length - 1]); continue; }
    if (r.score_display.startsWith('#')) {
      wp.push(r.score_display.includes('+') ? 0.98 : 0.02);
    } else {
      const cpWhite = parseFloat(r.score_display) * 100;
      const val = 1 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cpWhite))));
      wp.push(val);
    }
  }
  if (wp.length < 2) return;

  const stepX = w / (wp.length - 1);
  const toY = v => h - v * h;

  // Vùng tô: trên đường là phần Trắng ưu thế, dưới là Đen
  ctx.beginPath();
  ctx.moveTo(0, toY(wp[0]));
  wp.forEach((v, i) => ctx.lineTo(i * stepX, toY(v)));
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(240,240,248,0.35)');
  grad.addColorStop(1, 'rgba(240,240,248,0.03)');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, toY(wp[0]));
  wp.forEach((v, i) => ctx.lineTo(i * stepX, toY(v)));
  ctx.strokeStyle = '#e2b96f';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Đường giữa (50%)
  ctx.beginPath();
  ctx.moveTo(0, toY(0.5));
  ctx.lineTo(w, toY(0.5));
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function renderSide(elId, s, iconSrc) {
  if (!s) { $(elId).innerHTML = ''; return; }

  const accColor = s.avg_accuracy >= 90 ? '#2ecc71' : s.avg_accuracy >= 75 ? '#f39c12' : '#e74c3c';
  const perfStr  = (s.performance !== null && s.performance !== undefined) ? `~${s.performance} Elo` : 'N/A';

  let chipsHTML = '';
  for (const lbl of ['brilliant', 'great', 'miss', 'blunder', 'mistake', 'inaccuracy']) {
    const count = s.label_counts[lbl];
    if (count) {
      chipsHTML += `<span class="label-chip chip-${lbl}"><img src="${LOGO_MAP[lbl]}" alt="">${LABEL_TEXT_VI[lbl]} ×${count}</span>`;
    }
  }

  $(elId).innerHTML = `
    <div class="stats-side-title">
      <img src="${iconSrc}" alt="">
      ${s.player_name}${s.player_elo > 0 ? `<span style="font-family:var(--font-mono);font-size:11px;color:var(--gold-dim);font-weight:400"> ${s.player_elo}</span>` : ''}
    </div>
    <div class="accuracy-bar-wrap"><div class="accuracy-bar" style="width:${s.avg_accuracy}%;background:${accColor}"></div></div>
    <div class="stats-row"><span class="stats-key">Độ chính xác</span><span class="stats-val" style="color:${accColor}">${s.avg_accuracy.toFixed(1)}%</span></div>
    <div class="stats-row"><span class="stats-key">ACPL</span><span class="stats-val" style="color:var(--text-2)">${s.avg_cp_loss.toFixed(1)}</span></div>
    <div class="stats-row"><span class="stats-key">Hiệu suất</span><span class="stats-val" style="color:var(--blue)">${perfStr}</span></div>
    ${chipsHTML ? `<div class="label-chips">${chipsHTML}</div>` : ''}
  `;
}

/* ────────────────────────────────────────────────────────────
   NAVIGATION
   ──────────────────────────────────────────────────────────── */
function goToPly(ply) {
  if (!positions[ply]) return;
  currentPly = ply;

  const r = ply > 0 ? analysisResults[ply - 1] : null;
  const lastMove = r ? r.move : null;

  renderBoard(positions[ply], lastMove, r, true);
  updateNavLabel();
  highlightMoveCell(ply);
  updateScoreTag(r);
  updateEvalBar(r ? r.score_display : null);
}

function updateNavLabel() {
  if (currentPly === 0) { $('navLabel').textContent = 'Khởi đầu'; return; }
  const r = analysisResults[currentPly - 1];
  const moveNum = Math.ceil(currentPly / 2);
  $('navLabel').textContent = `${moveNum}${r.turn === 'Black' ? '...' : '.'} ${r.move_san}`;
}

document.addEventListener('keydown', e => {
  if (!analysisResults.length) return;
  if (e.key === 'ArrowLeft')  goToPly(Math.max(0, currentPly - 1));
  if (e.key === 'ArrowRight') goToPly(Math.min(positions.length - 1, currentPly + 1));
  if (e.key === 'ArrowUp')    goToPly(0);
  if (e.key === 'ArrowDown')  goToPly(positions.length - 1);
});

$('navFirst').onclick = () => goToPly(0);
$('navPrev').onclick  = () => goToPly(Math.max(0, currentPly - 1));
$('navNext').onclick  = () => goToPly(Math.min(positions.length - 1, currentPly + 1));
$('navLast').onclick  = () => goToPly(positions.length - 1);

/* ────────────────────────────────────────────────────────────
   ANALYZE (dùng chung cho cả dán PGN thủ công lẫn chọn ván từ Chess.com)
   ──────────────────────────────────────────────────────────── */
async function analyzePgn(pgn) {
  if (isAnalyzing || !engineReady) return;
  if (!pgn || !pgn.trim()) { showToast('Không có dữ liệu PGN để phân tích!', true); return; }

  stopAutoplay();

  try {
    isAnalyzing = true;
    $('analyzeBtn').disabled = true;
    $('btnText').textContent = '⏳ Đang phân tích...';
    setStatus('busy', 'Đang chạy phân tích...');

    await runAnalysis(pgn);

    setStatus('ready', 'Engine sẵn sàng');
    $('btnText').textContent = '⚡ PHÂN TÍCH VÁN ĐẤU';
    $('btnProgress').style.width = '0%';
    showToast('✔ Phân tích hoàn tất!');
  } catch (err) {
    showToast('Lỗi: ' + err.message, true);
    console.error(err);
    setStatus('ready', 'Engine sẵn sàng');
    $('btnText').textContent = '⚡ PHÂN TÍCH VÁN ĐẤU';
  } finally {
    isAnalyzing = false;
    $('analyzeBtn').disabled = false;
  }
}

$('analyzeBtn').addEventListener('click', () => {
  analyzePgn($('pgnInput').value.trim());
});

/* ────────────────────────────────────────────────────────────
   TABS: DÁN PGN  ⇄  CHESS.COM
   ──────────────────────────────────────────────────────────── */
$('tabPgn').addEventListener('click', () => {
  $('tabPgn').classList.add('active');
  $('tabChesscom').classList.remove('active');
  show('pgnCard'); hide('ccCard');
});
$('tabChesscom').addEventListener('click', () => {
  $('tabChesscom').classList.add('active');
  $('tabPgn').classList.remove('active');
  hide('pgnCard'); show('ccCard');
});

/* ────────────────────────────────────────────────────────────
   CHESS.COM — TRA CỨU & DUYỆT VÁN ĐẤU
   (dựa theo logic của a.py: quét lùi theo từng tháng, gộp ván đấu,
   phân trang bằng nút "Tải thêm")
   ──────────────────────────────────────────────────────────── */
let ccUsername = '';
let ccCursor = null;   // { year, month } — tháng tiếp theo (cũ hơn) cần tải
let ccGames = [];      // toàn bộ ván đã tải, mới nhất trước

function ccSetStatus(text, isError = false) {
  const el = $('ccStatus');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

function ccPrevMonth(cursor) {
  let { year, month } = cursor;
  month -= 1;
  if (month < 1) { month = 12; year -= 1; }
  return { year, month };
}

async function ccFetchMonth(username, year, month) {
  const mm = String(month).padStart(2, '0');
  const url = `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/${year}/${mm}`;
  const resp = await fetch(url);
  if (resp.status === 404) return [];
  if (!resp.ok) throw new Error(`Không thể tải dữ liệu (mã lỗi ${resp.status})`);
  const data = await resp.json();
  return (data.games || []).slice().reverse(); // mới nhất trước
}

// Quét lùi từng tháng cho tới khi gom đủ ít nhất `minCount` ván (hoặc hết dữ liệu)
async function ccLoadMoreMonths(minCount = 10, maxMonthsScan = 12) {
  let scanned = 0;
  let gathered = [];
  while (scanned < maxMonthsScan && gathered.length < minCount && ccCursor) {
    const batch = await ccFetchMonth(ccUsername, ccCursor.year, ccCursor.month);
    gathered = gathered.concat(batch);
    scanned++;
    const now = new Date();
    const isEpoch = ccCursor.year < 2005; // chess.com ra đời ~2007, chặn quét vô hạn
    ccCursor = isEpoch ? null : ccPrevMonth(ccCursor);
  }
  return gathered;
}

$('ccSearchBtn').addEventListener('click', ccStartSearch);
$('ccUsernameInput').addEventListener('keydown', e => { if (e.key === 'Enter') ccStartSearch(); });

async function ccStartSearch() {
  const username = $('ccUsernameInput').value.trim();
  if (!username) { ccSetStatus('Vui lòng nhập tên người dùng.', true); return; }

  ccUsername = username;
  ccGames = [];
  $('ccGamesList').innerHTML = '';
  hide('ccLoadMoreBtn');
  $('ccSearchBtn').disabled = true;
  ccSetStatus('⏳ Đang tải danh sách ván đấu...');

  const now = new Date();
  ccCursor = { year: now.getFullYear(), month: now.getMonth() + 1 };

  try {
    const games = await ccLoadMoreMonths(10, 6);
    ccGames = games;
    if (!ccGames.length) {
      ccSetStatus('Không tìm thấy ván đấu nào cho người dùng này.', true);
    } else {
      ccSetStatus(`Đã tải ${ccGames.length} ván đấu gần nhất.`);
      ccRenderGamesList();
      if (ccCursor) show('ccLoadMoreBtn');
    }
  } catch (err) {
    console.error(err);
    ccSetStatus('Lỗi: ' + err.message, true);
  } finally {
    $('ccSearchBtn').disabled = false;
  }
}

$('ccLoadMoreBtn').addEventListener('click', async () => {
  $('ccLoadMoreBtn').disabled = true;
  $('ccLoadMoreBtn').textContent = '⏳ Đang tải...';
  try {
    const more = await ccLoadMoreMonths(10, 6);
    ccGames = ccGames.concat(more);
    ccRenderGamesList();
    if (!ccCursor || !more.length) hide('ccLoadMoreBtn');
  } catch (err) {
    ccSetStatus('Lỗi: ' + err.message, true);
  } finally {
    $('ccLoadMoreBtn').disabled = false;
    $('ccLoadMoreBtn').textContent = '↓ Tải thêm ván đấu cũ hơn';
  }
});

function ccRenderGamesList() {
  const list = $('ccGamesList');
  list.innerHTML = '';
  const uname = ccUsername.toLowerCase();

  ccGames.forEach((game, idx) => {
    const white = game.white || {};
    const black = game.black || {};
    const isWhite = (white.username || '').toLowerCase() === uname;
    const me = isWhite ? white : black;
    const opp = isWhite ? black : white;

    let resultClass = 'draw';
    if (me.result === 'win') resultClass = 'win';
    else if (opp.result === 'win') resultClass = 'loss';

    const timeClass = (game.time_class || '').toUpperCase();
    const endTime = game.end_time ? new Date(game.end_time * 1000) : null;
    const dateStr = endTime ? endTime.toLocaleDateString('vi-VN') : '';

    const row = document.createElement('div');
    row.className = 'cc-game-row';
    row.innerHTML = `
      <span class="cc-game-result ${resultClass}"></span>
      <img class="cc-game-side" src="chess/${isWhite ? 'wk' : 'bk'}.png" alt="">
      <div class="cc-game-main">
        <div class="cc-game-opp">vs ${escapeHtml(opp.username || 'N/A')} (${opp.rating ?? '?'})</div>
        <div class="cc-game-meta">${timeClass} · ${dateStr}</div>
      </div>
    `;
    row.addEventListener('click', () => ccSelectGame(idx, row));
    list.appendChild(row);
  });
}

async function ccSelectGame(idx, rowEl) {
  if (isAnalyzing) { showToast('Đang có ván đấu khác được phân tích, vui lòng đợi.', true); return; }
  const game = ccGames[idx];
  rowEl.classList.add('loading');
  try {
    let pgn = game.pgn;
    if (!pgn) throw new Error('Ván đấu này không có dữ liệu PGN.');
    $('pgnInput').value = pgn;
    $('tabPgn').click();
    await analyzePgn(pgn);
  } catch (err) {
    showToast('Lỗi: ' + err.message, true);
  } finally {
    rowEl.classList.remove('loading');
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

/* ────────────────────────────────────────────────────────────
   TỰ ĐỘNG PHÁT (PLAY) NƯỚC ĐI
   ──────────────────────────────────────────────────────────── */
let autoplayTimer = null;

function stopAutoplay() {
  if (autoplayTimer) { clearInterval(autoplayTimer); autoplayTimer = null; }
  $('navPlay').classList.remove('playing');
  $('navPlay').textContent = '▶';
  $('navPlay').title = 'Tự động phát';
}

function startAutoplay() {
  if (!analysisResults.length) return;
  if (currentPly >= positions.length - 1) currentPly = 0; // phát lại từ đầu nếu đang ở cuối
  $('navPlay').classList.add('playing');
  $('navPlay').textContent = '⏸';
  $('navPlay').title = 'Tạm dừng';
  autoplayTimer = setInterval(() => {
    if (currentPly >= positions.length - 1) { stopAutoplay(); return; }
    goToPly(currentPly + 1);
  }, 900);
}

$('navPlay').addEventListener('click', () => {
  if (autoplayTimer) stopAutoplay();
  else startAutoplay();
});
// Bất kỳ thao tác điều hướng thủ công nào cũng dừng autoplay
['navFirst', 'navPrev', 'navNext', 'navLast'].forEach(id => {
  $(id).addEventListener('click', stopAutoplay);
});

/* ────────────────────────────────────────────────────────────
   UTILS
   ──────────────────────────────────────────────────────────── */
function setStatus(state, label) {
  $('engineStatus').className = 'status-dot' + (state ? ' ' + state : '');
  $('engineLabel').textContent = label;
}

function showToast(msg, isError = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), 3500);
}

function getHeader(pgn, tag) {
  const m = pgn.match(new RegExp(`\\[${tag}\\s+"([^"]+)"\\]`));
  return m ? m[1] : null;
}

initEngine();