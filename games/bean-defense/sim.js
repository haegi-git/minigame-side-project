/* 콩밭 디펜스 — deterministic tower-defense simulation.
   No DOM. Browser attaches this file as a classic script; Node tests load it in vm.
   Gold comes only from kills, wave-clear bonuses, and an early-call bonus.
   Speed and pause never mint gold. Towers exist only on legal pads. */
(function (root) {
  "use strict";

  var WORLD_W = 900;
  var WORLD_H = 520;
  var PREP = 4.4;
  var EARLY_RATE = 2.15;
  var CLEAR_BASE = 10;
  var CLEAR_PER = 3;
  var REFUND = 0.6;
  var PATH_CLEAR = 74;
  var PAD_GAP = 110;
  var TYPES = ["pea", "cannon", "chili", "ice", "sun"];
  var PRIO = ["first", "strong", "close"];

  var TOWERS = {
    pea: {
      id: "pea",
      name: "완두 슈터",
      short: "완두",
      blurb: "빠른 단발",
      antiAir: false,
      levels: [
        { cost: 55, dmg: 8, rate: 2.75, range: 128, proj: 460 },
        { cost: 75, dmg: 13, rate: 3.15, range: 140, proj: 500 },
        { cost: 120, dmg: 11, pellets: 2, rate: 3.25, range: 152, proj: 540, antiAir: true, airMul: 0.78 },
      ],
    },
    cannon: {
      id: "cannon",
      name: "콩 대포",
      short: "대포",
      blurb: "범위 폭발",
      antiAir: false,
      levels: [
        { cost: 100, dmg: 30, rate: 0.78, range: 132, proj: 300, splash: 56 },
        { cost: 145, dmg: 48, rate: 0.84, range: 146, proj: 320, splash: 68 },
        { cost: 200, dmg: 70, rate: 0.9, range: 158, proj: 340, splash: 80 },
      ],
    },
    chili: {
      id: "chili",
      name: "고추콩",
      short: "고추",
      blurb: "화상 지속",
      antiAir: false,
      levels: [
        { cost: 80, dmg: 6, rate: 1.25, range: 124, proj: 380, burn: 11, burnTime: 2.6, pierce: 0.35 },
        { cost: 110, dmg: 8, rate: 1.38, range: 136, proj: 400, burn: 18, burnTime: 3.0, pierce: 0.45 },
        { cost: 155, dmg: 11, rate: 1.5, range: 148, proj: 430, burn: 28, burnTime: 3.4, pierce: 0.55 },
      ],
    },
    ice: {
      id: "ice",
      name: "얼음콩",
      short: "얼음",
      blurb: "느려지게",
      antiAir: false,
      levels: [
        { cost: 70, dmg: 4, rate: 1.65, range: 118, proj: 420, slow: 0.3, slowTime: 1.7 },
        { cost: 100, dmg: 6, rate: 1.8, range: 132, proj: 440, slow: 0.42, slowTime: 2.05, splash: 42 },
        { cost: 145, dmg: 8, rate: 1.95, range: 146, proj: 470, slow: 0.52, slowTime: 2.35, splash: 54 },
      ],
    },
    sun: {
      id: "sun",
      name: "해바라기콩",
      short: "해바라기",
      blurb: "대공 · 긴 사거리",
      antiAir: true,
      levels: [
        { cost: 120, dmg: 18, rate: 1.2, range: 190, proj: 540, airMul: 1.15, groundMul: 0.55 },
        { cost: 160, dmg: 30, rate: 1.28, range: 210, proj: 580, airMul: 1.18, groundMul: 0.55 },
        { cost: 210, dmg: 44, rate: 1.36, range: 232, proj: 620, airMul: 1.2, groundMul: 0.55 },
      ],
    },
  };

  var ENEMIES = {
    aphid: { id: "aphid", name: "진딧물", hp: 30, speed: 78, gold: 5, leak: 1, flying: false, armor: 0 },
    snail: { id: "snail", name: "달팽이", hp: 102, speed: 36, gold: 10, leak: 2, flying: false, armor: 0.08 },
    crow: { id: "crow", name: "까마귀", hp: 40, speed: 104, gold: 8, leak: 1, flying: true, armor: 0 },
    mole: { id: "mole", name: "두더지", hp: 90, speed: 60, gold: 12, leak: 2, flying: false, armor: 0, burrowEvery: 3.3, burrowDur: 1.15 },
    beetle: { id: "beetle", name: "딱정벌레", hp: 800, speed: 30, gold: 90, leak: 5, flying: false, armor: 0.4, boss: true },
  };

  function W(groups, extra) {
    var wave = { groups: groups, boss: false };
    if (extra) {
      for (var k in extra) wave[k] = extra[k];
    }
    return wave;
  }

  var WAVES = {
    1: [
      W([["aphid", 8]]),
      W([["aphid", 10]]),
      W([["aphid", 8], ["snail", 2]]),
      W([["aphid", 10], ["snail", 2]]),
      W([["snail", 4], ["aphid", 6]]),
      W([["aphid", 8], ["crow", 4]]),
      W([["snail", 3], ["aphid", 7]]),
      W([["crow", 5], ["aphid", 6], ["snail", 2]]),
      W([["mole", 3], ["aphid", 8]]),
      W([["snail", 4], ["crow", 4], ["aphid", 4]]),
      W([["mole", 3], ["snail", 3], ["crow", 4]]),
      W([["snail", 4], ["mole", 3], ["crow", 4]]),
      W([["aphid", 5], ["crow", 4], ["snail", 2]], { boss: true }),
    ],
    2: [
      W([["aphid", 10]]),
      W([["aphid", 8], ["snail", 4]]),
      W([["crow", 5], ["aphid", 8]]),
      W([["snail", 7], ["aphid", 6]]),
      W([["mole", 4], ["aphid", 8]]),
      W([["crow", 6], ["snail", 4]]),
      W([["snail", 6], ["mole", 3], ["aphid", 6]]),
      W([["crow", 6], ["aphid", 10]]),
      W([["mole", 5], ["snail", 5]]),
      W([["crow", 7], ["mole", 3], ["snail", 3]]),
      W([["snail", 8], ["crow", 4]]),
      W([["mole", 6], ["crow", 5], ["aphid", 6]]),
      W([["snail", 6], ["mole", 4], ["crow", 5]]),
      W([["crow", 4], ["snail", 4], ["mole", 2]], { boss: true }),
    ],
    3: [
      W([["aphid", 10], ["crow", 3]]),
      W([["snail", 4], ["aphid", 8]]),
      W([["crow", 6], ["aphid", 6]]),
      W([["mole", 4], ["snail", 3]]),
      W([["crow", 5], ["mole", 3], ["aphid", 6]]),
      W([["snail", 7], ["crow", 4]]),
      W([["mole", 5], ["aphid", 8], ["crow", 3]]),
      W([["crow", 7], ["snail", 5]]),
      W([["mole", 6], ["snail", 4], ["crow", 3]]),
      W([["snail", 8], ["crow", 6]]),
      W([["mole", 6], ["crow", 6], ["aphid", 6]]),
      W([["snail", 8], ["mole", 5], ["crow", 5]]),
      W([["crow", 7], ["mole", 6], ["snail", 6]]),
      W([["snail", 7], ["crow", 6], ["mole", 5]]),
      W([["crow", 6], ["mole", 4], ["snail", 5]], { boss: true }),
    ],
  };

  var BOSS = {
    1: { hp: 780, armor: 0.34, speed: 28, gold: 100, leak: 5 },
    2: { hp: 1280, armor: 0.44, speed: 24, gold: 120, leak: 6 },
    3: { hp: 2280, armor: 0.52, speed: 21, gold: 150, leak: 7 },
  };

  var STAGES = [
    {
      id: 1,
      name: "봄 콩밭",
      subtitle: "꽃잎이 날리는 아침 밭",
      theme: "spring",
      lives: 20,
      startGold: 200,
      path: [[-24, 250], [140, 250], [140, 90], [360, 90], [360, 400], [600, 400], [600, 170], [930, 170]],
      air: [[-24, 190], [280, 150], [540, 230], [940, 170]],
      pads: [
        { id: 0, x: 48, y: 145 },
        { id: 1, x: 250, y: 210 },
        { id: 2, x: 236, y: 340 },
        { id: 3, x: 478, y: 126 },
        { id: 4, x: 492, y: 250 },
        { id: 5, x: 470, y: 492 },
        { id: 6, x: 728, y: 292 },
        { id: 7, x: 852, y: 250 },
        { id: 8, x: 848, y: 448 },
        { id: 9, x: 168, y: 478 },
      ],
    },
    {
      id: 2,
      name: "가을 수확 들판",
      subtitle: "해 질 녘 황금 들판",
      theme: "autumn",
      lives: 20,
      startGold: 230,
      path: [[-24, 100], [180, 100], [180, 420], [400, 420], [400, 140], [620, 140], [620, 430], [840, 430], [840, 200], [960, 200]],
      air: [[-24, 170], [300, 230], [560, 190], [960, 210]],
      pads: [
        { id: 0, x: 70, y: 230 },
        { id: 1, x: 300, y: 250 },
        { id: 2, x: 292, y: 126 },
        { id: 3, x: 512, y: 280 },
        { id: 4, x: 860, y: 124 },
        { id: 5, x: 736, y: 280 },
        { id: 6, x: 748, y: 126 },
        { id: 7, x: 300, y: 500 },
        { id: 8, x: 92, y: 360 },
        { id: 9, x: 512, y: 480 },
      ],
    },
    {
      id: 3,
      name: "겨울 눈밭",
      subtitle: "달빛 아래 눈 덮인 밭",
      theme: "winter",
      lives: 20,
      startGold: 255,
      path: [[-24, 86], [160, 86], [160, 400], [360, 400], [360, 96], [560, 96], [560, 400], [760, 400], [760, 176], [980, 176]],
      air: [[-24, 200], [250, 155], [520, 230], [800, 160], [1000, 210]],
      pads: [
        { id: 0, x: 258, y: 246 },
        { id: 1, x: 460, y: 248 },
        { id: 2, x: 658, y: 250 },
        { id: 3, x: 62, y: 220 },
        { id: 4, x: 58, y: 392 },
        { id: 5, x: 858, y: 312 },
        { id: 6, x: 258, y: 492 },
        { id: 7, x: 460, y: 492 },
        { id: 8, x: 658, y: 492 },
        { id: 9, x: 822, y: 446 },
      ],
    },
  ];

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildPoly(points) {
    var segs = [];
    var len = 0;
    var i;
    for (i = 1; i < points.length; i++) {
      var a = points[i - 1];
      var b = points[i];
      var l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], l: l, start: len });
      len += l;
    }
    return { points: points, segs: segs, len: len };
  }

  function pointAt(poly, dist) {
    var pts = poly.points;
    if (dist <= 0) return { x: pts[0][0], y: pts[0][1] };
    if (dist >= poly.len) return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
    var i;
    for (i = 0; i < poly.segs.length; i++) {
      var s = poly.segs[i];
      if (dist <= s.start + s.l || i === poly.segs.length - 1) {
        var u = s.l ? (dist - s.start) / s.l : 0;
        if (u < 0) u = 0;
        if (u > 1) u = 1;
        return { x: s.ax + (s.bx - s.ax) * u, y: s.ay + (s.by - s.ay) * u };
      }
    }
    return { x: pts[0][0], y: pts[0][1] };
  }

  function distToSeg(px, py, s) {
    var vx = s.bx - s.ax;
    var vy = s.by - s.ay;
    var l2 = vx * vx + vy * vy || 1;
    var u = ((px - s.ax) * vx + (py - s.ay) * vy) / l2;
    if (u < 0) u = 0;
    if (u > 1) u = 1;
    var x = s.ax + vx * u;
    var y = s.ay + vy * u;
    return Math.hypot(px - x, py - y);
  }

  function distToPoly(poly, x, y) {
    var best = Infinity;
    var i;
    for (i = 0; i < poly.segs.length; i++) {
      var d = distToSeg(x, y, poly.segs[i]);
      if (d < best) best = d;
    }
    return best;
  }

  function samplePoly(poly, step) {
    var out = [];
    var d;
    for (d = 0; d <= poly.len; d += step) {
      var p = pointAt(poly, d);
      var p0 = pointAt(poly, Math.max(0, d - 18));
      var p1 = pointAt(poly, Math.min(poly.len, d + 18));
      var a0 = Math.atan2(p.y - p0.y, p.x - p0.x);
      var a1 = Math.atan2(p1.y - p.y, p1.x - p.x);
      var da = Math.abs(a1 - a0);
      if (da > Math.PI) da = Math.PI * 2 - da;
      out.push({ x: p.x, y: p.y, t: poly.len ? d / poly.len : 0, bend: da });
    }
    return out;
  }

  function stageById(id) {
    var i;
    for (i = 0; i < STAGES.length; i++) if (STAGES[i].id === id) return STAGES[i];
    return STAGES[0];
  }

  function levelRow(type, level) {
    return TOWERS[type].levels[level - 1];
  }

  function hitsAir(type, level) {
    var row = levelRow(type, level);
    return !!(row.antiAir || TOWERS[type].antiAir);
  }

  function powerOf(type, level) {
    var lv = levelRow(type, level);
    var pellets = lv.pellets || 1;
    var p = lv.dmg * pellets * lv.rate;
    if (lv.splash) p *= 1.42;
    if (lv.burn) p += lv.burn * 0.72;
    if (lv.slow) p += 22 * lv.slow;
    if (hitsAir(type, level)) p *= 1.05;
    return p;
  }

  function prepareStages() {
    TYPES.forEach(function (type) {
      STAGES.forEach(function (stage) {
        if (!stage.ground) {
          stage.ground = buildPoly(stage.path);
          stage.sky = buildPoly(stage.air);
          stage.groundSamples = samplePoly(stage.ground, 12);
          stage.airSamples = samplePoly(stage.sky, 12);
        }
      });
    });
    STAGES.forEach(function (stage) {
      stage.pads.forEach(function (pad) {
        pad.raw = {};
        TYPES.forEach(function (type) {
          var range = levelRow(type, 1).range;
          var cover = 0;
          var bend = 0;
          var early = 0;
          var airC = 0;
          var i;
          for (i = 0; i < stage.groundSamples.length; i++) {
            var s = stage.groundSamples[i];
            if (Math.hypot(s.x - pad.x, s.y - pad.y) <= range) {
              cover += 1;
              early += 1 - s.t;
              bend += s.bend;
            }
          }
          for (i = 0; i < stage.airSamples.length; i++) {
            var a = stage.airSamples[i];
            if (Math.hypot(a.x - pad.x, a.y - pad.y) <= range) airC += 1;
          }
          var raw;
          if (type === "sun") raw = airC * 2.5 + cover * 0.32;
          else if (type === "cannon") raw = cover + bend * 6 + early * 0.15;
          else if (type === "ice") raw = cover * 0.65 + early * 2.4 + bend * 1.6;
          else if (type === "chili") raw = cover * 1.05 + bend * 0.5 + early * 0.25;
          else raw = cover * 1.12 + early * 0.4;
          pad.raw[type] = raw;
        });
      });
      TYPES.forEach(function (type) {
        var max = 0.0001;
        stage.pads.forEach(function (pad) {
          if (pad.raw[type] > max) max = pad.raw[type];
        });
        stage.pads.forEach(function (pad) {
          pad.scores = pad.scores || {};
          pad.scores[type] = pad.raw[type] / max;
        });
      });
    });
  }

  function hpMul(stageId, wave) {
    if (stageId === 1) return 1 + (wave - 1) * 0.062;
    if (stageId === 2) return 1.08 + (wave - 1) * 0.072;
    return 1.18 + (wave - 1) * 0.09;
  }

  function expandWave(def) {
    var buckets = def.groups.map(function (pair) {
      return { k: pair[0], n: pair[1] };
    });
    var out = [];
    var left = 0;
    var i;
    for (i = 0; i < buckets.length; i++) left += buckets[i].n;
    var guard = 0;
    while (left > 0 && guard < 400) {
      for (i = 0; i < buckets.length; i++) {
        if (buckets[i].n > 0) {
          out.push(buckets[i].k);
          buckets[i].n -= 1;
          left -= 1;
        }
      }
      guard += 1;
    }
    if (def.boss) out.push("beetle");
    return out;
  }

  function waveCount(stageId) {
    return WAVES[stageId].length;
  }

  function waveDef(stageId, index) {
    var list = WAVES[stageId];
    if (!list || index < 0 || index >= list.length) return null;
    return list[index];
  }

  function summarize(def) {
    var counts = { aphid: 0, snail: 0, crow: 0, mole: 0, beetle: 0 };
    if (!def) return { counts: counts, boss: false, flying: 0, total: 0 };
    var i;
    for (i = 0; i < def.groups.length; i++) counts[def.groups[i][0]] += def.groups[i][1];
    if (def.boss) counts.beetle += 1;
    var total = counts.aphid + counts.snail + counts.crow + counts.mole + counts.beetle;
    return { counts: counts, boss: !!def.boss, flying: counts.crow, total: total };
  }

  function freshSpent() {
    return { pea: 0, cannon: 0, chili: 0, ice: 0, sun: 0 };
  }

  function create(stageId, seed, opts) {
    opts = opts || {};
    var stage = stageById(stageId);
    var rng = mulberry32((seed || 1) >>> 0);
    return {
      stageId: stage.id,
      seed: (seed || 1) >>> 0,
      rng: rng,
      phase: "play",
      paused: false,
      speed: 1,
      time: 0,
      lives: stage.lives,
      maxLives: stage.lives,
      gold: stage.startGold,
      startGold: stage.startGold,
      nextWave: 0,
      currentWave: 0,
      prep: true,
      prepLeft: PREP,
      waveInProgress: false,
      spawnQueue: [],
      spawnCd: 0,
      spawnGap: 0.48,
      waveHpMul: 1,
      enemies: [],
      towers: [],
      shots: [],
      nextId: 1,
      kills: 0,
      leaks: 0,
      leakedLives: 0,
      goldEarned: 0,
      goldSpent: 0,
      earlyBonus: 0,
      clearBonus: 0,
      placed: freshSpent(),
      spentByType: freshSpent(),
      upgrades: 0,
      sells: 0,
      wavesCleared: 0,
      goldCurve: [{ t: 0, g: stage.startGold, lives: stage.lives }],
      sampleAcc: 0,
      dmg: freshSpent(),
      killsByType: freshSpent(),
      banner: { text: stage.name, t: 1.8 },
      shake: 0,
      fx: [],
      headless: !!opts.headless,
      actions: [],
      spawned: {},
      paid: {},
    };
  }

  function pushFx(state, fx) {
    if (state.headless) return;
    state.fx.push(fx);
    if (state.fx.length > 80) state.fx.splice(0, state.fx.length - 80);
  }

  function addGold(state, n, bucket) {
    var g = Math.floor(n);
    if (g <= 0) return 0;
    state.gold += g;
    if (bucket !== "refund") state.goldEarned += g;
    if (bucket === "early") state.earlyBonus += g;
    if (bucket === "clear") state.clearBonus += g;
    return g;
  }

  function spendGold(state, n, type) {
    n = Math.floor(n);
    if (n < 0 || state.gold < n) return false;
    state.gold -= n;
    state.goldSpent += n;
    if (type && state.spentByType[type] != null) state.spentByType[type] += n;
    return true;
  }

  function padOf(stage, padId) {
    var i;
    for (i = 0; i < stage.pads.length; i++) if (stage.pads[i].id === padId) return stage.pads[i];
    return null;
  }

  function padLegalXY(stage, x, y) {
    if (x < 24 || y < 24 || x > WORLD_W - 18 || y > WORLD_H - 18) return false;
    return distToPoly(stage.ground, x, y) >= PATH_CLEAR;
  }

  function towerOnPad(state, padId) {
    var i;
    for (i = 0; i < state.towers.length; i++) if (state.towers[i].padId === padId) return state.towers[i];
    return null;
  }

  function findEnemy(state, id) {
    var i;
    for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].id === id) return state.enemies[i];
    return null;
  }

  function findTower(state, id) {
    var i;
    for (i = 0; i < state.towers.length; i++) if (state.towers[i].id === id) return state.towers[i];
    return null;
  }

  function buy(state, padId, type) {
    if (!state || state.phase !== "play") return { ok: false, reason: "phase" };
    if (!TOWERS[type]) return { ok: false, reason: "type" };
    var stage = stageById(state.stageId);
    var pad = padOf(stage, padId);
    if (!pad || !padLegalXY(stage, pad.x, pad.y)) return { ok: false, reason: "pad" };
    if (towerOnPad(state, padId)) return { ok: false, reason: "occupied" };
    var cost = levelRow(type, 1).cost;
    if (!spendGold(state, cost, type)) return { ok: false, reason: "gold" };
    var pref = type === "chili" ? "strong" : "first";
    var tower = {
      id: state.nextId++,
      type: type,
      padId: padId,
      x: pad.x,
      y: pad.y,
      level: 1,
      spent: cost,
      cd: 0.2,
      priority: pref,
      recoil: 0,
      angle: 0,
      targetId: 0,
    };
    state.towers.push(tower);
    state.placed[type] += 1;
    pushFx(state, { kind: "place", x: pad.x, y: pad.y, type: type, id: tower.id });
    logAction(state, "buy", type);
    return { ok: true, id: tower.id };
  }

  function upgrade(state, towerId) {
    if (!state || state.phase !== "play") return { ok: false, reason: "phase" };
    var tower = findTower(state, towerId);
    if (!tower) return { ok: false, reason: "tower" };
    if (tower.level >= 3) return { ok: false, reason: "max" };
    var cost = levelRow(tower.type, tower.level + 1).cost;
    if (!spendGold(state, cost, tower.type)) return { ok: false, reason: "gold" };
    tower.level += 1;
    tower.spent += cost;
    state.upgrades += 1;
    pushFx(state, { kind: "upgrade", x: tower.x, y: tower.y, level: tower.level, type: tower.type, id: tower.id });
    logAction(state, "up", tower.type);
    return { ok: true, level: tower.level };
  }

  function refundFor(tower) {
    return Math.floor(tower.spent * REFUND);
  }

  function sell(state, towerId) {
    if (!state || state.phase !== "play") return { ok: false, reason: "phase" };
    var idx = -1;
    var i;
    for (i = 0; i < state.towers.length; i++) if (state.towers[i].id === towerId) idx = i;
    if (idx < 0) return { ok: false, reason: "tower" };
    var tower = state.towers[idx];
    var refund = refundFor(tower);
    if (refund >= tower.spent) refund = tower.spent - 1;
    if (refund < 0) refund = 0;
    state.towers.splice(idx, 1);
    addGold(state, refund, "refund");
    state.sells += 1;
    pushFx(state, { kind: "sell", x: tower.x, y: tower.y, n: refund });
    logAction(state, "sell", tower.type);
    return { ok: true, refund: refund, spent: tower.spent };
  }

  function setPriority(state, towerId, priority) {
    if (PRIO.indexOf(priority) < 0) return { ok: false };
    var tower = findTower(state, towerId);
    if (!tower || state.phase !== "play") return { ok: false };
    tower.priority = priority;
    return { ok: true };
  }

  function cyclePriority(state, towerId) {
    var tower = findTower(state, towerId);
    if (!tower) return { ok: false };
    var i = PRIO.indexOf(tower.priority);
    return setPriority(state, towerId, PRIO[(i + 1) % PRIO.length]);
  }

  function setSpeed(state, speed) {
    state.speed = speed === 2 ? 2 : 1;
    return state.speed;
  }

  function setPaused(state, paused) {
    state.paused = !!paused;
    return state.paused;
  }

  function markSpawned(state) {
    if (state.currentWave > 0 && !state.spawnQueue.length) state.spawned[state.currentWave] = true;
  }

  function beginWave(state) {
    var def = waveDef(state.stageId, state.nextWave);
    if (!def) return false;
    markSpawned(state);
    state.currentWave = state.nextWave + 1;
    state.nextWave += 1;
    state.prep = false;
    state.prepLeft = 0;
    state.waveInProgress = true;
    state.spawned[state.currentWave] = false;
    state.spawnQueue = expandWave(def);
    state.spawnGap = Math.max(0.3, 0.46 - (state.currentWave - 1) * 0.01);
    state.spawnCd = 0.1;
    state.waveHpMul = hpMul(state.stageId, state.currentWave);
    state.banner = { text: "웨이브 시작!", t: 1.45 };
    pushFx(state, { kind: "wave", boss: !!def.boss });
    return true;
  }

  function callWave(state) {
    if (!state || state.phase !== "play" || state.paused) return { ok: false, bonus: 0 };
    if (!waveDef(state.stageId, state.nextWave)) return { ok: false, bonus: 0 };
    var before = state.enemies.length;
    if (state.prep) {
      var prepBonus = Math.floor(Math.max(0, state.prepLeft) * EARLY_RATE);
      if (prepBonus > 0) addGold(state, prepBonus, "early");
      beginWave(state);
      return { ok: true, bonus: prepBonus, enemies: before };
    }
    if (!state.waveInProgress || state.spawnQueue.length || !state.enemies.length) return { ok: false, bonus: 0 };
    var rush = Math.min(18, 6 + Math.floor(state.enemies.length * 0.45));
    if (rush > 0) addGold(state, rush, "early");
    beginWave(state);
    return { ok: true, bonus: rush, enemies: before };
  }

  function preview(state) {
    if (!state) return summarize(null);
    return summarize(waveDef(state.stageId, state.nextWave));
  }

  function peekBonus(state) {
    if (!state || state.phase !== "play" || state.paused) return 0;
    if (!waveDef(state.stageId, state.nextWave)) return 0;
    if (state.prep) return Math.floor(Math.max(0, state.prepLeft) * EARLY_RATE);
    if (state.waveInProgress && !state.spawnQueue.length && state.enemies.length) {
      return Math.min(18, 6 + Math.floor(state.enemies.length * 0.45));
    }
    return 0;
  }

  function upcomingSummary(state) {
    return summarize(waveDef(state.stageId, state.nextWave));
  }

  function spawnEnemy(state, kind) {
    var stage = stageById(state.stageId);
    var base = ENEMIES[kind];
    var boss = kind === "beetle";
    var bossRow = BOSS[state.stageId];
    var jitter = 0.94 + state.rng() * 0.12;
    var hp;
    var speed;
    var armor;
    var gold;
    var leak;
    if (boss) {
      hp = Math.round(bossRow.hp * (0.97 + state.rng() * 0.06));
      speed = bossRow.speed;
      armor = bossRow.armor;
      gold = bossRow.gold;
      leak = bossRow.leak;
    } else {
      hp = Math.max(1, Math.round(base.hp * state.waveHpMul * jitter));
      speed = base.speed * (0.96 + state.rng() * 0.08);
      if (state.stageId === 3) speed *= 1.05;
      else if (state.stageId === 2) speed *= 1.05;
      armor = base.armor || 0;
      gold = base.gold;
      leak = base.leak;
    }
    var poly = base.flying ? stage.sky : stage.ground;
    var enemy = {
      id: state.nextId++,
      kind: kind,
      name: base.name,
      flying: !!base.flying,
      boss: boss,
      dist: 0,
      hp: hp,
      maxHp: hp,
      armor: armor,
      speed: speed,
      gold: gold,
      leak: leak,
      slow: 0,
      slowT: 0,
      burn: 0,
      burnT: 0,
      burnAcc: 0,
      burnPierce: 0.62,
      burrowEvery: base.burrowEvery || 0,
      burrowDur: base.burrowDur || 0,
      burrowT: base.burrowEvery ? state.rng() * base.burrowEvery : 0,
      burrowed: false,
      alive: true,
      flash: 0,
      x: 0,
      y: 0,
      wave: state.currentWave,
      polyKey: base.flying ? "sky" : "ground",
    };
    placeEnemy(stage, enemy);
    state.enemies.push(enemy);
    if (boss) {
      state.banner = { text: "보스 출현!", t: 2.15 };
      state.shake = Math.max(state.shake, 16);
      pushFx(state, { kind: "boss", x: enemy.x, y: enemy.y });
    }
  }

  function placeEnemy(stage, enemy) {
    var poly = enemy.polyKey === "sky" ? stage.sky : stage.ground;
    var p = pointAt(poly, enemy.dist);
    enemy.x = p.x;
    enemy.y = p.y;
    enemy.pathLen = poly.len;
  }

  function hurt(state, enemy, amount, pierce, src, silent) {
    if (!enemy.alive || enemy.burrowed) return 0;
    var armorLeft = (enemy.armor || 0) * (1 - (pierce || 0));
    if (armorLeft < 0) armorLeft = 0;
    var dealt = amount * (1 - armorLeft);
    if (dealt <= 0) return 0;
    enemy.hp -= dealt;
    if (src && state.dmg[src] != null) state.dmg[src] += dealt;
    enemy.flash = 0.1;
    if (!silent) {
      pushFx(state, {
        kind: "dmg",
        x: enemy.x + (state.rng() * 10 - 5),
        y: enemy.y - 28,
        n: Math.max(1, Math.round(dealt)),
        boss: enemy.boss,
      });
      if (enemy.boss && state.rng() < 0.35) state.shake = Math.max(state.shake, 5);
    }
    if (enemy.hp <= 0) killEnemy(state, enemy, src);
    return dealt;
  }

  function killEnemy(state, enemy, src) {
    if (!enemy.alive) return;
    enemy.alive = false;
    enemy.hp = 0;
    state.kills += 1;
    if (src && state.killsByType[src] != null) state.killsByType[src] += 1;
    addGold(state, enemy.gold, "kill");
    pushFx(state, { kind: "gold", x: enemy.x, y: enemy.y - 16, n: enemy.gold });
    pushFx(state, { kind: "kill", x: enemy.x, y: enemy.y, boss: enemy.boss, flying: enemy.flying });
  }

  function leakEnemy(state, enemy) {
    if (!enemy.alive) return;
    enemy.alive = false;
    state.leaks += 1;
    state.leakedLives += enemy.leak;
    state.lives -= enemy.leak;
    if (state.lives < 0) state.lives = 0;
    state.shake = Math.max(state.shake, enemy.boss ? 14 : 7);
    pushFx(state, { kind: "leak", x: enemy.x, y: enemy.y, n: enemy.leak, boss: enemy.boss });
    if (state.lives <= 0) {
      state.phase = "lost";
      state.banner = { text: "콩밭이 뚫렸어요!", t: 2.4 };
      pushFx(state, { kind: "lose" });
    }
  }

  function applySlow(enemy, amount, time) {
    if (amount <= 0) return;
    if (amount >= enemy.slow || enemy.slowT <= 0) {
      enemy.slow = amount;
      enemy.slowT = time;
    } else if (amount > enemy.slow * 0.85) {
      enemy.slowT = Math.max(enemy.slowT, time * 0.75);
    }
  }

  function applyBurn(enemy, dps, time) {
    if (dps <= 0) return;
    if (dps >= enemy.burn || enemy.burnT <= 0) {
      enemy.burn = dps;
      enemy.burnT = time;
    } else {
      enemy.burnT = Math.max(enemy.burnT, time * 0.5);
    }
  }

  function impact(state, shot, x, y) {
    var stage = stageById(state.stageId);
    var primary = shot.targetId ? findEnemy(state, shot.targetId) : null;
    var radius = shot.splash || 0;
    var hitAny = false;
    var i;
    if (radius > 0) {
      for (i = 0; i < state.enemies.length; i++) {
        var e = state.enemies[i];
        if (!e.alive || e.burrowed || e.flying) continue;
        var d = Math.hypot(e.x - x, e.y - y);
        if (d > radius) continue;
        var fall = d < 8 ? 1 : Math.max(0.48, 1 - d / radius);
        var amt = shot.dmg * fall;
        if (shot.slow) applySlow(e, shot.slow * (d < 8 ? 1 : 0.85), shot.slowTime);
        hurt(state, e, amt, shot.pierce || 0, shot.type, false);
        hitAny = true;
      }
    } else if (primary && primary.alive && !primary.burrowed) {
      var mul = primary.flying ? shot.airMul || 1 : shot.groundMul || 1;
      if (shot.slow) applySlow(primary, shot.slow, shot.slowTime);
      if (shot.burn) applyBurn(primary, shot.burn, shot.burnTime);
      hurt(state, primary, shot.dmg * mul, shot.pierce || 0, shot.type, false);
      hitAny = true;
    }
    shot.alive = false;
    pushFx(state, { kind: "hit", x: x, y: y, type: shot.type, big: radius > 0 || (primary && primary.boss) });
    if (!hitAny && primary && primary.burrowed) {
      pushFx(state, { kind: "miss", x: x, y: y });
    }
    stage = stage;
  }

  function pickTarget(state, tower) {
    var lv = levelRow(tower.type, tower.level);
    var air = hitsAir(tower.type, tower.level);
    var list = [];
    var i;
    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (!e.alive || e.burrowed) continue;
      if (e.flying && !air) continue;
      var d = Math.hypot(e.x - tower.x, e.y - tower.y);
      if (d <= lv.range) list.push({ e: e, d: d });
    }
    if (!list.length) return null;
    var best = list[0];
    for (i = 1; i < list.length; i++) {
      var cur = list[i];
      if (tower.priority === "strong") {
        if (cur.e.hp > best.e.hp || (cur.e.hp === best.e.hp && cur.e.dist > best.e.dist)) best = cur;
      } else if (tower.priority === "close") {
        if (cur.d < best.d) best = cur;
      } else {
        var cp = cur.e.pathLen ? cur.e.dist / cur.e.pathLen : 0;
        var bp = best.e.pathLen ? best.e.dist / best.e.pathLen : 0;
        if (cp > bp) best = cur;
      }
    }
    return best.e;
  }

  function fire(state, tower, target) {
    var lv = levelRow(tower.type, tower.level);
    var pellets = lv.pellets || 1;
    var p;
    tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
    for (p = 0; p < pellets; p++) {
      state.shots.push({
        id: state.nextId++,
        type: tower.type,
        x: tower.x + Math.cos(tower.angle) * 16,
        y: tower.y - 18 + Math.sin(tower.angle) * 8,
        targetId: target.id,
        aimX: target.x,
        aimY: target.y,
        dmg: lv.dmg,
        speed: lv.proj,
        splash: lv.splash || 0,
        burn: lv.burn || 0,
        burnTime: lv.burnTime || 0,
        slow: lv.slow || 0,
        slowTime: lv.slowTime || 0,
        airMul: lv.airMul || 1,
        groundMul: lv.groundMul || 1,
        pierce: lv.pierce || 0,
        life: 2.8,
        alive: true,
        level: tower.level,
      });
    }
    tower.cd = 1 / lv.rate;
    tower.recoil = 1;
    tower.targetId = target.id;
    pushFx(state, { kind: "shot", x: tower.x, y: tower.y, type: tower.type });
  }

  function micro(state, dt) {
    var stage = stageById(state.stageId);
    state.time += dt;
    if (state.banner) {
      state.banner.t -= dt;
      if (state.banner.t <= 0) state.banner = null;
    }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 16);

    if (state.prep && state.phase === "play") {
      state.prepLeft -= dt;
      if (state.prepLeft <= 0) beginWave(state);
    }

    if (state.waveInProgress && state.spawnQueue.length && state.phase === "play") {
      state.spawnCd -= dt;
      if (state.spawnCd <= 0) {
        var kind = state.spawnQueue.shift();
        spawnEnemy(state, kind);
        state.spawnCd = kind === "beetle" ? Math.max(state.spawnGap, 0.2) : state.spawnGap;
      }
    }

    var i;
    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (!e.alive) continue;
      if (e.burrowEvery) {
        e.burrowT -= dt;
        if (e.burrowed && e.burrowT <= 0) {
          e.burrowed = false;
          e.burrowT = e.burrowEvery;
        } else if (!e.burrowed && e.burrowT <= 0) {
          e.burrowed = true;
          e.burrowT = e.burrowDur;
        }
      }
      if (e.slowT > 0) {
        e.slowT -= dt;
        if (e.slowT <= 0) e.slow = 0;
      }
      var spd = e.speed * (1 - Math.min(0.72, e.slow || 0));
      e.dist += spd * dt;
      placeEnemy(stage, e);
      if (e.burnT > 0 && !e.burrowed) {
        e.burnT -= dt;
        e.burnAcc += dt;
        var silent = e.burnAcc < 0.28;
        hurt(state, e, e.burn * dt, e.burnPierce, "chili", silent);
        if (!silent) e.burnAcc = 0;
        if (e.burnT <= 0) e.burn = 0;
      }
      if (e.flash > 0) e.flash -= dt;
      if (e.alive && e.dist >= e.pathLen) leakEnemy(state, e);
    }

    if (state.phase !== "play") {
      cleanup(state);
      return;
    }

    for (i = 0; i < state.towers.length; i++) {
      var tower = state.towers[i];
      if (tower.recoil > 0) tower.recoil = Math.max(0, tower.recoil - dt * 4.2);
      if (tower.cd > 0) tower.cd -= dt;
      if (tower.cd <= 0) {
        var target = pickTarget(state, tower);
        if (target) fire(state, tower, target);
      }
    }

    for (i = 0; i < state.shots.length; i++) {
      var shot = state.shots[i];
      if (!shot.alive) continue;
      shot.life -= dt;
      var target = findEnemy(state, shot.targetId);
      var tx = shot.aimX;
      var ty = shot.aimY;
      var locked = target && target.alive && !target.burrowed;
      if (locked) {
        tx = target.x;
        ty = target.y - (target.flying ? 8 : 12);
        shot.aimX = tx;
        shot.aimY = ty;
      }
      var dx = tx - shot.x;
      var dy = ty - shot.y;
      var dist = Math.hypot(dx, dy) || 0.0001;
      var step = shot.speed * dt;
      if (!locked && shot.life < 2.45) {
        shot.alive = false;
        continue;
      }
      if (dist <= 14 || step >= dist) {
        impact(state, shot, tx, ty);
      } else {
        shot.x += (dx / dist) * step;
        shot.y += (dy / dist) * step;
        if (shot.life <= 0) shot.alive = false;
      }
    }

    cleanup(state);

    if (state.phase === "play") {
      markSpawned(state);
      var w;
      for (w = 1; w <= state.currentWave; w++) {
        if (!state.spawned[w] || state.paid[w]) continue;
        var still = false;
        var ei;
        for (ei = 0; ei < state.enemies.length; ei++) {
          if (state.enemies[ei].wave === w) still = true;
        }
        if (still) continue;
        state.paid[w] = true;
        state.wavesCleared += 1;
        var clearGold = CLEAR_BASE + w * CLEAR_PER;
        addGold(state, clearGold, "clear");
        pushFx(state, { kind: "clear", n: clearGold });
      }
      if (!state.spawnQueue.length && !state.enemies.length) {
        state.waveInProgress = false;
        if (state.nextWave >= waveCount(state.stageId) && state.wavesCleared >= waveCount(state.stageId)) {
          state.phase = "won";
          state.banner = { text: "클리어!", t: 2.5 };
          pushFx(state, { kind: "win" });
        } else if (state.nextWave < waveCount(state.stageId) && !state.prep) {
          state.prep = true;
          state.prepLeft = PREP;
        }
      }
    }

    state.sampleAcc += dt;
    if (state.sampleAcc >= 6) {
      state.sampleAcc = 0;
      state.goldCurve.push({ t: Math.round(state.time * 10) / 10, g: state.gold, lives: state.lives });
    }
  }

  function cleanup(state) {
    state.enemies = state.enemies.filter(function (e) { return e.alive; });
    state.shots = state.shots.filter(function (s) { return s.alive; });
  }

  function step(state, dt) {
    if (!state || state.paused || state.phase !== "play") return state;
    if (!(dt > 0)) return state;
    var scale = state.speed === 2 ? 2 : 1;
    var left = Math.min(dt, 0.5) * scale;
    var h = 1 / 30;
    var guard = 0;
    while (left > 1e-6 && state.phase === "play" && guard < 40) {
      var d = Math.min(h, left);
      micro(state, d);
      left -= d;
      guard += 1;
    }
    return state;
  }

  function starsOf(state) {
    if (!state || state.phase !== "won") return 0;
    if (state.lives >= 15) return 3;
    if (state.lives >= 8) return 2;
    return 1;
  }

  function metrics(state, opts) {
    opts = opts || {};
    var curve = state.goldCurve.slice();
    if (!curve.length || curve[curve.length - 1].t !== Math.round(state.time)) {
      curve.push({ t: Math.round(state.time * 10) / 10, g: state.gold, lives: state.lives });
    }
    var spent = state.spentByType;
    var totalSpent = state.goldSpent || 0;
    var share = {};
    TYPES.forEach(function (t) {
      share[t] = totalSpent ? spent[t] / totalSpent : 0;
    });
    return {
      stage: state.stageId,
      seed: state.seed,
      profile: opts.profile || "",
      result: state.phase === "won" ? "won" : state.phase === "lost" ? "lost" : "timeout",
      clear: state.phase === "won",
      stars: starsOf(state),
      lives: state.lives,
      waveReached: state.currentWave,
      wavesCleared: state.wavesCleared,
      waves: waveCount(state.stageId),
      time: Math.round(state.time * 10) / 10,
      gold: state.gold,
      goldEarned: state.goldEarned,
      goldSpent: state.goldSpent,
      earlyBonus: state.earlyBonus,
      clearBonus: state.clearBonus,
      leaks: state.leaks,
      leakedLives: state.leakedLives,
      kills: state.kills,
      placed: Object.assign({}, state.placed),
      spentByType: Object.assign({}, spent),
      share: share,
      upgrades: state.upgrades,
      sells: state.sells,
      dmg: Object.assign({}, state.dmg),
      goldCurve: curve,
      actions: state.actions.slice(0, 50),
    };
  }

  function logAction(state, kind, type) {
    if (state.actions.length >= 80) return;
    state.actions.push({ t: Math.round(state.time * 10) / 10, kind: kind, type: type });
  }

  function threat(state) {
    var flying = 0;
    var boss = false;
    var i;
    for (i = 0; i < state.enemies.length; i++) {
      if (state.enemies[i].flying) flying += 1;
      if (state.enemies[i].boss) boss = true;
    }
    for (i = 0; i < state.spawnQueue.length; i++) {
      if (state.spawnQueue[i] === "crow") flying += 1;
      if (state.spawnQueue[i] === "beetle") boss = true;
    }
    var up = summarize(waveDef(state.stageId, state.nextWave));
    flying += up.flying;
    if (up.boss) boss = true;
    var look2 = summarize(waveDef(state.stageId, state.nextWave + (state.prep ? 0 : 0)));
    return {
      flying: flying,
      boss: boss,
      soonBoss: boss || look2.boss || state.nextWave >= waveCount(state.stageId) - 2,
      wave: state.nextWave,
      upcoming: up,
    };
  }

  function haveCounts(state) {
    var c = { pea: 0, cannon: 0, chili: 0, ice: 0, sun: 0, peaL3: 0 };
    var i;
    for (i = 0; i < state.towers.length; i++) {
      c[state.towers[i].type] += 1;
      if (state.towers[i].type === "pea" && state.towers[i].level >= 3) c.peaL3 += 1;
    }
    return c;
  }

  function roleNeed(type, have, th) {
    if (type === "sun") {
      var want = th.flying >= 5 ? 2 : th.flying > 0 ? 1 : 0;
      if (want === 0) return 0.08;
      if (have < want) return 3.4;
      if (have === want && th.flying >= 7) return 0.85;
      return 0.05;
    }
    if (type === "ice") return have === 0 ? 3.1 : 0.08;
    if (type === "cannon") {
      if (have === 0) return 1.8;
      if (have === 1) return 1.28;
      if (have === 2) return 0.62;
      return 0.18;
    }
    if (type === "chili") {
      var need = th.boss ? 2 : th.soonBoss ? 1 : th.wave >= 8 ? 1 : 0;
      if (have < need) return 3.05;
      if (need > 0 && have === need && th.boss) return 0.7;
      return 0.08;
    }
    if (have === 0) return 1.25;
    if (have === 1) return 0.95;
    if (have === 2) return 0.48;
    return 0.14;
  }

  function reservedMap(state, th) {
    var stage = stageById(state.stageId);
    var have = haveCounts(state);
    var occ = {};
    var i;
    for (i = 0; i < state.towers.length; i++) occ[state.towers[i].padId] = true;
    var map = {};
    function take(type) {
      var best = null;
      var score = -1;
      var p;
      for (p = 0; p < stage.pads.length; p++) {
        var pad = stage.pads[p];
        if (occ[pad.id] || map[pad.id]) continue;
        if (pad.scores[type] > score) {
          score = pad.scores[type];
          best = pad;
        }
      }
      if (best && score > 0.15) map[best.id] = type;
    }
    if (have.sun < 1) take("sun");
    if (have.sun < 2 && th.flying >= 5) take("sun");
    if (have.ice < 1) take("ice");
    if (have.chili < 1 && (state.currentWave >= 2 || state.nextWave >= 3 || th.soonBoss)) take("chili");
    return map;
  }

  function bestPad(state, type, reserved) {
    var stage = stageById(state.stageId);
    var best = null;
    var score = -1;
    var i;
    for (i = 0; i < stage.pads.length; i++) {
      var pad = stage.pads[i];
      if (towerOnPad(state, pad.id)) continue;
      if (reserved[pad.id] && reserved[pad.id] !== type) continue;
      var s = pad.scores[type];
      if (s > score) {
        score = s;
        best = pad;
      }
    }
    return { pad: best, score: score };
  }

  function tryBuy(state, type) {
    var reserved = reservedMap(state, threat(state));
    var price = levelRow(type, 1).cost;
    if (state.gold < price) return "save";
    var spot = bestPad(state, type, reserved);
    if (!spot.pad || spot.score < 0.16) return "skip";
    var res = buy(state, spot.pad.id, type);
    return res.ok ? "did" : "skip";
  }

  function tryUpgrade(state, type, toLevel) {
    var tower = null;
    var i;
    for (i = 0; i < state.towers.length; i++) {
      var t = state.towers[i];
      if (t.type !== type || t.level >= toLevel) continue;
      if (!tower || t.level < tower.level) tower = t;
    }
    if (!tower) return "skip";
    var price = levelRow(type, tower.level + 1).cost;
    if (state.gold < price) return "save";
    var res = upgrade(state, tower.id);
    return res.ok ? "did" : "skip";
  }

  function maybeCall(state) {
    if (state.phase !== "play") return;
    var up = upcomingSummary(state);
    var have = haveCounts(state);
    if (up.flying > 0 && have.sun < 1) return;
    if (up.boss && have.chili < 1) return;
    if (state.lives < 8) return;
    if (state.prep && state.prepLeft > 0.28) {
      if (state.towers.length >= 2 || (state.towers.length >= 1 && state.currentWave > 0)) callWave(state);
      return;
    }
    if (state.waveInProgress && !state.spawnQueue.length && state.enemies.length > 0 && state.enemies.length <= 3 && state.lives >= 15 && state.towers.length >= 5 && !up.boss && up.flying === 0) {
      callWave(state);
    }
  }

  function goodThink(state) {
    var th = threat(state);
    var have = haveCounts(state);
    var total = waveCount(state.stageId);
    var needSun = th.flying > 0 || state.currentWave >= 4 || state.nextWave >= 4;
    var sunWant = th.flying >= 6 ? 2 : needSun ? 1 : 0;
    var chiliWant = state.currentWave >= 3 || state.nextWave >= 3 || th.soonBoss || th.boss ? 1 : 0;
    var critical = [];
    if (have.ice < 1) critical.push(["buy", "ice"]);
    if (have.sun < sunWant) critical.push(["buy", "sun"]);
    if (have.cannon < 1) critical.push(["buy", "cannon"]);
    if (have.pea < 1) critical.push(["buy", "pea"]);
    if (have.chili < chiliWant) critical.push(["buy", "chili"]);
    var i;
    for (i = 0; i < critical.length; i++) {
      var res = tryBuy(state, critical[i][1]);
      if (res === "did") {
        maybeCall(state);
        return;
      }
      if (res === "save") {
        maybeCall(state);
        return;
      }
    }
    var prog = [
      ["up", "sun", 2],
      ["up", "cannon", 2],
      ["up", "ice", 2],
      ["up", "chili", 2],
      ["up", "pea", 2],
      ["buy", "cannon"],
      ["buy", "pea"],
      ["buy", "sun"],
      ["up", "sun", 3],
      ["up", "cannon", 3],
      ["up", "chili", 3],
      ["up", "pea", 3],
      ["buy", "chili"],
      ["buy", "cannon"],
      ["up", "ice", 3],
      ["buy", "pea"],
    ];
    for (i = 0; i < prog.length; i++) {
      var step = prog[i];
      if (step[0] === "buy") {
        var lim = step[1] === "sun" ? 2 : step[1] === "cannon" ? 3 : step[1] === "chili" ? 2 : step[1] === "pea" ? 3 : 1;
        if (have[step[1]] >= lim) continue;
        if (step[1] === "sun" && !(th.flying > 0 || state.currentWave >= 5)) continue;
        if (step[1] === "chili" && !(th.boss || th.soonBoss || state.currentWave >= total - 3)) continue;
      }
      var got = step[0] === "buy" ? tryBuy(state, step[1]) : tryUpgrade(state, step[1], step[2]);
      if (got === "did") break;
      if (got === "save" && step[2] !== 3) {
        var price = step[0] === "buy" ? levelRow(step[1], 1).cost : 0;
        if (step[0] === "up") {
          var tw = null;
          var k;
          for (k = 0; k < state.towers.length; k++) {
            if (state.towers[k].type === step[1] && state.towers[k].level < step[2]) tw = state.towers[k];
          }
          price = tw ? levelRow(step[1], tw.level + 1).cost : 0;
        }
        if (price && price - state.gold <= 70) break;
      }
    }
    maybeCall(state);
  }

  function lazyThink(state) {
    if (state.towers.length >= 3) return;
    if (state.gold < levelRow("pea", 1).cost) return;
    var stage = stageById(state.stageId);
    var i;
    for (i = 0; i < stage.pads.length; i++) {
      if (!towerOnPad(state, stage.pads[i].id)) {
        buy(state, stage.pads[i].id, "pea");
        return;
      }
    }
  }

  function randomThink(bot, state) {
    var rng = bot.rng;
    var roll = rng();
    var stage = stageById(state.stageId);
    var empty = [];
    var i;
    for (i = 0; i < stage.pads.length; i++) {
      if (!towerOnPad(state, stage.pads[i].id)) empty.push(stage.pads[i]);
    }
    if (roll < 0.5 && empty.length) {
      var type = TYPES[Math.floor(rng() * TYPES.length)];
      var pad = empty[Math.floor(rng() * empty.length)];
      if (state.gold >= levelRow(type, 1).cost) buy(state, pad.id, type);
    } else if (roll < 0.68 && state.towers.length) {
      var tower = state.towers[Math.floor(rng() * state.towers.length)];
      if (rng() < 0.55) upgrade(state, tower.id);
      else setPriority(state, tower.id, PRIO[Math.floor(rng() * PRIO.length)]);
    } else if (roll < 0.8 && state.towers.length) {
      var victim = state.towers[Math.floor(rng() * state.towers.length)];
      sell(state, victim.id);
    } else if (state.prep && rng() < 0.7) {
      callWave(state);
    }
  }

  function createBot(profile, seed) {
    return {
      profile: profile || "good",
      acc: 0,
      interval: profile === "lazy" ? 0.9 : profile === "random" ? 0.65 : 0.32,
      rng: mulberry32(((seed || 1) ^ 0x9e3779b9) >>> 0),
    };
  }

  function botAct(bot, state, dt) {
    if (!bot || state.phase !== "play") return;
    bot.acc += dt;
    if (bot.acc < bot.interval) return;
    bot.acc = 0;
    if (bot.profile === "lazy") lazyThink(state);
    else if (bot.profile === "random") randomThink(bot, state);
    else goodThink(state);
  }

  function runBot(opts) {
    opts = opts || {};
    var state = create(opts.stage || 1, opts.seed || 1, { headless: true });
    var bot = createBot(opts.profile || "good", opts.seed || 1);
    var dt = 1 / 20;
    var guard = 0;
    var limit = opts.limit || 22000;
    while (state.phase === "play" && guard < limit) {
      botAct(bot, state, dt);
      step(state, dt);
      guard += 1;
    }
    var row = metrics(state, opts);
    row.steps = guard;
    if (guard >= limit && state.phase === "play") row.result = "timeout";
    return row;
  }

  function debugSpawn(state, kind, dist) {
    spawnEnemy(state, kind);
    var e = state.enemies[state.enemies.length - 1];
    e.dist = dist;
    placeEnemy(stageById(state.stageId), e);
    return e.id;
  }

  function validate() {
    var problems = [];
    STAGES.forEach(function (stage) {
      var i;
      var j;
      for (i = 0; i < stage.pads.length; i++) {
        var pad = stage.pads[i];
        var d = distToPoly(stage.ground, pad.x, pad.y);
        if (d < PATH_CLEAR) problems.push("stage " + stage.id + " pad " + pad.id + " on path " + d.toFixed(1));
        if (!padLegalXY(stage, pad.x, pad.y)) problems.push("stage " + stage.id + " pad " + pad.id + " illegal");
        for (j = i + 1; j < stage.pads.length; j++) {
          var o = stage.pads[j];
          var gap = Math.hypot(pad.x - o.x, pad.y - o.y);
          if (gap < PAD_GAP) problems.push("stage " + stage.id + " pads " + pad.id + "," + o.id + " gap " + gap.toFixed(1));
        }
      }
      if (stage.sky.len > stage.ground.len * 0.92) {
        problems.push("stage " + stage.id + " air path not shorter");
      }
    });
    var s1 = create(1, 1, { headless: true });
    var g0 = s1.gold;
    var bought = buy(s1, 0, "pea");
    if (!bought.ok) problems.push("buy failed");
    var sold = sell(s1, bought.id);
    if (!(s1.gold < g0)) problems.push("sell profit " + g0 + " -> " + s1.gold);
    if (!(sold.refund < sold.spent)) problems.push("refund >= spent");
    var up = buy(s1, 1, "cannon");
    upgrade(s1, up.id);
    var before = s1.gold;
    var tower = findTower(s1, up.id);
    var spent = tower.spent;
    var back = sell(s1, up.id);
    if (back.refund >= spent) problems.push("upgrade sell profit");
    if (s1.gold >= before + spent) problems.push("sell loop profit");
    setPaused(s1, true);
    var frozen = s1.gold;
    step(s1, 5);
    if (s1.gold !== frozen) problems.push("pause minted gold");
    setPaused(s1, false);
    var a = create(1, 3, { headless: true });
    var b = create(1, 3, { headless: true });
    setSpeed(b, 2);
    var n;
    for (n = 0; n < 80; n++) step(a, 0.05);
    for (n = 0; n < 80; n++) step(b, 0.05);
    var c = create(1, 3, { headless: true });
    for (n = 0; n < 160; n++) step(c, 0.05);
    if (b.gold !== c.gold || b.kills !== c.kills || b.lives !== c.lives) {
      problems.push("speed desync gold " + b.gold + " vs " + c.gold);
    }
    if (a.gold === b.gold && a.time === b.time) problems.push("speed did nothing");
    var leakState = create(1, 1, { headless: true });
    leakState.prep = false;
    leakState.waveInProgress = true;
    leakState.currentWave = 1;
    leakState.nextWave = 1;
    var eid = debugSpawn(leakState, "crow", stageById(1).sky.len - 4);
    var livesBefore = leakState.lives;
    step(leakState, 0.4);
    if (leakState.lives >= livesBefore) problems.push("large step skipped leak");
    if (findEnemy(leakState, eid)) problems.push("leaked enemy remained");
    var mid = create(2, 2, { headless: true });
    mid.prep = false;
    mid.waveInProgress = true;
    debugSpawn(mid, "aphid", 40);
    var count = mid.enemies.length;
    callWave(mid);
    if (mid.enemies.length < count) problems.push("callWave deleted enemies");
    var pathPoint = pointAt(stageById(1).ground, stageById(1).ground.len * 0.4);
    if (padLegalXY(stageById(1), pathPoint.x, pathPoint.y)) problems.push("path point legal");
    if (buy(create(1, 1, { headless: true }), 999, "pea").ok) problems.push("fake pad bought");
    return { ok: problems.length === 0, problems: problems, pathLens: STAGES.map(function (s) { return { id: s.id, ground: Math.round(s.ground.len), air: Math.round(s.sky.len) }; }) };
  }

  prepareStages();

  var api = {
    WORLD_W: WORLD_W,
    WORLD_H: WORLD_H,
    PATH_CLEAR: PATH_CLEAR,
    PREP: PREP,
    TYPES: TYPES,
    PRIO: PRIO,
    TOWERS: TOWERS,
    ENEMIES: ENEMIES,
    STAGES: STAGES,
    WAVES: WAVES,
    create: create,
    step: step,
    metrics: metrics,
    starsOf: starsOf,
    buy: buy,
    upgrade: upgrade,
    sell: sell,
    refundFor: refundFor,
    setPriority: setPriority,
    cyclePriority: cyclePriority,
    setSpeed: setSpeed,
    setPaused: setPaused,
    callWave: callWave,
    peekBonus: peekBonus,
    preview: preview,
    upcoming: upcomingSummary,
    padLegalXY: padLegalXY,
    distToPath: function (stageId, x, y) { return distToPoly(stageById(stageId).ground, x, y); },
    pointOnPath: function (stageId, dist, air) {
      var stage = stageById(stageId);
      return pointAt(air ? stage.sky : stage.ground, dist);
    },
    waveCount: waveCount,
    waveDef: waveDef,
    summarize: summarize,
    levelRow: levelRow,
    hitsAir: hitsAir,
    createBot: createBot,
    botAct: botAct,
    runBot: runBot,
    debugSpawn: debugSpawn,
    validate: validate,
    priorityLabel: function (p) {
      if (p === "strong") return "강한";
      if (p === "close") return "가까운";
      return "선두";
    },
  };

  root.BeanDefenseSim = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
