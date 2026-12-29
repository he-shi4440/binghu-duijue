"use strict";
// 冰壶对决 —— 竖屏中文版，为抖音小站准备。
// 你（红队）对战电脑队长（黄队）：共3局，每局双方各投4壶，
// 上局未得分一方后手（锤子），按真实冰壶规则计分。
const cv = document.getElementById("sheet");
const ctx = cv.getContext("2d");
const W = cv.width, H = cv.height;          // 540 x 960，9:16 竖屏
const CX = W / 2;                            // 中线
const HOUSE_Y = 200;                         // 圆心（T线）
const HACK_Y = H - 150;                      // 投掷点
const HOG_Y = 430;                           // 前掷线：停在线后（未过线）作废
const R = 19;                                // 冰壶半径
const RINGS = [104, 70, 38, 15];             // 大本营圆环，由外到圆心
const FRICTION = 92;                         // 冰面摩擦 px/s^2
const SWEEP_FRICTION = 54;                   // 擦冰后更滑
const STONES_PER_END = 4;
const ENDS = 3;
const DRAW_SPEED = Math.sqrt(2 * FRICTION * (HACK_Y - HOUSE_Y)); // 刚好停在圆心

let stones = [];
let end = 1;
let score = { red: 0, yellow: 0 };
let hammer = "red";      // 本局后手
let turn = "yellow";
let thrown = { red: 0, yellow: 0 };
let phase = "aim";       // aim | charge | run | aiwait | over
let aimX = CX;
let power = 0, powerDir = 1;
let curl = 1;            // -1 左旋，+1 右旋
let sweeping = false;
let message = "新比赛开始，黄队先投，你后手。";
let aiTimer = 0;
let particles = [];

const other = t => (t === "red" ? "yellow" : "red");
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const tee = { x: CX, y: HOUSE_Y };
const teamName = t => (t === "red" ? "你" : "黄队");

function resetMatch() {
  end = 1; score = { red: 0, yellow: 0 }; hammer = "red";
  startEnd();
  message = "新比赛开始，黄队先投，你后手。";
}
function startEnd() {
  stones = []; thrown = { red: 0, yellow: 0 };
  turn = other(hammer); phase = "aim"; power = 0; aimX = CX;
  if (turn === "yellow") { phase = "aiwait"; aiTimer = 1.0; }
}
function stonesLeft(team) { return STONES_PER_END - thrown[team]; }
function liveStone() { return stones.find(s => s.moving); }

function deliver(team, targetX, speed, spin) {
  const dx = targetX - CX, dy = HOUSE_Y - HACK_Y;
  const len = Math.hypot(dx, dy);
  stones.push({
    x: CX, y: HACK_Y, vx: dx / len * speed, vy: dy / len * speed,
    team, spin, moving: true, trail: []
  });
  thrown[team]++;
  phase = "run";
  playTone(team === "red" ? 220 : 196, 0.12, "sine");
}

// ---- 物理 ----
function stepPhysics(dt) {
  for (const s of stones) {
    if (!s.moving) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 4) { s.moving = false; s.vx = s.vy = 0; continue; }
    const swept = sweeping && s.team === "red";
    const fric = swept ? SWEEP_FRICTION : FRICTION;
    // 旋转弯曲：速度越慢弯得越明显，擦冰可减小弯曲
    const bend = s.spin * 30 * (1 - Math.min(speed, 360) / 380) * (swept ? 0.35 : 1);
    const px = -s.vy / speed, py = s.vx / speed;
    s.vx += px * bend * dt; s.vy += py * bend * dt;
    const ns = Math.max(0, speed - fric * dt);
    s.vx *= ns / speed; s.vy *= ns / speed;
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.trail.push({ x: s.x, y: s.y });
    if (s.trail.length > 90) s.trail.shift();
    if (swept && Math.random() < 0.7)
      particles.push({ x: s.x + (Math.random() - 0.5) * 44, y: s.y - 30,
                       vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 50, life: 0.5 });
    // 出界：碰边线或冲过后线
    if (s.x < R || s.x > W - R || s.y < HOUSE_Y - RINGS[0] - 52) {
      s.moving = false; s.out = true;
    }
  }
  // 等质量弹性碰撞
  for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++) {
    const a = stones[i], b = stones[j];
    if (a.out || b.out) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d === 0 || d >= 2 * R) continue;
    const nx = dx / d, ny = dy / d, overlap = 2 * R - d;
    a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
    b.x += nx * overlap / 2; b.y += ny * overlap / 2;
    const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
    const rel = rvx * nx + rvy * ny;
    if (rel < 0) {
      const imp = -rel * 0.96;
      a.vx -= imp * nx; a.vy -= imp * ny;
      b.vx += imp * nx; b.vy += imp * ny;
      a.moving = b.moving = true;
      playTone(880, 0.07, "triangle");
    }
  }
  stones = stones.filter(s => !s.out);
  if (phase === "run" && !stones.some(s => s.moving)) settle();
}

function settle() {
  // 未过前掷线就停下的壶作废移走
  stones = stones.filter(s => s.y < HOG_Y);
  if (thrown.red >= STONES_PER_END && thrown.yellow >= STONES_PER_END) return scoreEnd();
  turn = other(turn);
  if (stonesLeft(turn) === 0) turn = other(turn);
  phase = "aim"; power = 0; aimX = CX;
  if (turn === "yellow") { phase = "aiwait"; aiTimer = 0.9; message = "黄队队长正在看冰面…"; }
  else message = stonesLeft("red") === 1 && hammer === "red"
    ? "最后一壶，后手在你手里！" : "轮到你了：拖动瞄准，按住蓄力，松手投掷。";
}

function scoreEnd() {
  const inHouse = stones.filter(s => dist(s, tee) < RINGS[0] + R)
                        .sort((a, b) => dist(a, tee) - dist(b, tee));
  let text;
  if (!inHouse.length) {
    text = "本局双方都没进圈，互交白卷，后手不变。";
  } else {
    const winner = inHouse[0].team;
    const bestLoser = inHouse.find(s => s.team !== winner);
    const limit = bestLoser ? dist(bestLoser, tee) : Infinity;
    const pts = inHouse.filter(s => s.team === winner && dist(s, tee) < limit).length;
    score[winner] += pts;
    text = "第" + end + "局" + (winner === "red" ? "你" : "黄队") + "得 " + pts + " 分。";
    hammer = other(winner);
  }
  if (end >= ENDS) {
    phase = "over";
    message = text + "最终比分 你 " + score.red + " : " + score.yellow + " 黄队。" +
      (score.red > score.yellow ? "你赢了，冠军！" :
       score.red < score.yellow ? "黄队获胜，再来一局？" : "打成平手！");
  } else {
    end++; startEnd();
    message = text + "第" + end + "局：" + teamName(other(hammer)) + "先投，" +
              teamName(hammer) + "后手。";
  }
}

// ---- 电脑对手（黄队队长）----
function aiDeliver() {
  const mine = stones.filter(s => s.team === "yellow");
  const theirs = stones.filter(s => s.team === "red")
                       .sort((a, b) => dist(a, tee) - dist(b, tee));
  const myBest = mine.length ? Math.min(...mine.map(s => dist(s, tee))) : Infinity;
  let targetX = CX + (Math.random() - 0.5) * 34;
  let speed = DRAW_SPEED + (Math.random() - 0.5) * 26;   // 投向圆心
  let spin = Math.random() < 0.5 ? -1 : 1;
  if (theirs.length && dist(theirs[0], tee) < myBest && dist(theirs[0], tee) < 90) {
    targetX = theirs[0].x + (Math.random() - 0.5) * 16;  // 击打对方好壶
    speed = DRAW_SPEED * 1.38 + Math.random() * 30;
    spin = theirs[0].x < CX ? 1 : -1;
    message = "黄队要打掉你的壶！";
  } else if (mine.length && myBest < 52) {
    targetX = CX + (Math.random() < 0.5 ? -72 : 72);     // 前方保护壶
    speed = DRAW_SPEED * 0.88 + Math.random() * 14;
    message = "黄队在前面放了个保护壶。";
  } else {
    message = "黄队投向圆心。";
  }
  targetX -= spin * 38;   // 预留旋转弯曲量
  deliver("yellow", targetX, speed, spin);
}

// ---- 音效 ----
let audio = null;
function playTone(freq, dur, type) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + dur);
  } catch (e) { /* 静音冰面 */ }
}

// ---- 绘制 ----
function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

function drawSheet() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#e8f4fd"); grad.addColorStop(1, "#cfe6f7");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(90,140,190,.25)"; ctx.lineWidth = 1;
  for (let x = 20; x < W; x += 26) line(x, 0, x, H);
  const ringColors = ["#2b6cb0", "#ffffff", "#c53030", "#ffffff"];
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(CX, HOUSE_Y, r, 0, Math.PI * 2);
    ctx.fillStyle = ringColors[i]; ctx.fill();
    ctx.strokeStyle = "rgba(40,70,110,.5)"; ctx.stroke();
  });
  ctx.strokeStyle = "#b03a3a"; ctx.lineWidth = 3;
  line(CX, 0, CX, H); line(0, HOUSE_Y, W, HOUSE_Y);
  ctx.strokeStyle = "#2b6cb0"; line(0, HOG_Y, W, HOG_Y);
  ctx.strokeStyle = "#b03a3a"; line(0, HOUSE_Y - RINGS[0] - 52, W, HOUSE_Y - RINGS[0] - 52);
  ctx.fillStyle = "#33506e"; ctx.font = "15px sans-serif";
  ctx.fillText("前掷线", 10, HOG_Y - 8);
  ctx.fillText("后线", 10, HOUSE_Y - RINGS[0] - 60);
  ctx.fillStyle = "#444"; ctx.fillRect(CX - 28, HACK_Y + 16, 56, 9);
}

function drawStone(s) {
  if (s.trail.length > 2) {
    ctx.beginPath();
    s.trail.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 22; ctx.lineCap = "round"; ctx.stroke();
  }
  const g = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, R);
  g.addColorStop(0, "#f4f6f8"); g.addColorStop(0.65, "#aeb9c2"); g.addColorStop(1, "#6e7c88");
  ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "#4a5864"; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, 10.5, 0, Math.PI * 2);
  ctx.fillStyle = s.team === "red" ? "#c53030" : "#e9b949"; ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.stroke();
  ctx.strokeStyle = "#2d3748"; ctx.lineWidth = 4; ctx.lineCap = "round";
  const a = s.spin * 0.7;
  line(s.x - Math.cos(a) * 8, s.y - Math.sin(a) * 8, s.x + Math.cos(a) * 8, s.y + Math.sin(a) * 8);
}

function drawAim() {
  if (turn !== "red" || (phase !== "aim" && phase !== "charge")) return;
  ctx.setLineDash([7, 9]); ctx.strokeStyle = "rgba(197,48,48,.65)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(CX, HACK_Y);
  ctx.quadraticCurveTo((CX + aimX) / 2 + curl * 34, (HACK_Y + HOUSE_Y) / 2, aimX, HOUSE_Y);
  ctx.stroke(); ctx.setLineDash([]);
  drawStone({ x: CX, y: HACK_Y, team: "red", spin: curl, trail: [] });
  // 瞄准点
  ctx.beginPath(); ctx.arc(aimX, HOUSE_Y, 10, 0, Math.PI * 2);
  ctx.strokeStyle = "#c53030"; ctx.lineWidth = 3; ctx.stroke();
  if (phase === "charge") {
    const bw = 260, bx = CX - bw / 2, by = H - 64;
    ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.fillRect(bx, by, bw, 20);
    ctx.fillStyle = power < 0.5 ? "#38a169" : power < 0.78 ? "#e9b949" : "#c53030";
    ctx.fillRect(bx, by, bw * power, 20);
    // 圆心力度参考线
    const drawPower = (DRAW_SPEED - 235) / 300;
    ctx.fillStyle = "#fff"; ctx.fillRect(bx + bw * drawPower - 2, by - 5, 4, 30);
    ctx.fillStyle = "#33506e"; ctx.font = "16px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("力度（白线=刚好到圆心）", CX, by - 12);
    ctx.textAlign = "left";
  }
}

function drawParticles(dt) {
  particles = particles.filter(p => (p.life -= dt) > 0);
  ctx.fillStyle = "rgba(255,255,255,.9)";
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill();
  }
}

const hudEl = document.getElementById("hud");
const msgEl = document.getElementById("msg");
const actionBtn = document.getElementById("action");
const curlL = document.getElementById("curlL");
const curlR = document.getElementById("curlR");

function hud() {
  hudEl.textContent =
    "第 " + Math.min(end, ENDS) + " / " + ENDS + " 局 · 你 " + score.red +
    " : " + score.yellow + " 黄队 · 后手：" + teamName(hammer) +
    " · 剩余壶 你 " + stonesLeft("red") + " / 黄 " + stonesLeft("yellow");
  msgEl.textContent = message;
  curlL.classList.toggle("on", curl < 0);
  curlR.classList.toggle("on", curl > 0);
  if (phase === "over") { actionBtn.textContent = "再来一局"; actionBtn.disabled = false; actionBtn.classList.remove("sweep"); }
  else if (turn === "red" && (phase === "aim" || phase === "charge")) {
    actionBtn.textContent = phase === "charge" ? "松手投掷！" : "按住蓄力";
    actionBtn.disabled = false; actionBtn.classList.remove("sweep");
  } else if (phase === "run" && liveStone() && liveStone().team === "red") {
    actionBtn.textContent = "按住擦冰！"; actionBtn.disabled = false; actionBtn.classList.add("sweep");
  } else {
    actionBtn.textContent = "等待黄队…"; actionBtn.disabled = true; actionBtn.classList.remove("sweep");
  }
}

// ---- 操作（触摸 + 鼠标统一用 Pointer 事件）----
function canvasX(e) {
  const r = cv.getBoundingClientRect();
  return Math.max(34, Math.min(W - 34, (e.clientX - r.left) * W / r.width));
}
cv.addEventListener("pointermove", e => {
  if (turn === "red" && (phase === "aim" || phase === "charge")) aimX = canvasX(e);
  if (phase === "run") sweeping = true;   // 滑行时在冰面滑动 = 擦冰
});
cv.addEventListener("pointerdown", e => {
  if (turn === "red" && phase === "aim") aimX = canvasX(e);
  if (phase === "run") sweeping = true;
});
window.addEventListener("pointerup", () => { sweeping = false; });
window.addEventListener("pointercancel", () => { sweeping = false; });

actionBtn.addEventListener("pointerdown", e => {
  e.preventDefault();
  if (phase === "over") { resetMatch(); return; }
  if (turn === "red" && phase === "aim") { phase = "charge"; power = 0; powerDir = 1; }
  else if (phase === "run") sweeping = true;
});
actionBtn.addEventListener("pointerup", () => {
  sweeping = false;
  if (phase !== "charge") return;
  const speed = 235 + power * 300;
  deliver("red", aimX - curl * 38, speed, curl);
  message = power > 0.8 ? "大力击打！" : "投出去了——按住按钮擦冰！";
});
actionBtn.addEventListener("pointercancel", () => { sweeping = false; });
curlL.addEventListener("click", () => { curl = -1; });
curlR.addEventListener("click", () => { curl = 1; });
document.getElementById("restart").addEventListener("click", resetMatch);

window.addEventListener("keydown", e => {
  if (e.code === "Space") {
    e.preventDefault();
    if (phase === "run") sweeping = true;
    else if (turn === "red" && phase === "aim") { phase = "charge"; power = 0; powerDir = 1; }
  }
  if (e.key === "q" || e.key === "Q" || e.key === "ArrowLeft") curl = -1;
  if (e.key === "e" || e.key === "E" || e.key === "ArrowRight") curl = 1;
});
window.addEventListener("keyup", e => {
  if (e.code !== "Space") return;
  sweeping = false;
  if (phase === "charge") actionBtn.dispatchEvent(new Event("pointerup"));
});

// ---- 主循环 ----
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (phase === "charge") {
    power += powerDir * dt * 0.8;
    if (power > 1) { power = 1; powerDir = -1; }
    if (power < 0) { power = 0; powerDir = 1; }
  }
  if (phase === "aiwait" && (aiTimer -= dt) <= 0) aiDeliver();
  stepPhysics(dt);
  drawSheet();
  stones.forEach(drawStone);
  drawAim();
  drawParticles(dt);
  if (sweeping && liveStone() && liveStone().team === "red") {
    ctx.fillStyle = "#2b6cb0"; ctx.font = "bold 30px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("擦冰！擦冰！", CX, 52);
    ctx.textAlign = "left";
  }
  hud();
  requestAnimationFrame(frame);
}
resetMatch();
requestAnimationFrame(frame);
