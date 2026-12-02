import {shopee} from './adapters/shopee.js';
import {tiktok} from './adapters/tiktok.js';
import {terminal,nextDelay,backendUrl} from './sync-policy.js';

const adapters={shopee,tiktok}, locks=new Set(), alarmPrefix='2121-sync:';
const identity=shop=>JSON.stringify([shop.platform,shop.shopId]);
const storageKey=key=>'connection:'+key;
const read=async key=>(await chrome.storage.local.get(storageKey(key)))[storageKey(key)];
const write=async (key,c)=>chrome.storage.local.set({[storageKey(key)]:c});
const publicState=c=>{
  if(!c)return null;
  const {token,...state}=c;
  return state;
};
async function request(base,path,token,body) {
  const response=await fetch(base+'/api/shop-sync/extension'+path,{
    method:body===undefined?'GET':'POST',credentials:'omit',redirect:'error',
    headers:{'Content-Type':'application/json','X-2121-Extension-Id':chrome.runtime.id,...(token?{Authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)
  });
  let result;
  try{result=await response.json();}catch{throw Error('Backend trả dữ liệu chưa hợp lệ.');}
  if(!response.ok)throw Object.assign(Error(result.error||'Chưa kết nối được 2121.'),{status:response.status});
  return result;
}
async function schedule(key,c,minutes) {
  const when=Date.now()+minutes*60000;
  c.nextAttemptAt=when;await write(key,c);
  await chrome.alarms.create(alarmPrefix+key,{when});
}
async function update(key) {
  if(locks.has('pair'))throw Error('Đang ghép nối, vui lòng chờ.');
  if(locks.has(key))throw Error('Shop đang được cập nhật.');
  locks.add(key);
  try {
    const c=await read(key);
    if(!c || !c.token)throw Error('Shop đã ngắt kết nối.');
    if(['session_expired','wrong_shop','permission_denied','captcha'].includes(c.status))throw Error('Nguồn đang dừng. Kiểm tra quyền, phiên hoặc CAPTCHA rồi ghép nối lại.');
    if(c.status==='disconnect_pending')throw Error('Đang chờ ngắt kết nối. Hãy thử ngắt lại.');
    if(Date.now()-c.lastAttemptAt<30000)throw Error('Chờ ít nhất 30 giây trước lần cập nhật tiếp theo.');
    if(c.status==='network_error' && c.nextAttemptAt>Date.now())throw Error('Đang chờ thử lại sau lỗi mạng.');
    c.lastAttemptAt=Date.now();c.nextAttemptAt=null;
    await write(key,c);await chrome.alarms.clear(alarmPrefix+key);
    try {
      const permission=await chrome.permissions.contains({origins:[c.base+'/*']});
      if(!permission) {
        c.status='permission_denied';c.message='Quyền kết nối 2121 đã bị thu hồi.';await write(key,c);return publicState(c);
      }
      const remote=await request(c.base,'/status',c.token);
      if(identity(remote.shop)!==identity(c.shop) || c.accountId&&remote.accountId!==c.accountId)throw Object.assign(Error('Backend trả về shop hoặc tài khoản khác.'),{stop:'wrong_shop'});
      c.remote=remote;
      const adapter=adapters[c.shop.platform];
      const result=await adapter.read(c.shop);
      c.status=result.status;c.message=result.message;
      if(terminal.includes(result.status)){
        await request(c.base,'/state',c.token,{dataset:'orders',status:result.status});
        c.failures=0;await write(key,c);return publicState(c);
      }
      if(!adapter.automatic || !Array.isArray(result.batches))throw Object.assign(Error('Nguồn chưa xác minh.'),{stop:'unverified'});
      for(const batch of result.batches)await request(c.base,'/batch',c.token,{...batch,platform:c.shop.platform,shopId:c.shop.shopId});
      c.remote=await request(c.base,'/status',c.token);
      c.status='ready';c.message='Đã gửi dữ liệu đến 2121.';c.failures=0;
      await schedule(key,c,Math.max(5,adapter.minIntervalMinutes));
    } catch(error) {
      c.message=error.message;
      c.status=error.stop || ([401,403].includes(error.status)?'session_expired':error.status && error.status!==429 && error.status<500?'unverified':'network_error');
      if(c.status==='network_error'){
        c.failures=(c.failures||0)+1;await schedule(key,c,nextDelay(c.failures,adapters[c.shop.platform].minIntervalMinutes));
      }else{c.nextAttemptAt=null;await write(key,c);}
    }
    return publicState(c);
  } finally {locks.delete(key);}
}
async function disconnect(key) {
  if(locks.has('pair'))throw Error('Đang ghép nối, vui lòng chờ.');
  if(locks.has(key))throw Error('Chờ shop cập nhật xong trước khi ngắt.');
  locks.add(key);
  try {
    const c=await read(key);if(!c)return;
    await chrome.alarms.clear(alarmPrefix+key);
    c.status='disconnect_pending';c.nextAttemptAt=null;await write(key,c);
    try{await request(c.base,'/disconnect',c.token,{});}
    catch(error){if(error.status!==401)throw Error('Chưa thu hồi được trên backend. Giữ kết nối ở trạng thái dừng, hãy ngắt lại hoặc thu hồi trong 2121.');}
    await chrome.storage.local.remove(storageKey(key));
  }finally{locks.delete(key);}
}
async function restore() {
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const all=await chrome.storage.local.get(null);
  for(const [name] of Object.entries(all)){
    if(!name.startsWith('connection:'))continue;
    const key=name.slice('connection:'.length);
    if(locks.has(key))continue;
    locks.add(key);
    try {
    const c=await read(key);if(!c)continue;
    const adapter=adapters[c.shop.platform];
    if(!await chrome.permissions.contains({origins:[c.base+'/*']})){
      c.status='permission_denied';c.nextAttemptAt=null;c.message='Quyền kết nối 2121 đã bị thu hồi.';
      await write(key,c);await chrome.alarms.clear(alarmPrefix+key);continue;
    }
    if(c.status==='disconnect_pending' || terminal.includes(c.status) || !adapter?.automatic && c.status!=='network_error'){
      await chrome.alarms.clear(alarmPrefix+key);continue;
    }
    const when=Math.max(c.nextAttemptAt||Date.now()+5*60000,(c.lastAttemptAt||0)+30000,Date.now()+1000);
    await chrome.alarms.create(alarmPrefix+key,{when});
    }finally{locks.delete(key);}
  }
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id || sender.url!==chrome.runtime.getURL('popup.html'))return;
  (async()=>{
    if(message.action==='list'){
      const all=await chrome.storage.local.get(null);
      return Object.entries(all).filter(([key])=>key.startsWith('connection:')).map(([key,c])=>({key:key.slice(11),...publicState(c)}));
    }
    if(message.action==='pair'){
      if(locks.size)throw Error('Đang xử lý shop, vui lòng chờ trước khi ghép nối.');
      locks.add('pair');
      try {
      const base=backendUrl(message.base);
      if(!await chrome.permissions.contains({origins:[base+'/*']}))throw Error('Chưa cấp quyền cho địa chỉ 2121.');
      const result=await request(base,'/redeem',null,{code:message.code});
      const {token,expiresAt,...remote}=result;
      const key=JSON.stringify([base,result.accountId||null,result.shop.platform,result.shop.shopId]);
      if(locks.has(key))throw Error('Shop đang được xử lý.');
      const c={base,accountId:result.accountId||null,token,shop:result.shop,expiresAt,status:'unverified',message:'Đã ghép nối 2121. Nguồn dữ liệu chưa xác minh.',lastAttemptAt:null,nextAttemptAt:null,remote,failures:0};
      await write(key,c);return {key,...publicState(c)};
      }finally{locks.delete('pair');}
    }
    if(message.action==='update')return update(message.key);
    if(message.action==='disconnect')return disconnect(message.key);
    throw Error('Thao tác chưa hỗ trợ.');
  })().then(data=>reply({ok:true,data}),error=>reply({ok:false,error:error.message}));
  return true;
});
chrome.alarms.onAlarm.addListener(alarm=>{
  if(alarm.name.startsWith(alarmPrefix))update(alarm.name.slice(alarmPrefix.length)).catch(()=>{});
});
chrome.runtime.onStartup.addListener(()=>restore().catch(()=>{}));
chrome.runtime.onInstalled.addListener(()=>restore().catch(()=>{}));
chrome.permissions.onRemoved.addListener(()=>restore().catch(()=>{}));
restore().catch(()=>{});
