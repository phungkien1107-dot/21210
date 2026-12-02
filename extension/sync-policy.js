export const terminal = ['unsupported','unverified','session_expired','wrong_shop','permission_denied','captcha'];
export function nextDelay(failures, minimum = 5) {
  return Math.max(minimum,[5,15,30,60][Math.min(Math.max(failures-1,0),3)]);
}
export function backendUrl(value) {
  const url=new URL(value);
  const local=['localhost','127.0.0.1'].includes(url.hostname);
  if(url.username || url.password || url.search || url.hash || url.pathname!=='/' || !(url.protocol==='https:' || local && url.protocol==='http:' && url.port==='2121')) {
    throw new Error('Dùng địa chỉ HTTPS của 2121 hoặc http://localhost:2121.');
  }
  return url.origin;
}
