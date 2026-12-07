#!/usr/bin/env python3
# 주소별 요청 수(ML-024 m1 · 2026-12-08) — Cloudflare 서버 쪽 숫자를 읽기만 한다. 방문자 스크립트·쿠키 0.
#   python3 tools/visits.py [일수=7]
# ⚠️ 무료 요금제: 주소 뒤 ?from= (쿼리) 칸은 못 읽는다(authz 오류 실측) → from 별 숫자는 채크 웹이 센다(ML-051).
# ⚠️ 로봇 포함(무료 요금제는 봇 점수 칸이 없다) · HTML 응답만 · 열쇠 = wrangler 로그인 토큰(로컬 파일 · 저장소에 없음).
import json, re, sys, urllib.request, datetime, os
cfg = open(os.path.expanduser("~/.config/.wrangler/config/default.toml")).read()
tok = re.search(r'oauth_token\s*=\s*"([^"]+)"', cfg).group(1)
def call(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=30))
    except urllib.error.HTTPError as e:
        return {"http_error": e.code, "body": e.read().decode()[:300]}
z = call("https://api.cloudflare.com/client/v4/zones?name=soosoo.kr")
if "result" not in z or not z["result"]:
    print("zone lookup failed", json.dumps(z)[:300]); sys.exit(1)
zone = z["result"][0]["id"]; plan = z["result"][0]["plan"]["name"]
print("plan:", plan)
days = int(sys.argv[1]) if len(sys.argv) > 1 else 1
end = datetime.datetime.now(datetime.timezone.utc); start = end - datetime.timedelta(days=days)
q = """query($z:String!,$s:Time!,$e:Time!){viewer{zones(filter:{zoneTag:$z}){
 httpRequestsAdaptiveGroups(limit:30,filter:{datetime_geq:$s,datetime_lt:$e,requestSource:"eyeball",clientRequestHTTPHost:"soosoo.kr",edgeResponseContentTypeName:"html"},orderBy:[count_DESC]){
  count dimensions{clientRequestPath}}}}}"""
r = call("https://api.cloudflare.com/client/v4/graphql", json.dumps({"query": q, "variables": {"z": zone, "s": start.isoformat(timespec="seconds"), "e": end.isoformat(timespec="seconds")}}).encode())
if r.get("errors") or "http_error" in r:
    print("ERR", json.dumps(r)[:500]); sys.exit(1)
for g in r["data"]["viewer"]["zones"][0]["httpRequestsAdaptiveGroups"]:
    d = g["dimensions"]; print(g["count"], d["clientRequestPath"])
