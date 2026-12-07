// 홈 — 녹화는 화면 안에 들어왔을 때만 재생하고 벗어나면 멈춘다(폰 배터리·발열). 움직임 줄이기 설정이면 재생하지 않는다.
const vids = document.querySelectorAll("video[autoplay]");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reduce) {
  vids.forEach((v) => { v.removeAttribute("autoplay"); v.pause(); });
} else if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const v = e.target;
      if (e.isIntersecting) { v.preload = "auto"; v.play().catch(() => {}); }
      else v.pause();
    }
  }, { rootMargin: "200px 0px" });
  vids.forEach((v) => io.observe(v));
}

// 반복 글자 띠 — 화면 밖이면 흐름을 멈춘다(.off)
const marq = document.querySelector(".marq");
if (marq && "IntersectionObserver" in window) {
  new IntersectionObserver(([e]) => marq.classList.toggle("off", !e.isIntersecting)).observe(marq);
}

// 홍보 꼬리표(ML-051 · 2026-12-08) — 이 페이지로 들어온 주소의 ?from= 을 채크 웹 가입·로그인 링크에만 옮겨 단다.
// 값 전체가 영문 소문자·숫자·- 1~16자일 때만 그대로 · 아니면(없음 포함) "site" · 글자를 골라 고쳐 쓰지 않는다.
// ⛔ 저장 0(쿠키·로컬/세션 저장소 안 씀) · 약관·방침·공지·스토어 링크에는 안 붙인다.
{
  const raw = new URLSearchParams(location.search).get("from");
  const tag = raw && /^[a-z0-9-]{1,16}$/.test(raw) ? raw : "site";
  document.querySelectorAll('a[href^="https://chaeck.soosoo.kr/"]').forEach((a) => {
    const u = new URL(a.href);
    if (u.pathname !== "/signup" && u.pathname !== "/login") return;
    u.searchParams.set("from", tag);
    a.href = u.toString();
  });
}
