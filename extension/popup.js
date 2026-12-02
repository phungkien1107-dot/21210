import {backendUrl} from './sync-policy.js';
const q=s=>document.querySelector(s),form=q('#pair-form');
const call=async message=>{
  const result=await chrome.runtime.sendMessage(message);
  if(!result?.ok)throw Error(result?.error||'Chưa nhận được phản hồi Extension.');
  return result.data;
};
const names={unverified:'Chưa xác minh',unsupported:'Nguồn chưa hỗ trợ',ready:'Đã nhận dữ liệu',
  network_error:'Lỗi mạng, chờ thử lại',permission_denied:'Chưa có quyền',session_expired:'Phiên kết nối đã hết hạn',
  wrong_shop:'Sai shop',captcha:'Nguồn yêu cầu CAPTCHA',disconnect_pending:'Đang chờ thu hồi kết nối'};
let connections=[],busy=false;
const time=value=>value?new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'Chưa có';
function display(){
  const c=connections.find(c=>c.key===q('#shops').value);
  q('#backend').textContent=c?'2121: '+c.base:'Chưa chọn kết nối 2121.';
  q('#status').textContent=c?(names[c.status]||c.status)+(c.message?' · '+c.message:''):'Chưa kết nối với 2121.';
  const successes=(c?.remote?.datasets||[]).map(d=>d.lastSuccessAt).filter(Boolean).sort();
  q('#updated').textContent='Lần nhận dữ liệu gần nhất '+time(successes.at(-1));
  q('#next').textContent=c?.nextAttemptAt?'Lần thử tiếp theo '+time(c.nextAttemptAt):'Đồng bộ tự động đang dừng.';
  q('#update').disabled=busy||!c||Date.now()-(c.lastAttemptAt||0)<30000;
  q('#disconnect').disabled=busy||!c;
}
async function refresh(selected=q('#shops').value){
  connections=await call({action:'list'});q('#shops').replaceChildren();
  for(const c of connections){const option=document.createElement('option');option.value=c.key;option.textContent=c.shop.shopName+' · '+c.shop.platform+' · '+c.shop.shopId;q('#shops').append(option);}
  if(connections.some(c=>c.key===selected))q('#shops').value=selected;
  display();
}
async function run(task){
  if(busy)return;busy=true;q('#error').textContent='';display();
  form.querySelector('[type=submit]').disabled=true;
  try{await task();}catch(error){q('#error').textContent=error.message;}
  finally{busy=false;form.querySelector('[type=submit]').disabled=false;await refresh().catch(error=>{q('#error').textContent=error.message;});}
}
q('#extension-id').textContent=chrome.runtime.id;
q('#open-pair').onclick=()=>run(async()=>{
  const base=backendUrl(form.elements.base.value);
  await chrome.tabs.create({url:base+'/sync-connect.html?extensionId='+chrome.runtime.id});
});
form.onsubmit=event=>{
  event.preventDefault();
  if(busy)return;
  // Quyền host chỉ được xin trong thao tác chủ động của người dùng.
  let base;
  try{base=backendUrl(form.elements.base.value);}catch(error){q('#error').textContent=error.message;return;}
  const permission=chrome.permissions.request({origins:[base+'/*']});
  run(async()=>{
    if(!await permission)throw Error('Bạn chưa cấp quyền kết nối với địa chỉ 2121.');
    await call({action:'pair',base,code:form.elements.code.value.trim()});form.elements.code.value='';
  });
};
q('#shops').onchange=display;
q('#update').onclick=()=>run(()=>call({action:'update',key:q('#shops').value}));
q('#disconnect').onclick=()=>run(()=>call({action:'disconnect',key:q('#shops').value}));
refresh().catch(error=>{q('#error').textContent=error.message;});
setInterval(display,1000);
