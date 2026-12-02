// Không lưu cache API, tin nhắn hay trang quản trị để tránh giữ dữ liệu khách trên máy.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>2121 · Mất kết nối</title><style>body{margin:4rem auto;padding:1.5rem;max-width:36rem;font:1rem/1.6 "Segoe UI",system-ui,sans-serif;color:#24334D;background:#F8F9FC}h1{font-size:1.5rem;line-height:1.3}a{display:inline-flex;align-items:center;min-height:44px;padding:.5rem 1rem;background:#365DB5;color:white;border-radius:8px;text-decoration:none}a:focus-visible{outline:3px solid #294a97;outline-offset:3px}</style>'
    + '<p>2121 · Không gian cửa hàng</p><h1>Chưa kết nối được máy chủ</h1><p>Kiểm tra mạng hoặc mở lại máy chủ 2121 rồi thử lại.</p><a href="/">Thử kết nối lại</a></html>',
    {headers: {'Content-Type': 'text/html; charset=utf-8'}}
  )));
});
