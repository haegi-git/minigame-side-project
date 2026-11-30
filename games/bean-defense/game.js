/* 콩밭 디펜스 — rendering, input, and screens. Rules live in sim.js. */
(function () {
  "use strict";

  var Sim = window.BeanDefenseSim;
  var W = Sim.WORLD_W;
  var H = Sim.WORLD_H;
  var KEY = "simsim-bean-defense";

  var app = document.getElementById("app");
  var canvas = document.getElementById("view");
  var ctx = canvas.getContext("2d");
  var hud = document.getElementById("hud");
  var sheet = document.getElementById("sheet");
  var bannerEl = document.getElementById("banner");
  var callBtn = document.getElementById("call");
  var speedBtn = document.getElementById("speed");
  var pauseBtn = document.getElementById("pause");
  var muteBtn = document.getElementById("mute");

  var state = null;
  var mode = "title";
  var selected = null;
  var sheetSig = "";
  var lastAct = 0;
  var muted = false;
  var audioCtx = null;
  var view = { scale: 1, offX: 0, offY: 0, dpr: 1 };
  var bgCache = {};
  var particles = [];
  var floats = [];
  var pops = {};
  var trails = {};
  var slimes = {};
  var weather = [];
  var bannerShown = "";
  var liveBot = null;
  var raf = 0;
  var lastTs = 0;
  var external = false;
  var decorT = 0;

  var LOOK = {
    aphid: "진딧물",
    snail: "달팽이",
    crow: "까마귀",
    mole: "두더지",
    beetle: "딱정벌레",
  };

  function loadProgress() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "{}");
      return {
        unlocked: Math.max(1, Math.min(3, raw.unlocked || 1)),
        stars: raw.stars || {},
        bestLives: raw.bestLives || {},
      };
    } catch (err) {
      return { unlocked: 1, stars: {}, bestLives: {} };
    }
  }

  function saveProgress(prog) {
    localStorage.setItem(KEY, JSON.stringify(prog));
  }

  function stageMeta(id) {
    var i;
    for (i = 0; i < Sim.STAGES.length; i++) if (Sim.STAGES[i].id === id) return Sim.STAGES[i];
    return Sim.STAGES[0];
  }

  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function tone(freq, dur, type, gain, slide) {
    if (muted || !audioCtx) return;
    var t0 = audioCtx.currentTime;
    var o = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(gain || 0.035, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  function playFx(kind, extra) {
    if (kind === "shot") tone(extra === "cannon" ? 180 : extra === "ice" ? 720 : extra === "sun" ? 640 : 520, 0.06, "triangle", 0.03);
    else if (kind === "hit") tone(extra === "cannon" ? 140 : 300, 0.05, "square", 0.02);
    else if (kind === "gold") tone(880, 0.08, "sine", 0.03, 220);
    else if (kind === "place") tone(420, 0.09, "triangle", 0.04, 180);
    else if (kind === "upgrade") { tone(520, 0.1, "triangle", 0.04, 200); tone(780, 0.14, "sine", 0.03, 80); }
    else if (kind === "wave") tone(360, 0.18, "sawtooth", 0.03, -80);
    else if (kind === "boss") { tone(110, 0.4, "sawtooth", 0.05, -40); tone(80, 0.5, "square", 0.03); }
    else if (kind === "win") { tone(523, 0.12, "triangle", 0.04); tone(659, 0.14, "triangle", 0.04); tone(784, 0.2, "triangle", 0.04); }
    else if (kind === "lose") tone(200, 0.35, "sawtooth", 0.04, -120);
    else if (kind === "leak") tone(160, 0.12, "square", 0.04, -60);
  }

  function burst(x, y, color, n, speed) {
    var i;
    for (i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var s = (0.4 + Math.random()) * (speed || 80);
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 20,
        life: 0.45 + Math.random() * 0.35,
        max: 0.8,
        color: color,
        size: 2 + Math.random() * 3.5,
        g: 220,
      });
    }
  }

  function floatText(x, y, text, color) {
    floats.push({ x: x, y: y, text: text, color: color || "#fff", life: 0.8 });
  }

  function consumeFx() {
    if (!state || !state.fx) return;
    var i;
    var sounds = 0;
    for (i = 0; i < state.fx.length; i++) {
      var fx = state.fx[i];
      if (fx.kind === "dmg") floatText(fx.x, fx.y, String(fx.n), fx.boss ? "#ffd0a8" : "#fffaf0");
      else if (fx.kind === "gold") {
        floatText(fx.x, fx.y - 8, "+" + fx.n, "#ffe08a");
        burst(fx.x, fx.y, "#ffd56a", 6, 70);
        if (sounds < 2) playFx("gold");
        sounds++;
      } else if (fx.kind === "hit") {
        var col = fx.type === "chili" ? "#ff6a3a" : fx.type === "ice" ? "#b7e6ff" : fx.type === "sun" ? "#ffe08a" : fx.type === "cannon" ? "#e8a060" : "#b6e88a";
        burst(fx.x, fx.y, col, fx.big ? 14 : 7, fx.big ? 120 : 80);
        if (sounds < 3) playFx("hit", fx.type);
        sounds++;
      } else if (fx.kind === "place" || fx.kind === "upgrade") {
        pops[fx.id] = 1;
        burst(fx.x, fx.y - 10, fx.kind === "upgrade" ? "#ffe08a" : "#fff", fx.kind === "upgrade" ? 18 : 10, 110);
        playFx(fx.kind);
      } else if (fx.kind === "kill") burst(fx.x, fx.y, fx.boss ? "#ffb15a" : "#fff", fx.boss ? 26 : 8, 140);
      else if (fx.kind === "boss") playFx("boss");
      else if (fx.kind === "wave") playFx("wave");
      else if (fx.kind === "win") playFx("win");
      else if (fx.kind === "lose") playFx("lose");
      else if (fx.kind === "leak") playFx("leak");
      else if (fx.kind === "shot" && sounds < 2) { playFx("shot", fx.type); sounds++; }
    }
    state.fx.length = 0;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, r);
    else c.rect(x, y, w, h);
  }

  function tracePoly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    var i;
    for (i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  }

  function buildBackground(stage) {
    var cnv = document.createElement("canvas");
    cnv.width = W * 2;
    cnv.height = H * 2;
    var c = cnv.getContext("2d");
    c.scale(2, 2);
    var theme = stage.theme;
    paintSky(c, theme);
    paintHills(c, theme, stage.id);
    paintGround(c, theme, stage.id);
    paintCrops(c, theme, stage.id);
    paintFence(c, theme);
    paintTrees(c, theme, stage.id);
    paintPath(c, stage);
    paintWarehouse(c, stage);
    paintProps(c, theme, stage.id);
    return cnv;
  }

  function paintSky(c, theme) {
    var g = c.createLinearGradient(0, 0, 0, 120);
    if (theme === "winter") {
      g.addColorStop(0, "#101636");
      g.addColorStop(1, "#2a4478");
    } else if (theme === "autumn") {
      g.addColorStop(0, "#ffb15e");
      g.addColorStop(1, "#ff8a55");
    } else {
      g.addColorStop(0, "#7ec8ff");
      g.addColorStop(1, "#fff0c4");
    }
    c.fillStyle = g;
    c.fillRect(0, 0, W, 130);
    if (theme === "winter") {
      var i;
      for (i = 0; i < 70; i++) {
        c.fillStyle = "rgba(255,255,255," + (0.35 + hash(i) * 0.6) + ")";
        c.beginPath();
        c.arc(hash(i + 3) * W, hash(i + 9) * 180, hash(i + 4) * 1.4 + 0.4, 0, 7);
        c.fill();
      }
      var moon = c.createRadialGradient(740, 78, 8, 740, 78, 70);
      moon.addColorStop(0, "#fff8d8");
      moon.addColorStop(0.4, "#ffe7a4");
      moon.addColorStop(1, "rgba(255,231,164,0)");
      c.fillStyle = moon;
      c.beginPath();
      c.arc(740, 78, 70, 0, 7);
      c.fill();
      c.fillStyle = "#fff4c8";
      c.beginPath();
      c.arc(740, 78, 22, 0, 7);
      c.fill();
    } else if (theme === "autumn") {
      var sun = c.createRadialGradient(120, 90, 10, 120, 90, 90);
      sun.addColorStop(0, "#fff1c2");
      sun.addColorStop(0.45, "#ffb15a");
      sun.addColorStop(1, "rgba(255,120,60,0)");
      c.fillStyle = sun;
      c.beginPath();
      c.arc(120, 90, 90, 0, 7);
      c.fill();
    } else {
      var day = c.createRadialGradient(160, 70, 8, 160, 70, 78);
      day.addColorStop(0, "#fffceb");
      day.addColorStop(0.5, "#ffe08a");
      day.addColorStop(1, "rgba(255,224,138,0)");
      c.fillStyle = day;
      c.beginPath();
      c.arc(160, 70, 78, 0, 7);
      c.fill();
    }
  }

  function paintHills(c, theme, id) {
    c.beginPath();
    c.moveTo(0, 108);
    var x;
    for (x = 0; x <= W; x += 40) {
      c.lineTo(x, 92 + Math.sin(x * 0.01 + id) * 12 + hash(x + id) * 8);
    }
    c.lineTo(W, 150);
    c.lineTo(0, 150);
    c.closePath();
    c.fillStyle = theme === "winter" ? "#24365f" : theme === "autumn" ? "#d47840" : "#7ec86a";
    c.fill();
    c.beginPath();
    c.moveTo(0, 128);
    for (x = 0; x <= W; x += 36) c.lineTo(x, 120 + Math.sin(x * 0.02 + 2) * 8);
    c.lineTo(W, 168);
    c.lineTo(0, 168);
    c.closePath();
    c.fillStyle = theme === "winter" ? "#1a2a4c" : theme === "autumn" ? "#b85a30" : "#5aaa52";
    c.fill();
  }

  function paintGround(c, theme, id) {
    var g = c.createLinearGradient(0, 150, 0, H);
    if (theme === "winter") {
      g.addColorStop(0, "#e7f1fb");
      g.addColorStop(1, "#c5d7ea");
    } else if (theme === "autumn") {
      g.addColorStop(0, "#e2b15a");
      g.addColorStop(1, "#b5843a");
    } else {
      g.addColorStop(0, "#8ed56a");
      g.addColorStop(1, "#4ea248");
    }
    c.fillStyle = g;
    c.fillRect(0, 108, W, H);
    var i;
    for (i = 0; i < 420; i++) {
      var x = hash(i * 3 + id) * W;
      var y = 130 + hash(i * 5 + id) * (H - 150);
      var h = 7 + hash(i + 11) * 10;
      c.strokeStyle = theme === "winter"
        ? "rgba(255,255,255,0.45)"
        : theme === "autumn"
          ? "rgba(120,70,20," + (0.15 + hash(i) * 0.25) + ")"
          : "rgba(30,90,30," + (0.18 + hash(i) * 0.35) + ")";
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 3, y - h * 0.6, x + (hash(i + 2) - 0.5) * 6, y - h);
      c.stroke();
    }
    if (theme === "spring") {
      for (i = 0; i < 46; i++) {
        var fx = hash(i + 40) * W;
        var fy = 210 + hash(i + 80) * 280;
        flower(c, fx, fy, ["#ff8fb8", "#ffe08a", "#fff", "#c9a6ff"][i % 4]);
      }
    }
  }

  function flower(c, x, y, color) {
    var k;
    c.fillStyle = color;
    for (k = 0; k < 5; k++) {
      var a = (k / 5) * Math.PI * 2;
      c.beginPath();
      c.ellipse(x + Math.cos(a) * 4, y + Math.sin(a) * 4, 3.2, 2.2, a, 0, 7);
      c.fill();
    }
    c.fillStyle = "#ffe08a";
    c.beginPath();
    c.arc(x, y, 2.2, 0, 7);
    c.fill();
  }

  function paintCrops(c, theme, id) {
    if (theme === "winter") return;
    var rows = theme === "autumn" ? 3 : 4;
    var r;
    var i;
    for (r = 0; r < rows; r++) {
      var y = 230 + r * 70 + (id % 3) * 6;
      for (i = 0; i < 8; i++) {
        var x = 40 + i * 48 + (r % 2) * 16;
        if (distPointPath(stageSafe(id), x, y) < 78) continue;
        stem(c, x, y, theme);
      }
    }
  }

  function stageSafe(id) {
    return stageMeta(id);
  }

  function distPointPath(stage, x, y) {
    return Sim.distToPath(stage.id, x, y);
  }

  function stem(c, x, y, theme) {
    c.strokeStyle = theme === "autumn" ? "#6a8a32" : "#2f7a32";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + 4, y - 10, x + 1, y - 18);
    c.stroke();
    c.fillStyle = theme === "autumn" ? "#d2e07a" : "#8ee07a";
    c.beginPath();
    c.ellipse(x - 5, y - 12, 7, 3.5, -0.6, 0, 7);
    c.ellipse(x + 6, y - 14, 7, 3.5, 0.5, 0, 7);
    c.fill();
    c.fillStyle = theme === "autumn" ? "#e07a32" : "#c6ef72";
    c.beginPath();
    c.ellipse(x + 1, y - 20, 4, 6, 0.2, 0, 7);
    c.fill();
    c.strokeStyle = "#2b2118";
    c.lineWidth = 1;
    c.stroke();
  }

  function paintFence(c, theme) {
    var x;
    c.strokeStyle = theme === "winter" ? "#8aa0b8" : "#8a5a32";
    c.fillStyle = theme === "winter" ? "#d5e2ee" : "#c4844a";
    c.lineWidth = 3;
    c.lineCap = "round";
    for (x = 16; x < W; x += 28) {
      if (hash(x) > 0.55) continue;
      c.fillRect(x, 112, 6, 22);
      c.strokeRect(x, 112, 6, 22);
    }
    c.beginPath();
    c.moveTo(10, 120);
    c.lineTo(W - 10, 120);
    c.moveTo(10, 128);
    c.lineTo(W - 10, 128);
    c.stroke();
  }

  function paintTrees(c, theme, id) {
    var spots = [[70, 210], [230, 196], [520, 188], [690, 206], [840, 198]];
    var i;
    for (i = 0; i < spots.length; i++) {
      var s = spots[i];
      if (distPointPath(stageMeta(id), s[0], s[1] + 20) < 90) continue;
      tree(c, s[0], s[1], 0.8 + hash(i + id) * 0.5, theme);
    }
  }

  function tree(c, x, y, sc, theme) {
    c.save();
    c.translate(x, y);
    c.scale(sc, sc);
    c.fillStyle = "rgba(20,20,30,0.18)";
    c.beginPath();
    c.ellipse(8, 36, 22, 8, 0, 0, 7);
    c.fill();
    c.fillStyle = theme === "winter" ? "#6d5344" : "#6b4228";
    c.fillRect(-4, 8, 10, 28);
    var leaf = theme === "winter" ? "#2f6a4a" : theme === "autumn" ? "#e07a28" : "#3e9a40";
    var leaf2 = theme === "winter" ? "#3d8a62" : theme === "autumn" ? "#f0a040" : "#7dce55";
    blob(c, 0, 0, 22, leaf);
    blob(c, -14, 6, 14, leaf2);
    blob(c, 14, 4, 15, leaf2);
    c.fillStyle = "rgba(255,255,255,0.22)";
    c.beginPath();
    c.ellipse(-6, -6, 7, 4, -0.6, 0, 7);
    c.fill();
    c.restore();
  }

  function blob(c, x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
    c.strokeStyle = "rgba(20,40,20,0.35)";
    c.lineWidth = 2;
    c.stroke();
  }

  function paintPath(c, stage) {
    var pts = stage.path;
    var outer = stage.theme === "winter" ? "#7f96b0" : "#a67c4a";
    var inner = stage.theme === "winter" ? "#d5e2ef" : "#e6c48a";
    var edge = stage.theme === "winter" ? "#5c7390" : "#7a5430";
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = edge;
    c.lineWidth = 40;
    tracePoly(c, pts);
    c.stroke();
    c.strokeStyle = outer;
    c.lineWidth = 32;
    tracePoly(c, pts);
    c.stroke();
    c.strokeStyle = inner;
    c.lineWidth = 22;
    tracePoly(c, pts);
    c.stroke();
    c.strokeStyle = "rgba(255,255,255,0.28)";
    c.lineWidth = 8;
    tracePoly(c, pts);
    c.stroke();
    c.setLineDash([2, 14]);
    c.strokeStyle = "rgba(90,60,30,0.25)";
    c.lineWidth = 3;
    tracePoly(c, pts);
    c.stroke();
    c.setLineDash([]);
  }

  function paintWarehouse(c, stage) {
    var end = stage.path[stage.path.length - 2];
    var x = Math.min(820, end[0] - 10);
    var y = end[1];
    c.save();
    c.translate(x, y);
    c.fillStyle = "rgba(0,0,0,0.2)";
    c.beginPath();
    c.ellipse(30, 36, 48, 12, 0, 0, 7);
    c.fill();
    var wall = c.createLinearGradient(0, -40, 0, 40);
    wall.addColorStop(0, stage.theme === "winter" ? "#f4e2c8" : "#f6d7a8");
    wall.addColorStop(1, stage.theme === "winter" ? "#c9a27a" : "#e0b07a");
    c.fillStyle = wall;
    roundRect(c, -8, -28, 78, 62, 6);
    c.fill();
    c.strokeStyle = "#3a2418";
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = stage.theme === "winter" ? "#8a3a32" : "#c4493a";
    c.beginPath();
    c.moveTo(-16, -24);
    c.lineTo(36, -58);
    c.lineTo(88, -24);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "#6b3a22";
    roundRect(c, 22, -2, 22, 34, 3);
    c.fill();
    c.stroke();
    if (stage.theme === "winter") {
      c.fillStyle = "#ffe7a0";
      roundRect(c, 4, -16, 14, 12, 2);
      c.fill();
      c.fillStyle = "rgba(255,220,140,0.35)";
      c.beginPath();
      c.arc(11, -8, 18, 0, 7);
      c.fill();
    } else {
      c.fillStyle = "#9fd6ff";
      roundRect(c, 4, -16, 14, 12, 2);
      c.fill();
      c.strokeStyle = "#3a2418";
      c.stroke();
    }
    c.fillStyle = "#fff8ea";
    roundRect(c, 18, -46, 46, 16, 4);
    c.fill();
    c.strokeStyle = "#3a2418";
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = "#3a2418";
    c.font = "700 12px Jua, sans-serif";
    c.textAlign = "center";
    c.fillText("콩 창고", 41, -34);
    c.fillStyle = "#d8a05a";
    c.beginPath();
    c.ellipse(-2, 24, 12, 8, 0, 0, 7);
    c.fill();
    c.stroke();
    c.restore();
  }

  function paintProps(c, theme, id) {
    scarecrow(c, theme === "winter" ? 500 : 300, theme === "autumn" ? 300 : 360);
    if (theme === "autumn") {
      pumpkin(c, 90, 430);
      pumpkin(c, 140, 450);
      hay(c, 760, 450);
    }
    if (theme === "spring") {
      c.fillStyle = "#f7d2e4";
      var i;
      for (i = 0; i < 18; i++) {
        c.globalAlpha = 0.8;
        c.beginPath();
        c.ellipse(hash(i + 20) * W, 40 + hash(i) * 120, 5, 3, hash(i) * 3, 0, 7);
        c.fill();
      }
      c.globalAlpha = 1;
    }
  }

  function scarecrow(c, x, y) {
    c.save();
    c.translate(x, y);
    c.strokeStyle = "#6b4228";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, 20);
    c.lineTo(0, -28);
    c.moveTo(-16, -12);
    c.lineTo(16, -12);
    c.stroke();
    c.fillStyle = "#ff8fb8";
    c.beginPath();
    c.ellipse(0, -34, 10, 12, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#3a2418";
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = "#ffe08a";
    c.beginPath();
    c.ellipse(0, -48, 14, 5, 0, 0, 7);
    c.fill();
    c.stroke();
    c.fillStyle = "#3a2418";
    c.beginPath();
    c.arc(-3, -36, 1.4, 0, 7);
    c.arc(3, -36, 1.4, 0, 7);
    c.fill();
    c.restore();
  }

  function pumpkin(c, x, y) {
    c.fillStyle = "#e07a20";
    c.beginPath();
    c.ellipse(x, y, 14, 10, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#7a3a10";
    c.lineWidth = 2;
    c.stroke();
    c.strokeStyle = "#2f6a32";
    c.beginPath();
    c.moveTo(x, y - 8);
    c.quadraticCurveTo(x + 4, y - 16, x + 2, y - 18);
    c.stroke();
  }

  function hay(c, x, y) {
    c.fillStyle = "#e6c36a";
    roundRect(c, x, y - 18, 36, 22, 4);
    c.fill();
    c.strokeStyle = "#8a5a20";
    c.lineWidth = 2;
    c.stroke();
    c.beginPath();
    c.moveTo(x + 4, y - 8);
    c.lineTo(x + 32, y - 8);
    c.moveTo(x + 18, y - 16);
    c.lineTo(x + 18, y);
    c.stroke();
  }

  function ensureBg(stage) {
    if (bgCache[stage.id]) return bgCache[stage.id];
    bgCache[stage.id] = buildBackground(stage);
    return bgCache[stage.id];
  }

  function drawBeanBody(c, colors, level) {
    var g = c.createLinearGradient(-18, -28, 16, 26);
    g.addColorStop(0, colors[0]);
    g.addColorStop(1, colors[1]);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, 18 + level, 24 + level, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#2b2118";
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = "rgba(255,255,255,0.35)";
    c.beginPath();
    c.ellipse(-6, -8, 6, 9, -0.5, 0, 7);
    c.fill();
  }

  function drawFace(c, blink, mood) {
    c.fillStyle = "#2b2118";
    if (blink > 0.92) {
      c.fillRect(-9, -4, 7, 2);
      c.fillRect(3, -4, 7, 2);
    } else {
      c.beginPath();
      c.arc(-6, -3, 2.3, 0, 7);
      c.arc(6, -3, 2.3, 0, 7);
      c.fill();
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(-5.2, -4, 0.8, 0, 7);
      c.arc(6.8, -4, 0.8, 0, 7);
      c.fill();
    }
    c.fillStyle = "rgba(255,120,140,0.55)";
    c.beginPath();
    c.ellipse(-12, 4, 3.5, 2.2, 0, 0, 7);
    c.ellipse(12, 4, 3.5, 2.2, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#2b2118";
    c.lineWidth = 1.5;
    c.beginPath();
    if (mood === "angry") {
      c.moveTo(-2, 8);
      c.quadraticCurveTo(0, 5, 3, 8);
    } else {
      c.moveTo(-3, 7);
      c.quadraticCurveTo(0, 11, 4, 7);
    }
    c.stroke();
  }

  function drawTower(c, t, time) {
    var bob = Math.sin(time * 2.3 + t.id * 1.7) * 2.4;
    var pop = pops[t.id] || 0;
    var sc = 1.15 + (t.level - 1) * 0.08 + pop * 0.16;
    var kick = (t.recoil || 0) * 12;
    c.save();
    c.translate(t.x, t.y - 16 + bob);
    c.scale(sc, sc);
    c.fillStyle = "rgba(30,20,10,0.28)";
    c.beginPath();
    c.ellipse(2, 20, 22, 8, 0, 0, 7);
    c.fill();
    var ang = t.angle || 0;
    c.translate(-Math.cos(ang) * kick * 0.35, -Math.sin(ang) * kick * 0.35);
    if (t.type === "cannon") drawCannon(c, t, time, ang);
    else if (t.type === "sun") drawSun(c, t, time);
    else if (t.type === "chili") drawChili(c, t, time);
    else if (t.type === "ice") drawIce(c, t, time);
    else drawPea(c, t, time, ang);
    if (t.level >= 2) {
      c.strokeStyle = t.level === 3 ? "#ffe08a" : "#fff";
      c.globalAlpha = 0.85;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 2, 30 + t.level * 2, 0, 7);
      c.stroke();
      c.globalAlpha = 1;
    }
    c.restore();
  }

  function drawPea(c, t, time, ang) {
    drawBeanBody(c, ["#d9ffb0", "#5aaa3e"], t.level);
    c.fillStyle = "#2f7a32";
    c.beginPath();
    c.ellipse(-2, -26, 10, 6, -0.4, 0, 7);
    c.fill();
    c.strokeStyle = "#214818";
    c.stroke();
    drawFace(c, hash(Math.floor(time * 2 + t.id)) , "happy");
    c.save();
    c.translate(8, 2);
    c.rotate(ang);
    c.fillStyle = t.level >= 3 ? "#2f6a28" : "#3e8a32";
    roundRect(c, 0, -5, 22 + t.level * 3, 10, 4);
    c.fill();
    c.strokeStyle = "#214818";
    c.lineWidth = 2;
    c.stroke();
    if (t.level >= 3) {
      roundRect(c, 4, -12, 16, 7, 3);
      c.fill();
      c.stroke();
    }
    c.fillStyle = "#b6e86a";
    c.beginPath();
    c.arc(24 + t.level * 3, 0, 4, 0, 7);
    c.fill();
    c.restore();
  }

  function drawChili(c, t, time) {
    drawBeanBody(c, ["#ffd0a8", "#ff5a3a"], t.level);
    c.save();
    c.translate(0, -28);
    c.rotate(-0.4);
    c.fillStyle = "#d63a22";
    c.beginPath();
    c.ellipse(0, 0, 6, 14, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#6a140c";
    c.lineWidth = 2;
    c.stroke();
    c.strokeStyle = "#3a8a32";
    c.beginPath();
    c.moveTo(0, -12);
    c.quadraticCurveTo(6, -18, 4, -20);
    c.stroke();
    c.restore();
    drawFace(c, hash(Math.floor(time + t.id)), "angry");
    var flick = 0.7 + Math.sin(time * 14 + t.id) * 0.3;
    flame(c, 16, -6, 8 + t.level * 3, flick);
    if (t.level >= 3) {
      c.strokeStyle = "rgba(255,120,40,0.7)";
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 32, time, time + 2.2);
      c.stroke();
    }
  }

  function flame(c, x, y, h, flick) {
    var g = c.createLinearGradient(x, y - h, x, y + 4);
    g.addColorStop(0, "#fff6c8");
    g.addColorStop(0.45, "#ffb03a");
    g.addColorStop(1, "#ff4a20");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x, y + 4);
    c.quadraticCurveTo(x - 8 * flick, y - h * 0.3, x, y - h * flick);
    c.quadraticCurveTo(x + 7, y - h * 0.4, x, y + 4);
    c.fill();
  }

  function drawIce(c, t, time) {
    drawBeanBody(c, ["#f4fbff", "#7ec8f0"], t.level);
    c.fillStyle = "#dff4ff";
    c.beginPath();
    c.moveTo(0, -40 - t.level * 2);
    c.lineTo(8, -24);
    c.lineTo(-8, -24);
    c.closePath();
    c.fill();
    c.strokeStyle = "#2a6498";
    c.lineWidth = 2;
    c.stroke();
    if (t.level >= 2) {
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(-10, -22, 4, 0, 7);
      c.arc(9, -20, 3, 0, 7);
      c.fill();
    }
    drawFace(c, hash(Math.floor(time * 1.4 + t.id)), "happy");
    if (t.level >= 2) {
      var k;
      for (k = 0; k < 3 + t.level; k++) {
        var a = time * 1.4 + k * 1.4;
        var rad = 30 + t.level * 3;
        crystal(c, Math.cos(a) * rad, Math.sin(a) * rad * 0.72, 5);
      }
    }
  }

  function crystal(c, x, y, s) {
    c.fillStyle = "rgba(190,230,255,0.9)";
    c.beginPath();
    c.moveTo(x, y - s);
    c.lineTo(x + s * 0.6, y);
    c.lineTo(x, y + s);
    c.lineTo(x - s * 0.6, y);
    c.closePath();
    c.fill();
    c.strokeStyle = "#2a6498";
    c.lineWidth = 1.2;
    c.stroke();
  }

  function drawSun(c, t, time) {
    var petals = 8 + t.level * 2;
    var i;
    c.save();
    c.rotate(Math.sin(time * 0.8 + t.id) * 0.08);
    for (i = 0; i < petals; i++) {
      c.save();
      c.rotate((i / petals) * Math.PI * 2 + time * 0.15);
      var g = c.createLinearGradient(0, -18, 0, -38);
      g.addColorStop(0, "#ffb703");
      g.addColorStop(1, "#ffe08a");
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(0, -30 - t.level, 7, 16, 0, 0, 7);
      c.fill();
      c.strokeStyle = "#a85a10";
      c.lineWidth = 1.6;
      c.stroke();
      c.restore();
    }
    c.restore();
    var face = c.createRadialGradient(-4, -6, 4, 0, 0, 20);
    face.addColorStop(0, "#fff1b0");
    face.addColorStop(1, "#f0a020");
    c.fillStyle = face;
    c.beginPath();
    c.arc(0, 0, 18 + t.level, 0, 7);
    c.fill();
    c.strokeStyle = "#8a4a10";
    c.lineWidth = 3;
    c.stroke();
    drawFace(c, hash(Math.floor(time * 1.6 + t.id)), "happy");
    if (t.level >= 3) {
      c.strokeStyle = "rgba(255,220,120,0.8)";
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 40, 0, 7);
      c.stroke();
    }
  }

  function drawCannon(c, t, time, ang) {
    c.fillStyle = "#8a5a32";
    roundRect(c, -20, 6, 40, 16, 5);
    c.fill();
    c.strokeStyle = "#3a2418";
    c.lineWidth = 2;
    c.stroke();
    c.save();
    c.translate(0, 2);
    c.rotate(ang);
    var barrel = c.createLinearGradient(0, -10, 0, 10);
    barrel.addColorStop(0, t.level >= 3 ? "#d8dee8" : "#c4956a");
    barrel.addColorStop(1, t.level >= 3 ? "#6a7384" : "#7a4e2c");
    c.fillStyle = barrel;
    roundRect(c, -6, -9, 36 + t.level * 4, 18, 6);
    c.fill();
    c.strokeStyle = "#3a2418";
    c.stroke();
    if (t.level >= 2) {
      c.strokeStyle = t.level === 3 ? "#ffe08a" : "#5c4030";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(8, -9);
      c.lineTo(8, 9);
      c.moveTo(20, -9);
      c.lineTo(20, 9);
      c.stroke();
    }
    c.restore();
    c.save();
    c.translate(-8, -8);
    c.scale(0.72, 0.72);
    drawBeanBody(c, ["#ffe0b8", "#e09a62"], 0);
    c.fillStyle = "#6b4228";
    roundRect(c, -16, -22, 32, 12, 4);
    c.fill();
    drawFace(c, hash(Math.floor(time * 2 + t.id)), "happy");
    c.restore();
  }

  function drawEnemy(c, e, time) {
    if (e.burrowed) {
      drawMound(c, e, time);
      return;
    }
    var bob = Math.sin(time * 6 + e.id) * 1.6;
    c.save();
    c.translate(e.x, e.y - 10 + bob);
    if (e.flash > 0) c.globalAlpha = 0.75;
    if (e.kind === "aphid") drawAphid(c, e, time);
    else if (e.kind === "snail") drawSnail(c, e, time);
    else if (e.kind === "crow") drawCrow(c, e, time);
    else if (e.kind === "mole") drawMole(c, e, time);
    else drawBeetle(c, e, time);
    c.restore();
    if (!e.burrowed) hpBar(c, e.x, e.y - (e.boss ? 62 : 36), e.boss ? 64 : 32, e.hp, e.maxHp, e.boss);
    if (e.boss) {
      c.fillStyle = "#fff6e4";
      c.font = "700 14px Jua, sans-serif";
      c.textAlign = "center";
      c.strokeStyle = "#3a2418";
      c.lineWidth = 3;
      c.strokeText("딱정벌레", e.x, e.y - 70);
      c.fillText("딱정벌레", e.x, e.y - 70);
    }
    if (e.slow > 0.05) crystal(c, e.x + 12, e.y - 20, 4);
    if (e.burn > 0) flame(c, e.x - 10, e.y - 18, 10, 0.8 + Math.sin(time * 16) * 0.2);
  }

  function hpBar(c, x, y, w, hp, max, boss) {
    var h = boss ? 8 : 5;
    var p = Math.max(0, Math.min(1, hp / max));
    c.fillStyle = "rgba(20,12,10,0.72)";
    roundRect(c, x - w / 2, y, w, h, 2);
    c.fill();
    c.fillStyle = p > 0.55 ? "#7dce6a" : p > 0.28 ? "#ffd56a" : "#ff5d5d";
    roundRect(c, x - w / 2 + 1, y + 1, Math.max(0, (w - 2) * p), h - 2, 1);
    c.fill();
  }

  function drawAphid(c, e, time) {
    c.fillStyle = "rgba(20,40,10,0.2)";
    c.beginPath();
    c.ellipse(0, 16, 12, 4, 0, 0, 7);
    c.fill();
    var g = c.createLinearGradient(0, -16, 0, 14);
    g.addColorStop(0, "#d6ff8a");
    g.addColorStop(1, "#4e9a32");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, 14, 12, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#214818";
    c.lineWidth = 2;
    c.stroke();
    var i;
    c.strokeStyle = "#214818";
    for (i = 0; i < 3; i++) {
      var swing = Math.sin(time * 10 + i) * 3;
      c.beginPath();
      c.moveTo(-8, -2 + i * 4);
      c.lineTo(-16, 2 + i * 3 + swing);
      c.moveTo(8, -2 + i * 4);
      c.lineTo(16, 2 + i * 3 - swing);
      c.stroke();
    }
    c.strokeStyle = "#2b2118";
    c.beginPath();
    c.moveTo(-4, -10);
    c.quadraticCurveTo(-8, -20, -6, -22);
    c.moveTo(4, -10);
    c.quadraticCurveTo(8, -20, 6, -22);
    c.stroke();
    c.fillStyle = "#2b2118";
    c.beginPath();
    c.arc(-4, -2, 2, 0, 7);
    c.arc(4, -2, 2, 0, 7);
    c.fill();
  }

  function drawSnail(c, e, time) {
    if (!slimes[e.id]) slimes[e.id] = [];
    var trail = slimes[e.id];
    trail.push({ x: e.x, y: e.y + 10 });
    if (trail.length > 14) trail.shift();
    var shell = c.createLinearGradient(-8, -10, 12, 12);
    shell.addColorStop(0, "#ffe0b0");
    shell.addColorStop(0.5, "#e09a4a");
    shell.addColorStop(1, "#8a4e28");
    c.fillStyle = shell;
    c.beginPath();
    c.arc(2, -2, 13, 0, 7);
    c.fill();
    c.strokeStyle = "#5c3218";
    c.lineWidth = 2;
    c.stroke();
    c.beginPath();
    c.arc(2, -2, 6, 0, 7);
    c.stroke();
    c.fillStyle = "#f0c48a";
    roundRect(c, -16, 2, 22, 10, 5);
    c.fill();
    c.strokeStyle = "#6a4030";
    c.stroke();
    var bob = Math.sin(time * 4 + e.id) * 2;
    c.fillStyle = "#2b2118";
    c.beginPath();
    c.arc(-14, -6 + bob, 2.2, 0, 7);
    c.arc(-8, -10 + bob, 2.2, 0, 7);
    c.fill();
    c.strokeStyle = "#f0c48a";
    c.beginPath();
    c.moveTo(-12, 2);
    c.lineTo(-14, -4 + bob);
    c.moveTo(-8, 0);
    c.lineTo(-8, -8 + bob);
    c.stroke();
  }

  function drawCrow(c, e, time) {
    var flap = Math.sin(time * 12 + e.id) * 8;
    c.fillStyle = "rgba(20,16,28,0.9)";
    c.beginPath();
    c.ellipse(0, 2, 16, 8, 0, 0, 7);
    c.fill();
    c.fillStyle = "#2a2434";
    c.beginPath();
    c.ellipse(-16, flap, 12, 5, -0.5, 0, 7);
    c.ellipse(16, -flap, 12, 5, 0.5, 0, 7);
    c.fill();
    c.strokeStyle = "#100c14";
    c.stroke();
    c.fillStyle = "#ffb703";
    c.beginPath();
    c.moveTo(12, 0);
    c.lineTo(22, 2);
    c.lineTo(12, 5);
    c.fill();
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(6, -2, 2.4, 0, 7);
    c.fill();
    c.fillStyle = "#2b2118";
    c.beginPath();
    c.arc(7, -2, 1.1, 0, 7);
    c.fill();
  }

  function drawMole(c, e, time) {
    c.fillStyle = "rgba(40,24,12,0.25)";
    c.beginPath();
    c.ellipse(0, 14, 14, 5, 0, 0, 7);
    c.fill();
    var g = c.createLinearGradient(0, -16, 0, 14);
    g.addColorStop(0, "#e7c09a");
    g.addColorStop(1, "#8a5a38");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 2, 16, 13, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#4a2c1c";
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = "#ffb7c8";
    c.beginPath();
    c.arc(0, 6, 5, 0, 7);
    c.fill();
    c.stroke();
    c.fillStyle = "#2b2118";
    c.beginPath();
    c.arc(-5, -2, 2, 0, 7);
    c.arc(5, -2, 2,2, 0, 7);
    c.fill();
    c.strokeStyle = "#4a2c1c";
    c.beginPath();
    var dig = Math.sin(time * 14) * 4;
    c.moveTo(-12, 8);
    c.lineTo(-20, 12 + dig);
    c.moveTo(12, 8);
    c.lineTo(20, 12 - dig);
    c.stroke();
  }

  function drawMound(c, e, time) {
    c.fillStyle = "rgba(90,60,30,0.35)";
    c.beginPath();
    c.ellipse(e.x, e.y + 8, 18, 8, 0, 0, 7);
    c.fill();
    c.fillStyle = "#a67c52";
    c.beginPath();
    c.ellipse(e.x, e.y + 4, 14, 8, 0, Math.PI, 0);
    c.fill();
    c.strokeStyle = "#5c3a22";
    c.stroke();
    var puff = Math.sin(time * 10 + e.id);
    c.fillStyle = "rgba(120,80,40,0.45)";
    c.beginPath();
    c.arc(e.x - 6, e.y - 2 + puff, 3, 0, 7);
    c.arc(e.x + 7, e.y - 6, 2.4, 0, 7);
    c.fill();
  }

  function drawBeetle(c, e, time) {
    c.fillStyle = "rgba(20,10,8,0.3)";
    c.beginPath();
    c.ellipse(4, 28, 28, 10, 0, 0, 7);
    c.fill();
    var shell = c.createLinearGradient(-20, -30, 20, 30);
    shell.addColorStop(0, "#6a3a28");
    shell.addColorStop(0.4, "#c46a32");
    shell.addColorStop(1, "#3a2418");
    c.fillStyle = shell;
    c.beginPath();
    c.ellipse(0, 0, 32, 26, 0, 0, 7);
    c.fill();
    c.strokeStyle = "#2b160e";
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = "#ffe08a";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -18);
    c.lineTo(0, 18);
    c.stroke();
    c.fillStyle = "#3a2418";
    c.beginPath();
    c.moveTo(-8, -22);
    c.lineTo(-18, -40);
    c.lineTo(-2, -24);
    c.moveTo(8, -22);
    c.lineTo(20, -42);
    c.lineTo(4, -24);
    c.fill();
    c.fillStyle = "#ff5a4a";
    c.beginPath();
    c.arc(-8, -4, 4, 0, 7);
    c.arc(8, -4, 4, 0, 7);
    c.fill();
    c.fillStyle = "#2b160e";
    c.beginPath();
    c.arc(-8, -4, 1.6, 0, 7);
    c.arc(8, -4, 1.6, 0, 7);
    c.fill();
    var i;
    c.strokeStyle = "#2b160e";
    c.lineWidth = 3;
    for (i = 0; i < 3; i++) {
      var s = Math.sin(time * 8 + i) * 4;
      c.beginPath();
      c.moveTo(-20, -6 + i * 8);
      c.lineTo(-34, 0 + i * 6 + s);
      c.moveTo(20, -6 + i * 8);
      c.lineTo(34, 0 + i * 6 - s);
      c.stroke();
    }
  }

  function drawShot(c, s) {
    var col = s.type === "chili" ? "#ff6a2a" : s.type === "ice" ? "#d7f3ff" : s.type === "sun" ? "#ffe08a" : s.type === "cannon" ? "#ffb15a" : "#b6f07a";
    if (!trails[s.id]) trails[s.id] = [];
    var tr = trails[s.id];
    tr.push({ x: s.x, y: s.y });
    if (tr.length > 7) tr.shift();
    c.strokeStyle = col;
    c.lineCap = "round";
    c.globalAlpha = 0.45;
    c.beginPath();
    var i;
    for (i = 0; i < tr.length; i++) {
      c.lineWidth = 2 + i * 0.6;
      if (i === 0) c.moveTo(tr[i].x, tr[i].y);
      else c.lineTo(tr[i].x, tr[i].y);
    }
    c.stroke();
    c.globalAlpha = 1;
    var r = s.type === "cannon" ? 7 : 5;
    var g = c.createRadialGradient(s.x - 1, s.y - 1, 1, s.x, s.y, r);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, col);
    c.fillStyle = g;
    c.beginPath();
    c.arc(s.x, s.y, r, 0, 7);
    c.fill();
  }

  function drawPad(c, pad, hot, occupied, time) {
    c.save();
    c.translate(pad.x, pad.y);
    c.fillStyle = "rgba(40,24,12,0.25)";
    c.beginPath();
    c.ellipse(2, 8, 26, 12, 0, 0, 7);
    c.fill();
    var g = c.createRadialGradient(-6, -8, 4, 0, 0, 26);
    g.addColorStop(0, hot ? "#fff4d2" : "#f0d2a8");
    g.addColorStop(1, hot ? "#e7b15a" : "#c4956a");
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 22, 0, 7);
    c.fill();
    c.strokeStyle = hot ? "#fff6d0" : "#6b4228";
    c.lineWidth = hot ? 4 : 3;
    c.stroke();
    if (!occupied) {
      c.strokeStyle = "rgba(90,50,20,0.55)";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-8, 0);
      c.lineTo(8, 0);
      c.moveTo(0, -8);
      c.lineTo(0, 8);
      c.stroke();
    }
    if (hot) {
      c.strokeStyle = "rgba(255,240,190," + (0.45 + Math.sin(time * 5) * 0.25) + ")";
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 30, 0, 7);
      c.stroke();
    }
    c.restore();
  }

  function drawSlimeTrails(c) {
    var id;
    c.fillStyle = "rgba(186, 230, 120, 0.35)";
    for (id in slimes) {
      var pts = slimes[id];
      var i;
      for (i = 0; i < pts.length; i++) {
        c.globalAlpha = (i / pts.length) * 0.5;
        c.beginPath();
        c.ellipse(pts[i].x, pts[i].y, 7, 3, 0, 0, 7);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  function drawWeather(c, theme, dt) {
    if (theme === "spring") {
      var bx = (decorT * 28) % (W + 80) - 40;
      var by = 80 + Math.sin(decorT * 1.4) * 24;
      c.fillStyle = "rgba(255,180,210,0.9)";
      c.beginPath();
      c.ellipse(bx - 4, by, 5, 3, -0.5 + Math.sin(decorT * 12) * 0.4, 0, 7);
      c.ellipse(bx + 4, by, 5, 3, 0.5 - Math.sin(decorT * 12) * 0.4, 0, 7);
      c.fill();
    }
    if (theme === "autumn" && Math.random() < dt * 8 && weather.length < 28) {
      weather.push({ x: Math.random() * W, y: -10, s: 14 + Math.random() * 16, sway: Math.random() * 6, kind: "leaf" });
    }
    if (theme === "winter" && Math.random() < dt * 20 && weather.length < 60) {
      weather.push({ x: Math.random() * W, y: -8, s: 20 + Math.random() * 30, sway: Math.random() * 8, kind: "snow" });
    }
    var i;
    for (i = weather.length - 1; i >= 0; i--) {
      var p = weather[i];
      p.y += p.s * dt;
      p.x += Math.sin(decorT * 2 + p.y * 0.02) * p.sway * dt * 8;
      if (p.kind === "leaf") {
        c.fillStyle = "#e07a28";
        c.beginPath();
        c.ellipse(p.x, p.y, 5, 3, p.y * 0.05, 0, 7);
        c.fill();
      } else {
        c.fillStyle = "rgba(255,255,255,0.85)";
        c.beginPath();
        c.arc(p.x, p.y, 1.8, 0, 7);
        c.fill();
      }
      if (p.y > H + 10) weather.splice(i, 1);
    }
  }

  function drawCloud(c, x, y, s, night) {
    c.fillStyle = night ? "rgba(210,220,240,0.18)" : "rgba(255,255,255,0.78)";
    c.beginPath();
    c.arc(x, y, 16 * s, 0, 7);
    c.arc(x + 18 * s, y + 4, 12 * s, 0, 7);
    c.arc(x - 16 * s, y + 6, 11 * s, 0, 7);
    c.fill();
  }

  function render() {
    if (!state) return;
    var stage = stageMeta(state.stageId);
    var rect = canvas.getBoundingClientRect();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var pw = Math.max(1, Math.floor(rect.width * dpr));
    var ph = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    view.scale = Math.min(rect.width / W, rect.height / H) || 1;
    view.offX = (rect.width - W * view.scale) / 2;
    view.offY = (rect.height - H * view.scale) / 2;
    view.dpr = dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var skyCol = stage.theme === "winter" ? "#142038" : stage.theme === "autumn" ? "#ff9a55" : "#8fd0ff";
    var grassCol = stage.theme === "winter" ? "#d5e4f4" : stage.theme === "autumn" ? "#c48a3c" : "#5aaa4a";
    ctx.fillStyle = skyCol;
    ctx.fillRect(0, 0, rect.width, rect.height);
    var horizon = view.offY + 120 * view.scale;
    ctx.fillStyle = grassCol;
    ctx.fillRect(0, horizon, rect.width, Math.max(0, rect.height - horizon));
    ctx.save();
    ctx.translate(view.offX, view.offY);
    ctx.scale(view.scale, view.scale);
    var sh = state.shake || 0;
    if (sh > 0.2) ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    ctx.drawImage(ensureBg(stage), 0, 0, W, H);
    var night = stage.theme === "winter";
    drawCloud(ctx, ((decorT * 12) % (W + 160)) - 80, 54, 1.3, night);
    drawCloud(ctx, ((decorT * 8 + 300) % (W + 180)) - 90, 96, 0.9, night);
    drawWeather(ctx, stage.theme, 0.016);
    if (night) {
      var glow = 0.25 + Math.sin(decorT * 3) * 0.08;
      ctx.fillStyle = "rgba(255,210,140," + glow + ")";
      ctx.beginPath();
      ctx.arc(Math.min(820, stage.path[stage.path.length - 2][0]) + 12, stage.path[stage.path.length - 2][1] - 8, 22, 0, 7);
      ctx.fill();
    }
    var pads = stage.pads;
    var pi;
    for (pi = 0; pi < pads.length; pi++) {
      var pad = pads[pi];
      var occ = towerOn(pad.id);
      drawPad(ctx, pad, selected === pad.id && mode === "play", !!occ, decorT);
    }
    if (selected != null && mode === "play") {
      var sel = null;
      for (pi = 0; pi < pads.length; pi++) if (pads[pi].id === selected) sel = pads[pi];
      var tw = towerOn(selected);
      if (sel && tw) {
        var range = Sim.levelRow(tw.type, tw.level).range;
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(sel.x, sel.y, range, 0, 7);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    drawSlimeTrails(ctx);
    var i;
    for (i = 0; i < state.enemies.length; i++) {
      var en = state.enemies[i];
      if (en.flying) {
        ctx.fillStyle = "rgba(20,20,30,0.25)";
        ctx.beginPath();
        ctx.ellipse(en.x, en.y + 28, 12, 4, 0, 0, 7);
        ctx.fill();
      }
    }
    for (i = 0; i < state.enemies.length; i++) if (!state.enemies[i].flying) drawEnemy(ctx, state.enemies[i], decorT);
    for (i = 0; i < state.towers.length; i++) drawTower(ctx, state.towers[i], decorT);
    for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].flying) drawEnemy(ctx, state.enemies[i], decorT);
    for (i = 0; i < state.shots.length; i++) drawShot(ctx, state.shots[i]);
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= 0.016;
      p.x += p.vx * 0.016;
      p.y += p.vy * 0.016;
      p.vy += p.g * 0.016;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.font = "700 15px Jua, sans-serif";
    ctx.textAlign = "center";
    for (i = floats.length - 1; i >= 0; i--) {
      var f = floats[i];
      f.life -= 0.016;
      f.y -= 22 * 0.016;
      if (f.life <= 0) { floats.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, f.life / 0.8);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#3a2418";
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.globalAlpha = 1;
    }
    if (stage.theme === "winter") {
      var vig = ctx.createRadialGradient(W / 2, H * 0.4, 80, W / 2, H * 0.5, 520);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(6,10,24,0.35)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  function towerOn(padId) {
    if (!state) return null;
    var i;
    for (i = 0; i < state.towers.length; i++) if (state.towers[i].padId === padId) return state.towers[i];
    return null;
  }

  function syncHud() {
    if (!state || mode !== "play") return;
    document.querySelector("#lives-pill b").textContent = String(state.lives);
    document.querySelector("#gold-pill b").textContent = String(state.gold);
    var total = Sim.waveCount(state.stageId);
    var shown = state.prep ? state.nextWave + 1 : Math.max(1, state.currentWave);
    document.querySelector("#wave-pill b").textContent = shown + "/" + total;
    var prev = Sim.preview(state);
    var host = document.getElementById("telegraph");
    host.innerHTML = "";
    if (prev && prev.total) {
      var label = document.createElement("span");
      label.className = "sheet-note";
      label.textContent = state.prep ? "다음" : "이후";
      label.style.color = "#fff6ea";
      host.appendChild(label);
      var order = ["aphid", "snail", "crow", "mole", "beetle"];
      order.forEach(function (k) {
        if (!prev.counts[k]) return;
        var pip = document.createElement("span");
        pip.className = "enemy-pip " + k;
        pip.innerHTML = "<i></i><small>" + LOOK[k] + "</small>×" + prev.counts[k];
        host.appendChild(pip);
      });
    }
    var bonus = Sim.peekBonus(state);
    var can = bonus > 0 && !state.paused && state.phase === "play";
    callBtn.disabled = !can;
    callBtn.textContent = can ? "일찍 부르기 +" + bonus : "웨이브 진행 중";
    speedBtn.textContent = state.speed === 2 ? "2배속" : "1배속";
    if (state.banner && state.banner.text !== bannerShown) {
      bannerShown = state.banner.text;
      bannerEl.textContent = state.banner.text;
      bannerEl.classList.remove("pop");
      void bannerEl.offsetWidth;
      bannerEl.classList.add("pop");
    }
    refreshSheet();
  }

  function refreshSheet() {
    if (mode !== "play" || selected == null) {
      sheet.classList.remove("open");
      sheet.innerHTML = "";
      sheetSig = "";
      return;
    }
    var tower = towerOn(selected);
    var sig = tower ? "t" + tower.id + "-" + tower.level + "-" + tower.priority : "e" + selected;
    if (sig !== sheetSig) {
      sheetSig = sig;
      if (!tower) buildBuySheet();
      else buildOwnSheet(tower);
    }
    var buttons = sheet.querySelectorAll(".menu-btn");
    var i;
    for (i = 0; i < buttons.length; i++) {
      var cost = Number(buttons[i].dataset.cost || 0);
      if (cost && state.gold < cost) buttons[i].classList.add("poor");
      else buttons[i].classList.remove("poor");
    }
    sheet.classList.add("open");
  }

  function buildBuySheet() {
    var html = '<p class="sheet-note">빈 패드 · 1~5 또는 버튼을 누르세요. 길 위에는 심을 수 없어요.</p>';
    Sim.TYPES.forEach(function (type, idx) {
      var spec = Sim.TOWERS[type];
      var cost = spec.levels[0].cost;
      html += '<button type="button" class="menu-btn" data-act="buy" data-type="' + type + '" data-cost="' + cost + '">'
        + '<i class="ico ' + type + '"></i>'
        + '<span class="nm">' + (idx + 1) + " " + spec.name + "</span>"
        + '<span class="sub">' + spec.blurb + "</span>"
        + '<span class="cost">' + cost + " 골드</span></button>";
    });
    html += '<button type="button" class="menu-btn" data-act="close"><i class="ico sell"></i><span class="nm">닫기</span><span class="sub">패드 선택 해제</span></button>';
    sheet.innerHTML = html;
  }

  function buildOwnSheet(tower) {
    var spec = Sim.TOWERS[tower.type];
    var next = tower.level < 3 ? spec.levels[tower.level] : null;
    var refund = Sim.refundFor(tower);
    var air = Sim.hitsAir(tower.type, tower.level) ? " · 대공" : "";
    var html = '<p class="sheet-note">' + spec.name + " " + tower.level + "단계" + air + " · 조준 " + Sim.priorityLabel(tower.priority) + "</p>";
    if (next) {
      var hint = tower.level === 2 && tower.type === "pea" ? "3단계면 하늘도 맞춰요" : "모습이 더 커져요";
      html += '<button type="button" class="menu-btn" data-act="up" data-cost="' + next.cost + '"><i class="ico up"></i><span class="nm">강화 U</span><span class="sub">' + hint + '</span><span class="cost">' + next.cost + " 골드</span></button>";
    } else {
      html += '<button type="button" class="menu-btn" data-act="max"><i class="ico up"></i><span class="nm">최대 단계</span><span class="sub">더 올릴 수 없어요</span></button>';
    }
    html += '<button type="button" class="menu-btn" data-act="prio"><i class="ico prio"></i><span class="nm">조준 F</span><span class="sub">지금 ' + Sim.priorityLabel(tower.priority) + '</span><span class="cost">선두 · 강한 · 가까운</span></button>';
    html += '<button type="button" class="menu-btn" data-act="sell"><i class="ico sell"></i><span class="nm">판매 X</span><span class="sub">투자금의 60%</span><span class="cost">+' + refund + " 골드</span></button>";
    html += '<button type="button" class="menu-btn" data-act="close"><i class="ico sell"></i><span class="nm">닫기</span><span class="sub">선택 해제</span></button>';
    sheet.innerHTML = html;
  }

  function guard(fn) {
    var now = performance.now();
    if (now - lastAct < 260) return;
    lastAct = now;
    fn();
  }

  function pickPad(wx, wy) {
    var stage = stageMeta(state.stageId);
    var best = null;
    var bestD = 1e9;
    var slop = Math.max(34, 30 / view.scale);
    var i;
    for (i = 0; i < stage.pads.length; i++) {
      var pad = stage.pads[i];
      var d = Math.hypot(pad.x - wx, pad.y - wy);
      if (d <= slop && d < bestD) {
        best = pad;
        bestD = d;
      }
    }
    return best;
  }

  function worldFromEvent(ev) {
    var rect = canvas.getBoundingClientRect();
    var x = (("clientX" in ev ? ev.clientX : 0) - rect.left - view.offX) / view.scale;
    var y = (("clientY" in ev ? ev.clientY : 0) - rect.top - view.offY) / view.scale;
    return { x: x, y: y };
  }

  function selectPad(id) {
    selected = id;
    sheetSig = "";
    refreshSheet();
  }

  function doBuy(type) {
    if (selected == null || mode !== "play") return;
    var res = Sim.buy(state, selected, type);
    if (!res.ok) return;
    sheetSig = "";
    syncHud();
  }

  function doUpgrade() {
    var tower = towerOn(selected);
    if (!tower) return;
    Sim.upgrade(state, tower.id);
    sheetSig = "";
    syncHud();
  }

  function doSell() {
    var tower = towerOn(selected);
    if (!tower) return;
    Sim.sell(state, tower.id);
    sheetSig = "";
    syncHud();
  }

  function doPrio() {
    var tower = towerOn(selected);
    if (!tower) return;
    Sim.cyclePriority(state, tower.id);
    sheetSig = "";
    syncHud();
  }

  function doCall() {
    if (mode !== "play") return;
    var res = Sim.callWave(state);
    if (res && res.ok && res.bonus) floatText(W * 0.5, 80, "보너스 +" + res.bonus, "#ffe08a");
    syncHud();
  }

  function setMode(next) {
    mode = next;
    app.dataset.mode = next;
    document.getElementById("title").classList.toggle("hidden", next !== "title");
    document.getElementById("stages").classList.toggle("hidden", next !== "stages");
    document.getElementById("paused").classList.toggle("hidden", next !== "pause");
    document.getElementById("result").classList.toggle("hidden", next !== "result");
    hud.classList.toggle("hidden", next !== "play");
    if (next !== "play") {
      selected = null;
      sheet.classList.remove("open");
      sheet.innerHTML = "";
      sheetSig = "";
    }
  }

  function applyTheme(id) {
    app.dataset.theme = stageMeta(id).theme;
  }

  function starsText(n) {
    return "★★★".slice(0, n) + "☆☆☆".slice(0, 3 - n);
  }

  function showStages() {
    var prog = loadProgress();
    var host = document.getElementById("stage-list");
    host.innerHTML = "";
    Sim.STAGES.forEach(function (stage) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "stage-card " + stage.theme + (stage.id > prog.unlocked ? " locked" : "");
      var stars = prog.stars[stage.id] || 0;
      var best = prog.bestLives[stage.id];
      btn.innerHTML = '<span class="who">' + stage.name + "</span>"
        + '<span class="sub">' + stage.subtitle + "</span>"
        + '<span class="stars">' + (stage.id > prog.unlocked ? "잠김" : stars ? starsText(stars) : "아직 없음") + "</span>"
        + (best ? '<span class="sub">최고 생명 ' + best + "</span>" : "");
      btn.addEventListener("pointerup", function (ev) {
        ev.preventDefault();
        if (stage.id > prog.unlocked) return;
        guard(function () { startStage(stage.id, (Date.now() % 99991) + 1); });
      });
      host.appendChild(btn);
    });
    setMode("stages");
    if (!state) {
      state = Sim.create(1, 1);
      state.phase = "play";
      state.prep = true;
    }
    applyTheme(state.stageId || 1);
    render();
  }

  function startStage(id, seed) {
    liveBot = null;
    state = Sim.create(id, seed || 1);
    selected = null;
    particles = [];
    floats = [];
    trails = {};
    slimes = {};
    weather = [];
    bannerShown = "";
    pops = {};
    applyTheme(id);
    Sim.setPaused(state, false);
    setMode("play");
    syncHud();
    render();
  }

  function openResult() {
    if (!state) return;
    var won = state.phase === "won";
    var stars = Sim.starsOf(state);
    var prog = loadProgress();
    if (won) {
      prog.stars[state.stageId] = Math.max(prog.stars[state.stageId] || 0, stars);
      prog.bestLives[state.stageId] = Math.max(prog.bestLives[state.stageId] || 0, state.lives);
      if (state.stageId < 3) prog.unlocked = Math.max(prog.unlocked || 1, state.stageId + 1);
      saveProgress(prog);
    }
    document.getElementById("res-kicker").textContent = won ? "수확 성공" : "창고가 뚫렸어요";
    document.getElementById("res-title").textContent = won ? stageMeta(state.stageId).name + " 클리어" : "실패";
    document.getElementById("res-stars").textContent = won ? starsText(stars) : "☆☆☆";
    document.getElementById("res-lives").textContent = String(state.lives);
    var sec = Math.round(state.time);
    document.getElementById("res-stats").innerHTML = ""
      + "<li>처치 <b>" + state.kills + "</b></li>"
      + "<li>새어 나간 생명 <b>" + state.leakedLives + "</b></li>"
      + "<li>번 골드 <b>" + state.goldEarned + "</b> · 쓴 골드 <b>" + state.goldSpent + "</b></li>"
      + "<li>시간 <b>" + Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0") + "</b></li>";
    var next = document.getElementById("btn-next");
    next.style.display = won && state.stageId < 3 ? "" : "none";
    setMode("result");
    render();
  }

  function togglePause(force) {
    if (mode !== "play" && mode !== "pause") return;
    var on = force != null ? force : mode !== "pause";
    if (on) {
      Sim.setPaused(state, true);
      setMode("pause");
    } else {
      Sim.setPaused(state, false);
      setMode("play");
      syncHud();
    }
  }

  function loop(ts) {
    raf = requestAnimationFrame(loop);
    var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    decorT += dt;
    if (state && mode === "play" && !external) {
      if (liveBot) Sim.botAct(liveBot.bot, state, dt * (state.speed === 2 ? 2 : 1));
      Sim.step(state, dt);
      consumeFx();
      var id;
      for (id in pops) {
        pops[id] -= dt * 1.8;
        if (pops[id] <= 0) delete pops[id];
      }
      if (state.phase === "won" || state.phase === "lost") openResult();
      else syncHud();
    } else if (state && (mode === "title" || mode === "stages" || mode === "pause" || mode === "result")) {
      decorT += 0;
    }
    if (state) render();
  }

  sheet.addEventListener("pointerdown", function (ev) { ev.preventDefault(); });
  sheet.addEventListener("pointerup", function (ev) {
    var btn = ev.target.closest("button");
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    guard(function () {
      var act = btn.dataset.act;
      if (act === "buy" && !btn.classList.contains("poor")) doBuy(btn.dataset.type);
      else if (act === "up" && !btn.classList.contains("poor")) doUpgrade();
      else if (act === "sell") doSell();
      else if (act === "prio") doPrio();
      else if (act === "close") selectPad(null);
    });
  });

  canvas.addEventListener("pointerdown", function (ev) {
    if (mode !== "play") return;
    ensureAudio();
    canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointerup", function (ev) {
    if (mode !== "play" || !state) return;
    var wpt = worldFromEvent(ev);
    var pad = pickPad(wpt.x, wpt.y);
    guard(function () {
      if (!pad) selectPad(null);
      else selectPad(pad.id);
    });
  });

  window.addEventListener("keydown", function (ev) {
    if (ev.repeat) return;
    if (ev.code === "Space") {
      ev.preventDefault();
      if (mode === "play") doCall();
    } else if (ev.key === "Escape" || ev.key === "p" || ev.key === "P") {
      if (mode === "play" || mode === "pause") togglePause();
    } else if (mode !== "play") return;
    else if (ev.key >= "1" && ev.key <= "5") {
      var type = Sim.TYPES[Number(ev.key) - 1];
      if (selected != null && !towerOn(selected)) doBuy(type);
    } else if (ev.key === "u" || ev.key === "U") doUpgrade();
    else if (ev.key === "x" || ev.key === "X") doSell();
    else if (ev.key === "f" || ev.key === "F") doPrio();
  });

  callBtn.addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(doCall);
  });
  speedBtn.addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    if (!state || mode !== "play") return;
    guard(function () { Sim.setSpeed(state, state.speed === 2 ? 1 : 2); syncHud(); });
  });
  pauseBtn.addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () { togglePause(); });
  });
  muteBtn.addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });
  document.getElementById("btn-stages").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    ensureAudio();
    guard(showStages);
  });
  document.getElementById("btn-title").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () { setMode("title"); });
  });
  document.getElementById("btn-resume").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () { togglePause(false); });
  });
  document.getElementById("btn-giveup").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () {
      Sim.setPaused(state, false);
      showStages();
    });
  });
  document.getElementById("btn-retry").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () { startStage(state.stageId, (state.seed + 17) >>> 0); });
  });
  document.getElementById("btn-next").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(function () { startStage(Math.min(3, state.stageId + 1), (state.seed + 3) >>> 0); });
  });
  document.getElementById("btn-back").addEventListener("pointerup", function (ev) {
    ev.preventDefault();
    guard(showStages);
  });

  window.addEventListener("resize", function () { if (state) render(); });
  document.fonts && document.fonts.ready.then(function () {
    bgCache = {};
    if (state) render();
  });

  state = Sim.create(1, 1);
  applyTheme(1);
  setMode("title");
  render();
  requestAnimationFrame(loop);

  window.BeanDefense = {
    startStage: startStage,
    showTitle: function () { setMode("title"); render(); },
    showStages: showStages,
    getState: function () { return state; },
    render: render,
    selectPad: selectPad,
    openPad: function (id) { setMode("play"); selectPad(id); render(); },
    fastTo: function (opts) {
      opts = opts || {};
      if (!state || state.phase !== "play") return state;
      var bot = Sim.createBot(opts.profile || "good", state.seed || 1);
      var dt = 1 / 20;
      var n = 0;
      external = true;
      while (state.phase === "play" && n < (opts.limit || 20000)) {
        var boss = false;
        var i;
        for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].boss) boss = true;
        if (opts.boss && boss) {
          var bx = 0;
          for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].boss) bx = state.enemies[i].x;
          if (!opts.visible || bx > 110) break;
        }
        if (opts.wave && state.currentWave >= opts.wave && state.enemies.length >= (opts.minEnemies || 1)) break;
        if (opts.seconds && state.time >= opts.seconds) break;
        Sim.botAct(bot, state, dt);
        Sim.step(state, dt);
        n++;
      }
      external = false;
      state.fx.length = 0;
      if (opts.keepBanner && state.banner) {
        bannerShown = "";
      } else {
        state.banner = null;
        bannerEl.classList.remove("pop");
        bannerEl.textContent = "";
        bannerShown = "";
      }
      syncHud();
      render();
      return state;
    },
    runBot: function (opts) {
      opts = opts || {};
      var row = Sim.runBot(opts);
      if (opts.present) {
        state = Sim.create(opts.stage || 1, opts.seed || 1, { headless: true });
        var bot = Sim.createBot(opts.profile || "good", opts.seed || 1);
        var dt = 1 / 20;
        var n = 0;
        while (state.phase === "play" && n < 22000) {
          Sim.botAct(bot, state, dt);
          Sim.step(state, dt);
          n++;
        }
        applyTheme(state.stageId);
        openResult();
      }
      return row;
    },
    watchBot: function (opts) {
      opts = opts || {};
      liveBot = { bot: Sim.createBot(opts.profile || "good", state.seed || 1) };
      if (opts.speed) Sim.setSpeed(state, opts.speed);
      return new Promise(function (resolve) {
        var left = opts.seconds || 12;
        var timer = setInterval(function () {
          left -= 0.2;
          if (left <= 0 || !state || state.phase !== "play") {
            clearInterval(timer);
            liveBot = null;
            resolve(state);
          }
        }, 200);
      });
    },
    setExternal: function (on) { external = !!on; },
    metrics: function () { return state ? Sim.metrics(state) : null; },
    sheetOpen: function () { return sheet.classList.contains("open"); },
  };
})();
