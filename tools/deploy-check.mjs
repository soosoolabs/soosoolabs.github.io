#!/usr/bin/env node
// 배포 확인 — API 가 아니라 **배포된 사이트에 박힌 커밋 해시**를 읽는다(chaeck 의 deploy:check 와 같은 원리).
//   node tools/deploy-check.mjs
// 상태는 셋이다: ✅ 최신 코드가 나간다 / ❌ 다른 코드가 나간다 / ⬜ 확인 못 함(접속 실패 등)
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkW3 } from "./robots-w3.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = JSON.parse(readFileSync(join(ROOT, "data/site.json"), "utf8"));
const head = execSync("git rev-parse --short=12 HEAD", { cwd: ROOT }).toString().trim();

async function probe(url, opts = {}) {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000), ...opts });
    const text = res.status < 300 ? await res.text() : "";
    return { ok: true, status: res.status, location: res.headers.get("location"), text };
  } catch (e) { return { ok: false, error: e.message }; }
}

let exit = 0;
const say = (icon, msg) => console.log(`${icon} ${msg}`);

// 1) 정본 주소 — 최신 커밋인가
for (const u of site.urls.check) {
  const r = await probe(u);
  if (!r.ok) { say("⬜", `${u} — 확인 못 함 (${r.error})`); exit = exit || 2; continue; }
  if (r.status !== 200) { say("❌", `${u} — HTTP ${r.status}`); exit = 1; continue; }
  const m = r.text.match(/<meta name="build" content="([0-9a-f]{12})(-dirty)? /);
  if (!m) { say("❌", `${u} — build 메타가 없다 (다른 서버가 응답 중?)`); exit = 1; continue; }
  if (m[1] === head) say("✅", `${u} — build ${m[1]}${m[2] || ""} = HEAD`);
  else { say("❌", `${u} — build ${m[1]}${m[2] || ""} ≠ HEAD ${head}`); exit = 1; }
}
// 2) 옛 주소 → 정본으로 넘어가나 (리다이렉트 또는 meta refresh)
for (const [from, to] of Object.entries(site.urls.redirects)) {
  const r = await probe(from);
  if (!r.ok) { say("⬜", `${from} — 확인 못 함 (${r.error})`); exit = exit || 2; continue; }
  const viaHeader = r.status >= 300 && r.status < 400 && (r.location || "").startsWith(to);
  const viaMeta = r.status === 200 && new RegExp(`http-equiv="refresh"[^>]*url=${to.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(r.text);
  if (viaHeader || viaMeta) say("✅", `${from} → ${to} (${viaHeader ? "HTTP " + r.status : "meta refresh"})`);
  else { say("❌", `${from} — ${to} 로 안 넘어간다 (HTTP ${r.status}${r.location ? " → " + r.location : ""})`); exit = 1; }
}
// 3) W3 — 배포된 robots.txt(Cloudflare 자동분 + 우리 파일)에서 AI 검색 로봇은 열리고 학습 로봇은 닫혔나(IL-040)
//    Cloudflare 가 우리 모르게 막는 목록을 바꿀 수 있어서 실물에 대고 본다 · ⚠️ 방화벽 차단(403)은 여기서 안 보인다
{
  const u = `https://${site.domain}/robots.txt`, r = await probe(u);
  if (!r.ok || r.status !== 200) { say("⬜", `${u} — 확인 못 함 (${r.ok ? "HTTP " + r.status : r.error})`); exit = exit || 2; }
  else {
    const w = checkW3(r.text);
    if (w.ok) say("✅", `${u} — W3 검색 로봇 열림 · 학습 로봇(GPTBot·ClaudeBot·CCBot) 닫힘`);
    else { say("❌", `${u} — W3 ${w.searchBlocked.length ? "검색 로봇 막힘: " + w.searchBlocked.join(",") : ""}${w.searchBlocked.length && w.trainOpen.length ? " · " : ""}${w.trainOpen.length ? "학습 로봇 안 막힘: " + w.trainOpen.join(",") : ""}`); exit = 1; }
  }
}
// 4) 외부 요청 0 — Cloudflare 가 **브라우저 요청에만** 응답 HTML 에 스크립트를 끼워 넣는다(방문 통계 자동 삽입 · 10/30 실측).
//    dist/ 에는 없어 검수기 D 가 못 본다 → 브라우저처럼 받아서 외부 script src 를 센다. CSP 가 막으면 ⚠️(전송 0), 아니면 ❌
{
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
  for (const u of site.urls.check) {
    const r = await probe(u, { headers: { "user-agent": UA, accept: "text/html" } });
    if (!r.ok || r.status !== 200) { say("⬜", `${u} — 외부 스크립트 확인 못 함 (${r.ok ? "HTTP " + r.status : r.error})`); exit = exit || 2; continue; }
    const ext = [...r.text.matchAll(/<script[^>]*\ssrc="(https?:\/\/[^"]+)"/g)].map((m) => new URL(m[1]).host).filter((h) => h !== site.domain);
    if (!ext.length) { say("✅", `${u} — 브라우저 응답에 외부 스크립트 0`); continue; }
    const res = await fetch(u, { method: "HEAD", headers: { "user-agent": UA } }).catch(() => null);
    const csp = res?.headers.get("content-security-policy") || "";
    if (/script-src 'self'(;|$)/.test(csp)) say("⚠️", `${u} — Cloudflare 가 끼운 외부 스크립트 ${[...new Set(ext)].join(",")} · CSP script-src 'self' 가 막아 전송 0 (대시보드에서 끄는 것이 정답)`);
    else { say("❌", `${u} — 외부 스크립트 ${[...new Set(ext)].join(",")} 가 실행될 수 있다(CSP 가 안 막음)`); exit = 1; }
  }
}
// 4-2) 보안 헤더(2026-12-09 사장님 「보안도 체크되는지」·「HSTS 켜」) — deploy/_headers 가 실물에 그대로 붙었나 · 하나라도 빠지거나 값이 다르면 ❌
//    HSTS 는 하위 도메인 제외(chaeck.soosoo.kr 등은 각자) · preload 없음 — 한 번 켜면 브라우저가 max-age 동안 기억해 되돌리기 어렵다
{
  const want = {}, raw = readFileSync(join(ROOT, "deploy/_headers"), "utf8");
  for (const m of raw.matchAll(/^\s+([A-Za-z-]+):\s*(.+?)\s*$/gm)) want[m[1].toLowerCase()] = m[2];
  for (const u of [...site.urls.check, `https://${site.domain}/chaeck/pricing/`]) {
    const res = await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(15000) }).catch((e) => ({ err: e.message }));
    if (res.err || !res.headers) { say("⬜", `${u} — 보안 헤더 확인 못 함 (${res.err})`); exit = exit || 2; continue; }
    const bad = Object.entries(want).filter(([k, v]) => res.headers.get(k) !== v).map(([k]) => k);
    if (!bad.length) say("✅", `${u} — 보안 헤더 ${Object.keys(want).length}개 그대로(HSTS 포함)`);
    else { say("❌", `${u} — 보안 헤더 빠짐·다름: ${bad.join(", ")}`); exit = 1; }
  }
}
// 5) 검색 로봇 방화벽 차단(IL-050 Q2 · 2026-12-08) — robots.txt(3번)는 열려 있어도 Cloudflare 방화벽이 403 으로 막을 수 있다
//    (10/4~10/30 Googlebot 403 사고). 최근 7일 방화벽 이벤트 중 **검색 회사 소속망**(Google 15169 · Microsoft 8075 · NAVER Cloud 23576)
//    + 검색 로봇 이름인 것만 ❌. 이름만 사칭한 요청은 소속망이 달라 빠진다.
//    ⚠️ 한계: 배포할 때만 돈다(Cloudflare 설정 변경은 배포와 무관) · 보안 이벤트에 안 남는 차단(10/4~12 AI 봇 제어 건)은 못 본다
//    · 실시간 확정은 Search Console 「실제 URL 테스트」 · 열쇠 = 로컬 wrangler 로그인(저장소에 없음 · 없으면 ⬜)
{
  const SEARCH = /Googlebot|Google-InspectionTool|AdsBot-Google|bingbot|Yeti/i;
  try {
    const cfg = readFileSync(join(process.env.HOME || "", ".config/.wrangler/config/default.toml"), "utf8");
    const tok = (cfg.match(/oauth_token\s*=\s*"([^"]+)"/) || [])[1];
    if (!tok) throw new Error("wrangler 로그인 토큰 없음");
    const api = async (path, body) => (await fetch("https://api.cloudflare.com/client/v4/" + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(20000) })).json();
    const zone = (await api(`zones?name=${site.domain}`)).result?.[0]?.id;
    if (!zone) throw new Error("zone 조회 실패");
    const end = new Date(), start = new Date(end - 7 * 864e5);
    // 무료 요금제: 묶음(…Groups) 조회는 authz 거절 → 낱개 목록(limit 1000)으로 센다(12/08 실측)
    const q = `query($z:String!,$s:Time!,$e:Time!){viewer{zones(filter:{zoneTag:$z}){firewallEventsAdaptive(limit:1000,filter:{datetime_geq:$s,datetime_lt:$e,clientAsn_in:["15169","8075","23576"]},orderBy:[datetime_DESC]){datetime action userAgent clientRequestPath}}}}`;
    const r = await api("graphql", JSON.stringify({ query: q, variables: { z: zone, s: start.toISOString(), e: end.toISOString() } }));
    if (r.errors?.length || !r.data) throw new Error(r.errors?.[0]?.message?.slice(0, 80) || "조회 실패");
    const ev = r.data.viewer.zones[0].firewallEventsAdaptive.filter((e) => /block|challenge/i.test(e.action));
    const bad = ev.filter((e) => SEARCH.test(e.userAgent || ""));
    const other = ev.length - bad.length;
    const note = other ? ` · 같은 망의 다른 차단 ${other}건(GoogleOther·스캐너 등 — 검색 로봇 아님)` : "";
    if (!bad.length) say("✅", `방화벽 — 최근 7일 검색 로봇(구글·빙·네이버 소속망) 차단 0건${note}`);
    else { say("❌", `방화벽 — 최근 7일 검색 로봇 차단 ${bad.length}건 (예: ${bad[0].datetime} ${bad[0].userAgent.match(SEARCH)[0]} ${bad[0].clientRequestPath})${note} — Cloudflare 보안 이벤트에서 규칙 확인`); exit = 1; }
  } catch (e) { say("⬜", `방화벽 — 검색 로봇 차단 확인 못 함 (${e.message})`); exit = exit || 2; }
}
// 6) AI 검색 로봇 방화벽 차단(ML-088 g4 · 2026-12-09) — 3번은 robots.txt 에서 「열림」만 본다 → 방화벽 403 은 여기서
//    이름으로만 센다(소속망·공개 IP 목록으로 사칭을 거르지 않음) → 차단이 있으면 ❌ 가 아니라 ⚠️(사칭일 수도 있음 · 보안 이벤트에서 IP 확인)
//    ⚠️ 한계: Cloudflare 「AI 봇 제어」로 막힌 것은 보안 이벤트에 안 남는다 → 0건이어도 「열림」이 아니라 「보안 이벤트에 남는 차단 0건」
//    · 최종 확인 = 대시보드 AI 봇 화면 · 학습 로봇(GPTBot·ClaudeBot·CCBot)은 막는 게 맞아서 세지 않는다
{
  const AI = /OAI-SearchBot|ChatGPT-User|Claude-SearchBot|Claude-User|PerplexityBot|Perplexity-User/i;
  try {
    const cfg = readFileSync(join(process.env.HOME || "", ".config/.wrangler/config/default.toml"), "utf8");
    const tok = (cfg.match(/oauth_token\s*=\s*"([^"]+)"/) || [])[1];
    if (!tok) throw new Error("wrangler 로그인 토큰 없음");
    const api = async (path, body) => (await fetch("https://api.cloudflare.com/client/v4/" + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(20000) })).json();
    const zone = (await api(`zones?name=${site.domain}`)).result?.[0]?.id;
    if (!zone) throw new Error("zone 조회 실패");
    const end = new Date(), start = new Date(end - 7 * 864e5);
    const names = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"];
    const q = `query($z:String!,$s:Time!,$e:Time!){viewer{zones(filter:{zoneTag:$z}){firewallEventsAdaptive(limit:1000,filter:{datetime_geq:$s,datetime_lt:$e,OR:[${names.map((n) => `{userAgent_like:"%${n}%"}`).join(",")}]},orderBy:[datetime_DESC]){datetime action userAgent clientRequestPath clientIP clientASNDescription}}}}`;
    const r = await api("graphql", JSON.stringify({ query: q, variables: { z: zone, s: start.toISOString(), e: end.toISOString() } }));
    if (r.errors?.length || !r.data) throw new Error(r.errors?.[0]?.message?.slice(0, 80) || "조회 실패");
    const bad = r.data.viewer.zones[0].firewallEventsAdaptive.filter((e) => /block|challenge/i.test(e.action) && AI.test(e.userAgent || ""));
    if (!bad.length) say("✅", `방화벽 — 최근 7일 AI 검색 로봇(OpenAI·Anthropic·Perplexity 검색·사용자 요청) 보안 이벤트에 남는 차단 0건 (AI 봇 제어 차단은 여기 안 보임 → 대시보드 AI 봇 화면)`);
    else { say("⚠️", `방화벽 — 최근 7일 AI 검색 로봇 이름의 차단 ${bad.length}건 (예: ${bad[0].datetime} ${bad[0].userAgent.match(AI)[0]} ${bad[0].clientRequestPath}) · 보낸 망: ${[...new Set(bad.map((e) => e.clientASNDescription || "?"))].join(", ")} — 이름만 보고 셈(가정·통신사 망이면 사칭 → 막힌 게 맞음 · 회사 서버 망이면 규칙 확인) `); }
  } catch (e) { say("⬜", `방화벽 — AI 검색 로봇 차단 확인 못 함 (${e.message})`); exit = exit || 2; }
}
process.exit(exit);
