#!/usr/bin/env node
// 눈으로 보기 — dist/ 를 정적 서버로 띄워 375·1280 폭 전체 스크린샷을 doc/shots/ 에 남긴다(표준골격 ⑥).
//   node tools/shots.mjs [/chaeck/ ...]   (기본: site.json fixed_paths 전부)
// 브라우저는 채크 저장소의 playwright + ~/.cache/chaeck/browserlibs(sudo 없이 추출한 시스템 라이브러리)를 빌려 쓴다.
import { existsSync, mkdirSync, readFileSync, createReadStream, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "doc/shots");
const site = JSON.parse(readFileSync(join(ROOT, "data/site.json"), "utf8"));
const paths = process.argv.slice(2).length ? process.argv.slice(2) : site.fixed_paths;
if (!existsSync(DIST)) { console.log("⬜ dist/ 가 없다 — 먼저 build"); process.exit(2); }
mkdirSync(OUT, { recursive: true });

const LIBDIR = `${homedir()}/.cache/chaeck/browserlibs`;
if (existsSync(LIBDIR)) process.env.LD_LIBRARY_PATH = `${LIBDIR}:${process.env.LD_LIBRARY_PATH || ""}`;
const require = createRequire("/mnt/d/App/chaeck/package.json");
const { chromium } = require("playwright");

const MIME = { ".html": "text/html; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".css": "text/css", ".js": "text/javascript; charset=utf-8", ".mp4": "video/mp4", ".webp": "image/webp" };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = join(DIST, p);
  if (!existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" });
  createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const widthFail = []; // 폰·PC 폭 넘침(IL-067)
const ext = []; // 외부 호스트 요청 — 0 이어야 한다(절대규칙 2 · 눈이 아니라 네트워크로 잰다)
try {
  for (const p of paths) {
    for (const [label, vp] of [["375", { width: 375, height: 812 }], ["1280", { width: 1280, height: 800 }]]) {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on("request", (rq) => { const u = new URL(rq.url()); if (u.origin !== base) ext.push(rq.url()); });
      await page.goto(base + p, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      // loading="lazy" 이미지·①트리거형 움직임([data-in])은 스크롤해야 뜬다 — 끝까지 내려갔다 올라온 뒤 찍는다(안 그러면 빈 액자·빈 층이 「버그」로 보인다)
      // ⚠️ 사이트가 scroll-behavior:smooth 라 scrollTo(0,y) 는 애니메이션이 되어 120ms 안에 못 간다(9/20 실측: 3600 요청 → 1085px 이동) → behavior:"instant"
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 160)); } await new Promise((r) => setTimeout(r, 900)); window.scrollTo({ top: 0, behavior: "instant" }); });
      await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(400);
      // fullPage 캡처는 sticky 헤더를 엉뚱한 자리에 그린다(Playwright 특성) — 찍을 때만 고정 해제(사이트 코드는 그대로)
      await page.evaluate(() => { const h = document.querySelector("header.top"); if (h) h.style.position = "static"; const st = document.createElement("style"); st.id = "rv-off"; st.textContent = ".rv{animation:none!important;opacity:1!important;transform:none!important}"; document.head.appendChild(st); });
      // 폭 검사(IL-067 · 2026-12-08) — ①문서가 화면보다 넓나(clientWidth 와 비교 · 폰 모드 innerWidth 는 내용 따라 늘어 못 잡는다)
      // ②화면 밖으로 나간 요소 중 「가로 스크롤·잘림 상자 안에 갇힌 것」(의도한 가로 무대·흐르는 글자 띠)을 뺀 나머지
      const wide = await page.evaluate(() => {
        const W = document.documentElement.clientWidth, out = [];
        if (document.documentElement.scrollWidth > W) out.push(`문서 폭 ${document.documentElement.scrollWidth} > 화면 ${W}`);
        for (const e of document.querySelectorAll("body *")) {
          const r = e.getBoundingClientRect();
          if (!r.width || r.right <= W + 1 || getComputedStyle(e).position === "fixed") continue;
          let boxed = false;
          for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
            const ox = getComputedStyle(a).overflowX;
            if (ox !== "visible" && a.getBoundingClientRect().right <= W + 1) { boxed = true; break; }
          }
          if (!boxed) out.push(`${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : ""} 오른쪽 ${Math.round(r.right)}`);
          if (out.length >= 4) break;
        }
        return out;
      });
      if (wide.length) { widthFail.push(`${p} @${label}: ${wide.join(" · ")}`); }
      // 스크롤 연동 페이드(animation-timeline: view()) — 화면 안에 다 들어온 요소는 다 보여야 한다(12/08 폰 제보 「안뜸」 · /chaeck/ 하지 않는 것)
      //   이름 붙은 타임라인(--hs·--duo 고정 무대 스크러빙)은 일부러 반쯤 보이는 장면이라 뺀다 · 화면보다 큰 요소는 위를 맞춘다
      const faded = await page.evaluate(async () => {
        const out = [], els = [...document.querySelectorAll("body *")].filter((e) => /view\(/.test(getComputedStyle(e).animationTimeline || ""));
        for (const e of els) {
          const r = e.getBoundingClientRect();
          window.scrollBy({ top: r.height <= innerHeight ? r.bottom - innerHeight + 2 : r.top, behavior: "instant" });
          await new Promise((ok) => setTimeout(ok, 220));
          const o = +getComputedStyle(e).opacity;
          if (o < 0.97) out.push(`${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/)[0] : ""} 불투명도 ${o.toFixed(2)}`);
        }
        window.scrollTo({ top: 0, behavior: "instant" });
        return out;
      });
      if (faded.length) widthFail.push(`${p} @${label}: 화면 안인데 흐림 — ${faded.slice(0, 4).join(" · ")}`);
      const file = join(OUT, `${p.replace(/\//g, "_").replace(/^_|_$/g, "") || "home"}-${label}.png`);
      // scroll-linked fades (animation-timeline: view()) sit at opacity 0 while off-screen; a fullPage capture is taken at scroll 0,
      // so blocks below the fold came out blank (12/08 home card). Capture in reduced-motion = every block in its end state.
      await page.emulateMedia({ reducedMotion: "reduce" }); await page.waitForTimeout(300);
      await page.screenshot({ path: file, fullPage: true });
      console.log(`📸 ${p} @${label} → doc/shots/${file.split("/").pop()}`);
      await ctx.close();
    }
  }
} finally { await browser.close(); server.close(); }
if (widthFail.length) { console.log(`❌ 화면 검사 ${widthFail.length}건(가로 넘침 · 화면 안인데 흐림):`); widthFail.forEach((w) => console.log("   - " + w)); }
else console.log("✅ 가로 넘침 0건(375·1280 · 가로 스크롤 상자 안은 뺌) · 스크롤 연동 페이드 = 화면 안이면 다 보임");
if (ext.length) { console.log(`❌ 외부 호스트 요청 ${ext.length}건:`); ext.forEach((u) => console.log("   - " + u)); process.exit(1); }
console.log("✅ 외부 호스트 요청 0건(네트워크 탭 기준)");
if (widthFail.length) process.exit(1);
