/* Headless balance + layout tests for 콩밭 디펜스.
   Run: node tests/playtest-bean-defense.mjs
   Bots run in the sim (Node vm). Menu overlap and screenshots use Playwright. */
import http from "http";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import vm from "vm";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ART = "/opt/cursor/artifacts";
const CHROME = "/usr/local/bin/google-chrome";
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

const ctx = { console, Math };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "games/bean-defense/sim.js"), "utf8"), ctx);
const Sim = ctx.BeanDefenseSim;

function avg(rows, key) {
  return rows.reduce((s, r) => s + r[key], 0) / (rows.length || 1);
}

function shareBlock(rows) {
  const gold = {};
  const dmg = {};
  const placed = {};
  const totalDmg = rows.reduce((s, r) => s + Sim.TYPES.reduce((a, t) => a + r.dmg[t], 0), 0) || 1;
  Sim.TYPES.forEach((t) => {
    gold[t] = +(rows.reduce((s, r) => s + r.share[t], 0) / rows.length).toFixed(3);
    dmg[t] = +((rows.reduce((s, r) => s + r.dmg[t], 0)) / totalDmg).toFixed(3);
    placed[t] = +(rows.reduce((s, r) => s + r.placed[t], 0) / rows.length).toFixed(2);
  });
  return { gold, dmg, placed };
}

function curvePoints(rows) {
  const buckets = [0, 60, 120, 180, 240];
  return buckets.map((t) => {
    const vals = rows.map((r) => {
      let g = r.goldCurve[0] ? r.goldCurve[0].g : 0;
      r.goldCurve.forEach((p) => { if (p.t <= t) g = p.g; });
      return g;
    });
    return { t, gold: Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) };
  });
}

function startServer() {
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
  };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = url === "/" ? "/index.html" : url;
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function overlap(a, b) {
  if (!a || !b || a.width < 2 || b.width < 2 || a.height < 2 || b.height < 2) return false;
  return a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2;
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-500)))));
  });
}

async function launch() {
  return chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
  });
}

async function menuBoxes(page) {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll("#sheet.open .menu-btn")].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, text: el.innerText.slice(0, 12) };
    });
    const view = document.querySelector("#view").getBoundingClientRect();
    return {
      buttons,
      view: { left: view.left, right: view.right, top: view.top, bottom: view.bottom, width: view.width, height: view.height },
    };
  });
}

function assertMenu(label, boxes, failures) {
  if (boxes.buttons.length < 4) failures.push(label + " menu buttons " + boxes.buttons.length);
  for (let i = 0; i < boxes.buttons.length; i++) {
    const a = boxes.buttons[i];
    if (a.width < 40 || a.height < 44) failures.push(label + " small button " + a.text);
    if (overlap(a, boxes.view)) failures.push(label + " button overlaps field " + a.text);
    for (let j = i + 1; j < boxes.buttons.length; j++) {
      if (overlap(a, boxes.buttons[j])) failures.push(label + " buttons overlap " + a.text + " / " + boxes.buttons[j].text);
    }
  }
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const failures = [];
  const rules = Sim.validate();
  console.log("rules", JSON.stringify(rules));
  if (!rules.ok) failures.push("rules " + rules.problems.join("; "));

  const table = {};
  console.time("bots");
  for (const profile of ["good", "lazy", "random"]) {
    table[profile] = {};
    for (const stage of [1, 2, 3]) {
      const rows = SEEDS.map((seed) => Sim.runBot({ stage, profile, seed }));
      table[profile][stage] = rows;
    }
  }
  console.timeEnd("bots");

  console.log("\n| profile | stage | clear | stars | lives | avgL | avgTime | wave | leaks |");
  for (const profile of ["good", "lazy", "random"]) {
    for (const stage of [1, 2, 3]) {
      const rows = table[profile][stage];
      const wins = rows.filter((r) => r.clear);
      const time = wins.length ? Math.round(avg(wins, "time")) : "-";
      console.log(
        `| ${profile} | ${stage} | ${wins.length}/${rows.length} | ${rows.map((r) => r.stars).join("")} | ${rows.map((r) => r.lives).join(",")} | ${(wins.length ? avg(wins, "lives") : avg(rows, "lives")).toFixed(1)} | ${time} | ${Math.min(...rows.map((r) => r.waveReached))}-${Math.max(...rows.map((r) => r.waveReached))} | ${avg(rows, "leakedLives").toFixed(1)} |`
      );
      const use = shareBlock(rows);
      console.log("  placed", JSON.stringify(use.placed));
      console.log("  gold  ", JSON.stringify(use.gold));
      console.log("  dmg   ", JSON.stringify(use.dmg));
      console.log("  curve ", JSON.stringify(curvePoints(rows)));
    }
  }

  for (const stage of [1, 2, 3]) {
    const rows = table.good[stage];
    if (rows.some((r) => !r.clear)) failures.push("good stage " + stage + " did not all clear");
    const twos = rows.filter((r) => r.stars >= 2).length;
    if (twos < 6) failures.push("good stage " + stage + " mostly under 2 stars " + rows.map((r) => r.stars).join(""));
    const use = shareBlock(rows);
    Sim.TYPES.forEach((t) => {
      if (use.placed[t] < 0.9) failures.push("good stage " + stage + " skipped " + t);
      if (use.gold[t] > 0.46) failures.push("good stage " + stage + " gold dominated by " + t + " " + use.gold[t]);
    });
    const top = Math.max(...Sim.TYPES.map((t) => use.dmg[t]));
    if (top > 0.52) failures.push("good stage " + stage + " damage dominated " + top);
  }
  const s1 = avg(table.good[1].filter((r) => r.clear), "lives");
  const s3 = avg(table.good[3].filter((r) => r.clear), "lives");
  if (!(s1 > s3)) failures.push("stage 1 lives " + s1.toFixed(1) + " not above stage 3 " + s3.toFixed(1));
  if (s3 < 6) failures.push("stage 3 too punishing " + s3.toFixed(1));
  for (const stage of [2, 3]) {
    if (table.lazy[stage].some((r) => r.clear)) failures.push("lazy cleared stage " + stage);
  }
  const randomClears = [1, 2, 3].reduce((s, stage) => s + table.random[stage].filter((r) => r.clear).length, 0);
  if (randomClears > 4) failures.push("random cleared " + randomClears);

  const server = await startServer();
  const port = server.address().port;
  const base = "http://127.0.0.1:" + port;
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/games/bean-defense/index.html", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(ART, "bean-defense-title.png") });
    await page.evaluate(() => BeanDefense.showStages());
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(ART, "bean-defense-stages.png") });

    await page.evaluate(() => BeanDefense.startStage(1, 2));
    await page.evaluate(() => BeanDefense.fastTo({ wave: 6, minEnemies: 3 }));
    await page.screenshot({ path: path.join(ART, "bean-defense-stage1-combat.png") });

    await page.evaluate(() => BeanDefense.startStage(2, 2));
    await page.evaluate(() => BeanDefense.fastTo({ wave: 6, minEnemies: 3 }));
    await page.screenshot({ path: path.join(ART, "bean-defense-stage2-combat.png") });

    await page.evaluate(() => BeanDefense.startStage(3, 3));
    await page.evaluate(() => BeanDefense.fastTo({ wave: 6, minEnemies: 3 }));
    await page.screenshot({ path: path.join(ART, "bean-defense-stage3-combat.png") });
    await page.evaluate(() => BeanDefense.fastTo({ boss: true, keepBanner: true, visible: true }));
    await page.waitForTimeout(180);
    await page.screenshot({ path: path.join(ART, "bean-defense-boss.png") });

    await page.evaluate(() => {
      BeanDefense.startStage(1, 4);
      BeanDefense.fastTo({ wave: 4, minEnemies: 2 });
      const tower = BeanDefense.getState().towers[0];
      BeanDefense.openPad(tower.padId);
    });
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(ART, "bean-defense-upgrade.png") });

    const after = await page.evaluate(() => {
      BeanDefense.startStage(1, 9);
      const before = BeanDefense.getState().gold;
      BeanDefense.openPad(1);
      const btn = document.querySelector("#sheet .menu-btn[data-type='pea']");
      if (!btn) return { missing: document.getElementById("sheet").className };
      btn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      btn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      const st = BeanDefense.getState();
      return { before, towers: st.towers.length, gold: st.gold, types: st.towers.map((t) => t.type) };
    });
    if (after.missing) failures.push("pea button missing " + after.missing);
    if (after.towers !== 1 || !after.types || after.types[0] !== "pea") failures.push("double buy " + JSON.stringify(after));
    if (!(after.gold < after.before)) failures.push("buy did not spend");

    await page.evaluate(() => BeanDefense.runBot({ stage: 1, profile: "good", seed: 1, present: true }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(ART, "bean-defense-result.png") });
    if (errors.length) failures.push("page errors " + errors.join(" | "));

    for (const spec of [
      { name: "portrait", viewport: { width: 390, height: 844 } },
      { name: "landscape", viewport: { width: 844, height: 390 } },
    ]) {
      const mob = await browser.newPage({ viewport: spec.viewport, isMobile: true, hasTouch: true });
      mob.on("pageerror", (e) => errors.push(spec.name + " " + e.message));
      await mob.goto(base + "/games/bean-defense/index.html", { waitUntil: "domcontentloaded" });
      await mob.evaluate(() => document.fonts.ready);
      await mob.evaluate(() => {
        BeanDefense.startStage(1, 5);
        BeanDefense.openPad(0);
      });
      await mob.waitForTimeout(200);
      const boxes = await menuBoxes(mob);
      assertMenu(spec.name, boxes, failures);
      if (spec.name === "portrait") {
        await mob.screenshot({ path: path.join(ART, "bean-defense-mobile-portrait.png") });
      }
      await mob.close();
    }

    const videoDir = "/tmp/bean-defense-video";
    fs.rmSync(videoDir, { recursive: true, force: true });
    fs.mkdirSync(videoDir, { recursive: true });
    const vctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
    });
    const vp = await vctx.newPage();
    await vp.goto(base + "/games/bean-defense/index.html", { waitUntil: "domcontentloaded" });
    await vp.evaluate(() => document.fonts.ready);
    await vp.evaluate(() => {
      BeanDefense.startStage(1, 2);
      BeanDefense.getState().speed = 2;
    });
    await vp.evaluate(() => BeanDefense.watchBot({ seconds: 18, speed: 2, profile: "good" }));
    await vp.evaluate(() => BeanDefense.fastTo({ boss: true, keepBanner: true, visible: true }));
    await vp.evaluate(() => BeanDefense.watchBot({ seconds: 16, speed: 2, profile: "good" }));
    const video = vp.video();
    await vctx.close();
    const webm = await video.path();
    const mp4 = path.join(ART, "bean-defense-gameplay.mp4");
    await ffmpeg(["-y", "-i", webm, "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-crf", "30", "-preset", "veryfast", mp4]);
    const size = fs.statSync(mp4).size;
    console.log("video", mp4, Math.round(size / 1024) + "KB");
    if (size > 9 * 1024 * 1024) failures.push("video too large " + size);
    if (size < 80 * 1024) failures.push("video too small " + size);
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.error("FAILURES");
    failures.forEach((f) => console.error(" - " + f));
    process.exitCode = 1;
  } else {
    console.log("PLAYTEST OK");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
