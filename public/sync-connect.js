const q=selector=>document.querySelector(selector);
let csrf='',shops=[],busy=false;
async function api(path,method='GET',data){
  const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},
    ...(data===undefined?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(response.status===401){csrf='';q('#code').value='';q('#shops').replaceChildren();q('[type=submit]').disabled=true;q('#revoke').disabled=true;q('#delete').disabled=true;}
  if(!response.ok)throw Error(result.error||'Chưa kết nối được 2121.');
  return result;
}
async function refresh(){
  shops=await api('/shop-sync/shops');q('#shops').replaceChildren();
  for(const shop of shops){
    const option=document.createElement('option');option.value=JSON.stringify([shop.platform,shop.shopId]);
    const states={unverified:'Chưa xác minh',disconnected:'Đã ngắt kết nối',ready:'Sẵn sàng',unsupported:'Chưa hỗ trợ',error:'Lỗi đồng bộ'};
    option.textContent=shop.shopName+' · '+(shop.platform==='shopee'?'Shopee':'TikTok Shop')+' · '+(states[shop.connectionStatus]||shop.connectionStatus);q('#shops').append(option);
  }
  if(!shops.length){const option=document.createElement('option');option.value='';option.textContent='Chưa có shop ghép nối';q('#shops').append(option);}
  q('#revoke').disabled=!shops.length;q('#delete').disabled=!shops.length;
}
async function run(button,work){
  if(button.disabled||busy)return;busy=true;for(const control of document.querySelectorAll('button'))control.disabled=true;q('#message').textContent='Đang xử lý…';q('#message').classList.remove('error');
  try{await work();}catch(error){q('#message').textContent=error.message;q('#message').classList.add('error');}
  finally{busy=false;q('[type=submit]').disabled=!csrf;q('#revoke').disabled=!csrf||!shops.length;q('#delete').disabled=!csrf||!shops.length;}
}
q('#pair-form').elements.extensionId.value=new URLSearchParams(location.search).get('extensionId')||'';
q('#pair-form').onsubmit=event=>{
  event.preventDefault();run(q('[type=submit]'),async()=>{
    q('#code').value='';q('#expiry').textContent='';const result=await api('/shop-sync/pair','POST',Object.fromEntries(new FormData(event.target)));
    q('#code').value=result.code;q('#expiry').textContent='Hết hạn '+new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(new Date(result.expiresAt));
    await refresh();q('#message').textContent='Đã tạo mã. Nhập mã vào popup Extension trong 5 phút.';
  });
};
for(const action of ['revoke','delete']){
  q('#'+action).onclick=()=>run(q('#'+action),async()=>{
    if(!q('#shops').value)return;
    const [platform,shopId]=JSON.parse(q('#shops').value);
    if(!confirm(action==='delete'?'Xóa toàn bộ dữ liệu đồng bộ của shop này và thu hồi kết nối?':'Thu hồi kết nối Extension của shop này?')){q('#message').textContent='Đã hủy thao tác.';return;}
    await api('/shop-sync/'+encodeURIComponent(platform)+'/'+encodeURIComponent(shopId)+(action==='revoke'?'/revoke':''),action==='delete'?'DELETE':'POST',{});
    q('#code').value='';q('#expiry').textContent='';await refresh();q('#message').textContent=action==='delete'?'Đã xóa dữ liệu shop được chọn.':'Đã ngắt kết nối; dữ liệu shop được giữ nguyên.';
  });
}
document.addEventListener('invalid',event=>{event.target.setCustomValidity(event.target.validity.valueMissing?'Vui lòng điền hoặc chọn mục này.':'Thông tin chưa đúng định dạng được yêu cầu.');},true);
document.addEventListener('input',event=>event.target.setCustomValidity?.(''));
document.addEventListener('change',event=>event.target.setCustomValidity?.(''));
try{
  const auth=await api('/auth');csrf=auth.csrf||'';
  q('#session').textContent=csrf?'Đã đăng nhập 2121.':'Đăng nhập app 2121 rồi tải lại trang này.';
  q('[type=submit]').disabled=!csrf;if(csrf)await refresh();
}catch(error){q('#message').textContent=error.message;}
