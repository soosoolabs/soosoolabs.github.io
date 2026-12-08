# BACKUP.md — what this project backs up beyond the defaults

> Common template (2026-12-08 · IL-215): `~/.claude/backup/BACKUP_템플릿.md` · reader: `~/.claude/backup/backup-plan.py` · check: `python3 ~/.claude/backup/backup-plan.py check`
> ⚠️ This repo is **public** — no secrets, phone, address or IDs here. Paths only.
> Only the table rows below are read by the backup scripts.

## Already automatic (not listed)

- GitHub: all committed code, including the `gh-pages` shell branch for the old address.
- Weekly external drive: the whole `D:\App` copy, so git-ignored `doc/` (handoff docs, mockups, photo originals, shots) and `.claude/` are already in it. `doc/shots` is regenerable (`node tools/shots.mjs`), so it gets no daily row.
- `dist/` is rebuilt by `npm run build`; fonts by `npm run fonts` (source = chaeck repo).

## Extra rows

| 주기 | 무엇 | 경로 | 되살리기 |
|---|---|---|---|
| 매일 | Local-only skills (status band, 30-day home review) — git-ignored, not on GitHub | `.claude/skills` | Cloud snapshot → same place |
| 매일 | Local-only hook (30-day review reminder) | `.claude/hooks` | Cloud snapshot → same place |
| 매일 | Rules that win conflicts (git-ignored) | `doc/절대규칙.md` | Cloud snapshot → same place |
| 매일 | Handoff from the chaeck session + R-001~027 verdicts (git-ignored) | `doc/홈페이지_인수인계.md` | Cloud snapshot → same place |
| 매일 | Design direction and decision log (git-ignored) | `doc/디자인_방향.md` | Cloud snapshot → same place |
| 매일 | 30-day review records + `last.txt` (git-ignored) | `doc/정기점검` | Cloud snapshot → same place |
| 직접 | Cloudflare: Worker `soosoo-site` + custom domains `soosoo.kr` / `www` | - | Config is in git (`wrangler.jsonc`, `deploy/_headers`, `src/worker.js`) → `npm run deploy` recreates the Worker and custom domains, then `npm run deploy:check` |
| 직접 | Cloudflare DNS records for `soosoo.kr` (incl. search-engine ownership TXT) | - | Dashboard → DNS → Records → Export (zone file) after any DNS change; restore = Import |
| 직접 | Search Console / Naver Search Advisor ownership | - | Lives in those services; if lost, re-verify with the DNS TXT record |
