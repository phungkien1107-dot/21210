import { createHmac, timingSafeEqual } from 'node:crypto';
import { answer } from './bot.js';
import { id } from './store.js';

export function validSignature(raw, signature, secret) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature || '')) return false;
  const actual = Buffer.from(signature.slice(7), 'hex');
  return timingSafeEqual(actual, createHmac('sha256',secret).update(raw).digest());
}

// Chỉ giữ đường dẫn tới tin nhắn của Meta. Không chuyển token hay tham số chuyển hướng ra trình duyệt.
function threadLink(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const url = new URL(value, 'https://www.facebook.com');
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const facebook = ['www.facebook.com', 'facebook.com', 'business.facebook.com'].includes(url.hostname);
  const messenger = ['www.messenger.com', 'messenger.com'].includes(url.hostname);
  if (!facebook && !messenger) return null;
  const isThread = facebook ? /^\/messages\/(?:t|e2ee\/t)\/[\w.:-]+\/?$/.test(url.pathname)
    : /^\/(?:t|e2ee\/t)\/[\w.:-]+\/?$/.test(url.pathname);
  const isInbox = facebook && /^\/(?:[\w.%-]+\/)?(?:manager\/)?(?:inbox|messages)(?:\/messenger)?\/?$/.test(url.pathname);
  const threadKeys = ['threadid','mercurythreadid','thread_id','selected_item_id','tid','userid'];
  const reference = threadKeys.map(key => url.searchParams.get(key)).find(Boolean);
  if (!isThread && !(isInbox && /^[\w.:-]+$/.test(reference || ''))) return null;
  const clean = new URL(url.pathname, url.origin);
  for (const key of [...threadKeys,'asset_id','business_id','folder','action']) {
    const item = url.searchParams.get(key);
    if (item && /^[\w.:-]+$/.test(item)) clean.searchParams.set(key, item);
  }
  return clean.href;
}

function pageInbox(env) {
  const inbox = new URL('https://business.facebook.com/latest/inbox/messenger');
  try {
    const saved = new URL(env.FACEBOOK_INBOX_URL || inbox.href);
    if (saved.origin === inbox.origin) {
      for (const key of ['asset_id','business_id']) {
        const value = saved.searchParams.get(key);
        if (/^\d+$/.test(value || '')) inbox.searchParams.set(key, value);
      }
    }
  } catch { /* Dùng hộp thư mặc định nếu URL cấu hình không hợp lệ. */ }
  if (/^\d+$/.test(env.FACEBOOK_PAGE_ID || '')) inbox.searchParams.set('asset_id', env.FACEBOOK_PAGE_ID);
  return inbox.href;
}

export function messenger(store, env = process.env, fetcher = fetch, changed = () => {}) {
  let running = false;
  const configured = () => ['FACEBOOK_APP_SECRET','FACEBOOK_PAGE_ID','FACEBOOK_PAGE_ACCESS_TOKEN','FACEBOOK_VERIFY_TOKEN','FACEBOOK_GRAPH_VERSION'].every(k => !!env[k]) && /^v\d+\.0$/.test(env.FACEBOOK_GRAPH_VERSION);
  const graph = path => `https://graph.facebook.com/${env.FACEBOOK_GRAPH_VERSION}/${path}`;
  const headers = () => ({ Authorization:'Bearer ' + env.FACEBOOK_PAGE_ACCESS_TOKEN, 'Content-Type':'application/json' });
  async function conversationLink(conversation) {
    if (conversation.channel !== 'messenger') return { inbox:null, exact:false, notice:'Cuộc trò chuyện nội bộ chỉ có lịch sử trong app.' };
    const fallback = { inbox:pageInbox(env), exact:false, notice:`Chưa có liên kết trực tiếp. Hãy chọn “${conversation.name}” trong hộp thư Trang và đối chiếu tin nhắn gần nhất.` };
    const psid = conversation.external_id;
    const page = env.FACEBOOK_PAGE_ID;
    if (!/^\d+$/.test(page || '') || !/^\d+$/.test(psid) || !env.FACEBOOK_PAGE_ACCESS_TOKEN || !/^v\d+\.0$/.test(env.FACEBOOK_GRAPH_VERSION || '')) return fallback;
    try {
      // PSID là mã khách theo Trang. Lấy liên kết từ Meta thay vì dùng PSID như mã hội thoại.
      const url = new URL(graph(page + '/conversations'));
      url.search = new URLSearchParams({ platform:'MESSENGER', user_id:psid, fields:'id,link,participants{id}', limit:'2' });
      const response = await fetcher(url.href, { headers:headers(), signal:AbortSignal.timeout(4000), redirect:'error' });
      if (response.ok) {
        const { data } = await response.json();
        if (Array.isArray(data) && data.length === 1) {
          const ids = data[0].participants?.data?.map(person => person.id) || [];
          if (ids.includes(psid) && ids.includes(page)) {
            const link = threadLink(data[0].link);
            if (link) return { inbox:link, exact:true, notice:'' };
          }
        }
      }
    } catch { /* Thiếu quyền, hết thời gian hoặc Meta không trả link thì mở hộp thư Trang. */ }
    return fallback;
  }
  async function send(cid, result, key = id()) {
    const c = store.get('SELECT * FROM conversations WHERE id=?',cid);
    if (!c || c.channel !== 'messenger' || result.silent || store.paused(cid)) return { sent:false, reason:'paused' };
    if (!configured() || env.MESSENGER_SEND_ENABLED !== 'true') return { sent:false, reason:'disabled' };
    if (Date.now() - c.last_customer >= 24*3600000) return { sent:false, reason:'window' };
    const parts = [{ text:result.text.slice(0,1900), metadata:'2121:bot', ...((result.suggestions?.length) ? { quick_replies:result.suggestions.slice(0,3).map(t => ({ content_type:'text', title:[...t].slice(0,20).join(''), payload:t.slice(0,200) })) } : {}) }, ...(result.images||[]).slice(0,2).map(url => ({ attachment:{ type:'image', payload:{ url, is_reusable:true } }, metadata:'2121:bot' }))];
    for (const [index,message] of parts.entries()) {
      if (store.paused(cid)) break;
      const messageKey = key + ':' + index;
      if (!store.run("INSERT OR IGNORE INTO outbox VALUES(?,?,?,'sending',?)",messageKey,cid,'{}',Date.now()).changes) continue;
      try {
        // Không tự gửi lại khi kết quả không rõ: tránh một khách nhận hai tin giống nhau.
        const response = await fetcher(graph(env.FACEBOOK_PAGE_ID + '/messages'), { method:'POST',headers:headers(),body:JSON.stringify({ recipient:{ id:c.external_id }, messaging_type:'RESPONSE',message }),signal:AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error('SEND_FAILED');
        const receipt = await response.json();
        if (!receipt.message_id) throw new Error('SEND_UNCERTAIN');
        store.run("UPDATE outbox SET status='sent' WHERE id=?",messageKey);
      } catch {
        store.run("UPDATE outbox SET status='uncertain' WHERE id=?",messageKey);
        store.card(cid,'Gửi Messenger lỗi hoặc chưa rõ kết quả; kiểm tra hộp thư trước khi gửi lại');
        return { sent:false, reason:'uncertain' };
      }
    }
    return { sent:true };
  }
  function enqueue(body) {
    if (body.object !== 'page' || !Array.isArray(body.entry)) return;
    store.db.exec('BEGIN IMMEDIATE');
    try {
      for (const entry of body.entry) {
        if (String(entry.id) !== env.FACEBOOK_PAGE_ID) continue;
        if(!Array.isArray(entry.messaging))continue;
        for (const event of entry.messaging || []) {
          const mid = event.message?.mid;
          if (!mid || !event.sender?.id || !event.recipient?.id) continue;
          const inserted=store.run("INSERT OR IGNORE INTO jobs VALUES(?,?,'queued',?,?)",mid,JSON.stringify(event),Date.now(),Date.now()).changes;
          // Echo của nhân viên phải khóa bot ngay cả khi AI đang xử lý tin trước.
          if(inserted && event.message.is_echo) {
            if(event.message.metadata !== '2121:bot') {
              const c=store.conversation('messenger',String(event.recipient.id));
              store.message(c.id,'staff',event.message.text || '[Nhân viên gửi tệp]');
              store.card(c.id,'Nhân viên đang hỗ trợ');
              store.run("UPDATE cards SET status='processing',staff_replied=1,updated=? WHERE conversation_id=?",Date.now(),c.id);
              store.run('UPDATE conversations SET staff_replied=1,version=version+1 WHERE id=?',c.id);
            }
            store.run("UPDATE jobs SET status='done',payload=NULL WHERE id=?",mid);
          }
        }
      }
      store.db.exec('COMMIT');
    } catch(error) { store.db.exec('ROLLBACK'); throw error; }
  }
  async function work() {
    if (running) return;
    running = true;
    try {
      for (const job of store.all("SELECT * FROM jobs WHERE status='queued' ORDER BY created LIMIT 30")) {
        store.run("UPDATE jobs SET status='processing',updated=? WHERE id=?",Date.now(),job.id);
        let c;
        try {
          const event = JSON.parse(job.payload), echo = event.message.is_echo;
          const psid = String(echo ? event.recipient.id : event.sender.id);
          c = store.conversation('messenger',psid);
          if (!echo && c.name === 'Khách Messenger') {
            let name='Khách · '+psid.slice(-4);
            if(configured()) {
              try {
                const profile=await fetcher(graph(encodeURIComponent(psid)+'?fields=first_name,last_name'),{headers:headers(),signal:AbortSignal.timeout(5000)});
                if(profile.ok) {const p=await profile.json();const full=[p.first_name,p.last_name].filter(v=>typeof v==='string').join(' ').trim();if(full)name=full.slice(0,100);}
              } catch { /* Không có quyền đọc tên thì dùng mã khách, không đoán tên. */ }
            }
            store.run('UPDATE conversations SET name=? WHERE id=?',name,c.id);
          }
          if (echo) {
            if (event.message.metadata !== '2121:bot') {
              store.message(c.id,'staff',event.message.text || '[Nhân viên gửi tệp]');
              store.card(c.id,'Nhân viên đang hỗ trợ');
              store.run("UPDATE cards SET status='processing',staff_replied=1,updated=? WHERE conversation_id=?",Date.now(),c.id);
              store.run('UPDATE conversations SET staff_replied=1 WHERE id=?',c.id);
            }
          } else {
            const stamp = Math.min(Number(event.timestamp) || Date.now(),Date.now());
            const image = event.message.attachments?.find(a => a.type === 'image')?.payload?.url;
            const recent = store.get("SELECT count(*) AS n FROM messages WHERE conversation_id=? AND role='customer' AND created>?",c.id,Date.now()-60000).n;
            const text = event.message.quick_reply?.payload || event.message.text || (image ? '' : '[Tệp chưa hỗ trợ]');
            if(recent>=12 || env.MESSENGER_SEND_ENABLED !== 'true') {
                store.message(c.id,'customer',text||'[Ảnh khách gửi]');
                store.card(c.id,recent>=12?'Khách nhắn liên tục; cần nhân viên hỗ trợ':'Đang khóa gửi Messenger; cần nhân viên hỗ trợ');
                const card=store.get('SELECT * FROM cards WHERE conversation_id=?',c.id);
                if(card.status==='potential' || card.status==='processing' && card.staff_replied) {
                  const t=Date.now();
                  // Tin khách mới mở lại lượt nhắc dù bot đang được khóa gửi.
                  store.run("UPDATE cards SET status='processing',staff_replied=0,created=?,updated=?,last_alert=?,reminder_count=0,apology=0 WHERE id=?",t,t,t,card.id);
                }
                store.run('UPDATE conversations SET last_customer=? WHERE id=?',stamp,c.id);
            } else {
              const result = await answer(store,c.id,{ text,image },{ env,fetcher,receivedAt:stamp });
              if (!store.paused(c.id)) await send(c.id,result,job.id);
            }
          }
          store.run("UPDATE jobs SET status='done',payload=NULL,updated=? WHERE id=?",Date.now(),job.id);
          changed();
        } catch {
          if (c) store.card(c.id,'Lỗi xử lý tin Messenger, cần nhân viên kiểm tra');
          store.run("UPDATE jobs SET status='failed',payload=NULL,updated=? WHERE id=?",Date.now(),job.id);
          console.warn('[2121] WEBHOOK_JOB_FAILED');
          changed();
        }
      }
    } finally { running = false; if(store.get("SELECT id FROM jobs WHERE status='queued' LIMIT 1"))setImmediate(()=>work().catch(()=>console.warn('[2121] WORKER_FAILED'))); }
  }
  function recover() {
    // Job đang chạy lúc mất điện không gửi lại tự động vì có thể đã gửi thành công.
    for (const job of store.all("SELECT * FROM jobs WHERE status='processing'")) {
      try {
        const e=JSON.parse(job.payload), psid=e.message?.is_echo?e.recipient?.id:e.sender?.id;
        if(psid) store.card(store.conversation('messenger',String(psid)).id,'Tác vụ bị gián đoạn khi khởi động lại, kiểm tra hộp thư');
      } catch { /* Không ghi nội dung khách ra log. */ }
    }
    store.run("UPDATE jobs SET status='uncertain',payload=NULL WHERE status='processing'");
    store.run("UPDATE outbox SET status='uncertain' WHERE status='sending'");
  }
  async function status(check = false) {
    let verified = false, error = '';
    if (check && configured()) {
      try {
        const response = await fetcher(graph(env.FACEBOOK_PAGE_ID + '?fields=id,name'),{ headers:headers(), signal:AbortSignal.timeout(10000) });
        const data = await response.json();
        verified = response.ok && String(data.id) === env.FACEBOOK_PAGE_ID;
        if (!verified) error = 'Facebook chưa xác nhận được trang. Kiểm tra token, quyền và phiên bản Graph API.';
      } catch { error = 'Không liên hệ được Facebook. Kiểm tra mạng và thử lại.'; }
    }
    return { configured:configured(), verified, sendEnabled:env.MESSENGER_SEND_ENABLED === 'true', error, permissionUrl:env.FACEBOOK_APP_ID ? `https://developers.facebook.com/apps/${encodeURIComponent(env.FACEBOOK_APP_ID)}/` : 'https://developers.facebook.com/apps/', webhookVerified:!!store.get("SELECT value FROM settings WHERE key='webhook_verified'") };
  }
  return { enqueue,work,recover,send,status,conversationLink };
}
