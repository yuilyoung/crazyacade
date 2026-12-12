// Give an installed game a usable launch screen when the connection is down.
// No cache and no interception of assets, API calls, invites or account callbacks.
self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.mode !== 'navigate' || request.method !== 'GET' || request.url !== self.registration.scope) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>팝팝 아레나 · 연결 확인</title>
<style>
  body{margin:0;padding:24px;min-height:100dvh;box-sizing:border-box;display:grid;place-content:center;
       text-align:center;background:#e5f4e9;color:#163d48;font:16px/1.6 system-ui;word-break:keep-all}
  strong{color:#13675f;letter-spacing:.1em}h1{font-size:23px;margin:12px auto 0}
  p{margin:6px 0 22px}a{color:inherit;background:#ffdf84;border:2px solid;border-radius:16px;
       box-shadow:0 4px #163d48;padding:12px;font-weight:800;text-decoration:none}
</style><strong>POP POP ARENA</strong><h1>인터넷 연결을 확인해 주세요</h1>
<p>온라인 상태에서 경기에 입장할 수 있어요.</p><a href="/">다시 연결</a></html>`,
    {headers: {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'}})));
});
