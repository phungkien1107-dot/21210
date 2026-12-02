/* Lucian UX/UI Prompt #417, #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const currency = n => new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(n);
const date = n => new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(n);
const icon = path => `<span class="nav-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
const tabs = [
  ['waiting', 'Khách chờ xử lý', '<path d="M4 4h16v13h-5l-3 4-3-4H4z"/><path d="M8 9h8M8 13h5"/>'],
  ['processing', 'Đang xử lý', '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'],
  ['messages', 'Tin nhắn khách', '<path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M7 10h8M7 14h5"/>'],
  ['potential', 'Tiềm năng', '<path d="m12 3 3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z"/>'],
  ['closed', 'Đã đóng', '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>'],
  ['catalog', 'Sản phẩm & FAQ', '<path d="m8 3-5 4 3 5 2-1v10h8V11l2 1 3-5-5-4a4 4 0 0 1-8 0Z"/>'],
  ['stats', 'Thống kê hội thoại', '<path d="M4 3v18h17M8 16v-4M13 16V8M18 16V5"/>'],
  ['market', 'Nghiên cứu thị trường', '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 12l2-3 2 1 2-3"/>'],
  ['health', 'Sức khỏe cửa hàng', '<path d="M3 10 5 4h14l2 6M4 10v10h16V10M9 20v-6h6v6M3 10h18"/>']
];
const cardViews = ['waiting', 'processing', 'potential', 'closed'];
// Các hash cũ được giữ nguyên; nghiên cứu và tính giá dùng chung bản nháp.
tabs.push(['pricing','Tính giá bán','<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2M8 18h2m4 0h2"/>'],['settings','Cài đặt & kết nối','<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M6 18l2-2M16 8l2-2"/>']);
const navGroups=[['Trực khách',['waiting','processing','messages','potential','closed']],['Phát triển kinh doanh',['market','pricing']],['Quản lý cửa hàng',['health','catalog','stats']],['Hệ thống',['settings']]];
const descriptions={waiting:'Ưu tiên khách chờ lâu. Chat ngay để tiếp nhận và tạm dừng bot.',processing:'Các cuộc trò chuyện đã được nhân viên tiếp nhận.',messages:'Mở Messenger hoặc xem lịch sử đã lưu tại 2121.',market:'Tìm thông tin có nguồn để đánh giá sản phẩm và thị trường.',pricing:'Tính giá từ chi phí thực tế và mục tiêu lợi nhuận.',health:'Kết quả kinh doanh, tồn kho và việc cần chú ý.',catalog:'Dữ liệu sản phẩm và chính sách dùng để tư vấn khách.',stats:'Số liệu hội thoại được ghi nhận tại 2121.',settings:'Giờ làm việc, dịch vụ AI và kết nối dữ liệu.'};
let csrf = '', state = null, view = 'waiting', search = '', events = null;
let toastTimer, loadTimer, messageRequest = 0, loadRequest = 0, stateVersion = '';
let audio = null, soundEnabled = false, lastAlerts = new Map(), lastOpen = null;
let marketWorkspace;
let healthWorkspace;
let settingsRequest=0,hoursDraft=null,fieldErrorId=0;

function currentView() {
  const key = location.hash.slice(1);
  return tabs.some(([id]) => id === key) ? key : 'waiting';
}
function toast(text){$('#toast-text').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),9000);}
async function api(path,method='GET',data,options={}){
  let response,result;
  try{response=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(55000),keepalive:options.keepalive===true});result=await response.json();}
  catch{throw Error('Không kết nối được máy chủ hoặc đã quá thời gian chờ. Kiểm tra mạng và thử lại.');}
  if(!response.ok){if(response.status===401&&path!=='/login'){events?.close();showLogin();}throw Error(result.error||'Không kết nối được máy chủ.');}
  return result;
}
function showLogin(){
  healthWorkspace?.dispose();healthWorkspace=null;
  marketWorkspace?.dispose?.();csrf='';state=null;marketWorkspace=null;hoursDraft=null;messageRequest++;settingsRequest++;loadRequest++;stateVersion='';
  clearTimeout(loadTimer);events?.close();
  $('#modal').close();$('#modal-content').replaceChildren();$('#content').replaceChildren();
  lastAlerts.clear();lastOpen=null;
  $('#more-menu').close();$('#mobile-navigation').hidden=true;
  $('#shell').hidden=true;$('#login').hidden=false;
}
function empty(message) {
  return '<p class="empty">' + esc(message) + '</p>';
}
function age(created){const m=Math.max(0,Math.floor((Date.now()-created)/60000));return m<1?'Vừa xong':m<60?`${m} phút`:`${Math.floor(m/60)} giờ ${m%60} phút`;}
async function load(){
  const session=csrf,request=++loadRequest;
  try{const next=await api('/state');if(!csrf||csrf!==session||request!==loadRequest)return;const version=JSON.stringify(next),changed=version!==stateVersion;state=next;stateVersion=version;$('#connection-error').hidden=true;$('#connection').textContent='Đã kết nối máy chủ';$('#connection').dataset.state='connected';$('#ai-label').textContent=state.aiConfigured?'Đã có khóa OpenAI':'Chưa cấu hình OpenAI';$('#shop-hours').textContent=`${state.settings.open}–${state.settings.close} · Giờ Việt Nam`;if(changed){renderNav();checkAlerts();render();}else{for(const badge of document.querySelectorAll('[data-wait-since]'))badge.textContent=Date.now()-Number(badge.dataset.waitSince)<60000?'Vừa đến':'Chờ '+age(Number(badge.dataset.waitSince));if(view==='health')healthWorkspace?.onDataUpdate();}}
  catch(e){if(csrf!==session||request!==loadRequest)return;$('#connection-error').textContent=e.message;$('#connection-error').hidden=false;$('#connection').textContent='Mất kết nối máy chủ';$('#connection').dataset.state='error';}
}
function subscribe(){
  events?.close();events=new EventSource('/api/events');
  events.onmessage=()=>{clearTimeout(loadTimer);loadTimer=setTimeout(load,150);};
  events.onerror=()=>{$('#connection').textContent='Đang kết nối lại…';$('#connection').dataset.state='reconnecting';};
}
function renderNav(){
  const focused=document.activeElement?.closest('#navigation a,#more-navigation a,#mobile-navigation a');
  const focusRoute=focused?.getAttribute('href'),focusNav=focused?.closest('nav')?.id;
  const moreFocused=document.activeElement?.id==='more-open';
  const real=state.cards.filter(c=>c.channel==='messenger');
  const link=key=>{const [,label,path]=tabs.find(([id])=>id===key),n=real.filter(c=>c.status===key).length;return `<a href="#${key}" title="${label}" class="u417-it ${view===key?'active':''}" ${view===key?'aria-current="page"':''}>${icon(path)}<span class="nav-label">${label}</span>${n?`<span class="nav-count">${n}</span>`:''}</a>`;};
  const grouped=navGroups.map(([label,keys])=>`<section class="nav-group"><h2>${label}</h2>${keys.map(link).join('')}</section>`).join('');
  $('#navigation').innerHTML=grouped;$('#more-navigation').innerHTML=grouped;
  const primary=['waiting','market','pricing','health'];
  $('#mobile-navigation').innerHTML=primary.map(key=>{const [,label,path]=tabs.find(([id])=>id===key);return `<a href="#${key}" ${view===key?'aria-current="page"':''}>${icon(path)}<span>${{waiting:'Trực khách',market:'Nghiên cứu',pricing:'Tính giá',health:'Cửa hàng'}[key]||label}</span></a>`;}).join('')+`<button type="button" id="more-open" aria-haspopup="dialog" ${primary.includes(view)?'':'class="active"'}>${icon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>')}<span>Thêm</span></button>`;
  $('#mobile-navigation').hidden=false;
  $('#more-open').onclick=()=>$('#more-menu').showModal();
  if(focusNav&&focusRoute)document.querySelector('#'+focusNav+' a[href="'+focusRoute+'"]')?.focus({preventScroll:true});
  if(moreFocused)$('#more-open').focus({preventScroll:true});
  const pending=real.filter(c=>['waiting','processing'].includes(c.status)&&!c.staff_replied).length;
  document.title=(pending?`(${pending}) `:'')+'2121 · '+tabs.find(([id])=>id===view)[1];
}
function checkAlerts(){
  const pending=state.cards.filter(c=>c.channel==='messenger'&&['waiting','processing'].includes(c.status)&&!c.staff_replied);
  const changed=pending.filter(c=>lastAlerts.get(c.id)!==c.reminder_count);
  lastAlerts=new Map(pending.map(c=>[c.id,c.reminder_count]));
  if(state.open&&changed.length){beep();if('Notification'in window&&Notification.permission==='granted'){const n=new Notification('2121 · Có khách cần bạn',{body:`${pending.length} khách chưa được trả lời.`,icon:'/logo.svg',tag:'2121-waiting'});n.onclick=()=>{window.focus();location.hash='waiting';n.close();};}}
  if(lastOpen===false&&state.open){toast(`Đã đến giờ mở cửa: ${pending.length} khách chờ.`);if(pending.length)beep();}
  lastOpen=state.open;
}
async function beep(){if(!soundEnabled||!audio)return;try{await audio.resume();const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=660;g.gain.setValueAtTime(.08,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.3);o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.3);}catch{toast('Chưa phát được âm thanh. Bấm bật âm thanh để thử lại.');}}
function render() {
  if (!state) return;
  const changed=$('#main').dataset.view!==view;$('#main').dataset.view=view;
  if(changed&&!matchMedia('(prefers-reduced-motion: reduce)').matches)$('#content').animate([{opacity:.2,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:240,easing:'ease-out'});
  const tab = tabs.find(([key]) => key === view);
  $('#page-title').textContent = tab[1];
  $('#page-group').textContent=navGroups.find(([,keys])=>keys.includes(view))[0];
  $('#page-description').textContent=descriptions[view]||'';
  $('#today').textContent = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long'
  }).format(Date.now());
  $('#page-actions').innerHTML = view === 'catalog'
    ? '<button class="primary" data-action="new-product">Thêm sản phẩm</button>'
    : '<button class="quiet" data-action="refresh">Làm mới</button>';

  if (cardViews.includes(view)) renderCards();
  if (view === 'catalog') renderCatalog();
  if (view === 'stats') renderStats();
  if (view === 'messages') renderMessages();
  if (view === 'market' || view === 'pricing') {
    $('#page-actions').replaceChildren();
    showMarketWorkspace();
  }
  if (view === 'health') {
    $('#page-actions').replaceChildren();
    showHealthWorkspace();
  }
  if(view==='settings')renderSettings();
}

async function showHealthWorkspace() {
  const session=csrf;
  try {
    const {createHealthWorkspace}=await import('./shop-health.js');
    if(view!=='health'||!csrf||csrf!==session)return;
    healthWorkspace ||= createHealthWorkspace(api);
    if(healthWorkspace.element.isConnected)healthWorkspace.onDataUpdate();
    if(!healthWorkspace.element.isConnected)$('#content').replaceChildren(healthWorkspace.element);
  }catch {
    if(view==='health'&&csrf===session)$('#content').textContent='Chưa tải được Sức khỏe cửa hàng. Hãy tải lại trang.';
  }
}

async function showMarketWorkspace() {
  const session=csrf;
  try {
    const {createMarketWorkspace} = await import('./market.js');
    if (!['market','pricing'].includes(view) || !csrf || csrf!==session) return;
    marketWorkspace ||= createMarketWorkspace(api);
    marketWorkspace.dataset.mode=view;
    if (!marketWorkspace.isConnected) $('#content').replaceChildren(marketWorkspace);
  } catch {
    if (['market','pricing'].includes(view)&&csrf===session) $('#content').textContent = 'Chưa tải được công cụ. Hãy tải lại trang.';
  }
}

function renderCards() {
  const cards = state.cards.filter(c => c.channel === 'messenger' && c.status === view);
  if(view==='waiting')cards.sort((a,b)=>a.created-b.created);
  const term = search.trim().toLocaleLowerCase('vi');
  const list = cards.filter(c => [c.name, c.reason, c.summary, c.latest_customer_text, c.latest]
    .some(value => value?.toLocaleLowerCase('vi').includes(term)));
  const emptyLabels = {
    waiting: 'Chưa có khách đang chờ.', processing: 'Chưa có khách đang xử lý.',
    potential: 'Chưa có khách tiềm năng.', closed: 'Chưa có thẻ đã đóng.'
  };
  // Giữ nguyên ô nhập để bộ gõ tiếng Việt hoàn tất dấu khi có cập nhật danh sách.
  if (!$('#card-search')) {
    $('#content').innerHTML = `<div class="section-bar"><strong id="card-count"></strong>
      <div class="toolbar"><input id="card-search" type="search" aria-label="Tìm khách hoặc nội dung"
        placeholder="Tìm khách hoặc nội dung"></div></div><div id="card-results"></div>`;
  }
  if ($('#card-search').value !== search) $('#card-search').value = search;
  $('#card-count').textContent = list.length + ' khách';
  $('#card-results').innerHTML = list.length
    ? '<div class="card-grid">' + list.map(cardHtml).join('') + '</div>'
    : empty(term ? 'Không tìm thấy khách phù hợp.' : emptyLabels[view]);
}

function cardHtml(c) {
  const cid = esc(c.conversation_id), key = esc(c.id);
  const pending = ['waiting', 'processing'].includes(c.status) && !c.staff_replied;
  let badge = c.status === 'closed' ? 'Đã đóng' : c.status === 'potential' ? 'Tiềm năng' : 'Đã trả lời';
  if (pending) badge = Date.now() - c.created < 60000 ? 'Vừa đến' : 'Chờ ' + age(c.created);
  const recent = c.latest_customer_text || c.latest;
  return `<article class="customer-card ${pending ? 'urgent' : ''}">
    <div class="card-top"><div class="customer"><h3>${esc(c.name)}</h3></div>
      <span class="badge ${pending ? '' : 'green'}" ${pending?'data-wait-since="'+c.created+'"':''}>${esc(badge)}</span></div>
    ${recent ? `<button class="last-message message-link" data-action="open-message" data-id="${cid}"
      aria-label="Mở tin nhắn của ${esc(c.name)}">${esc(recent)}</button>` : ''}
    <div class="card-summary"><strong>${esc(c.reason)}</strong>
      ${c.summary ? `<div>${esc(c.summary)}</div>` : ''}
      ${c.status === 'processing' && !c.staff_replied ? '<small>Đang chờ nhân viên gửi tin.</small>' : ''}
    </div>
    <div class="card-actions">
      ${c.status !== 'closed' ? `<button class="primary" data-action="claim" data-id="${key}">Chat ngay</button>` : ''}
      <button data-action="read" data-id="${cid}">Lịch sử</button>
      ${c.status === 'processing' && !c.staff_replied ? `<button data-action="replied" data-id="${key}">Đã gửi tin</button>` : ''}
      ${c.status !== 'closed' ? `<button data-action="close" data-id="${key}">Đóng thẻ</button>` : ''}
      ${c.status === 'potential' ? `<button data-action="delete-card" data-id="${key}">Xóa</button>` : ''}
    </div>
  </article>`;
}

function renderCatalog() {
  const products = state.products.filter(p => !p.sample), faqs = state.faqs.filter(f => !f.sample);
  const items = products.map(p => `<article class="product-card">
    ${p.images[0] ? `<img class="product-cover" src="${esc(p.images[0].url)}" alt="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer">` : ''}
    <div class="product-body"><h3>${esc(p.name)}</h3><strong class="product-price">${currency(p.price)}</strong>
      ${p.description ? '<p>' + esc(p.description) + '</p>' : ''}
      <div class="product-meta"><span class="badge ${p.visible ? 'green' : ''}">${p.visible ? 'Đang hiển thị' : 'Đã ẩn'}</span>
        <small>Còn ${p.variants.reduce((sum, v) => sum + v.stock, 0)}</small></div>
      <div class="card-actions"><button data-action="edit-product" data-id="${esc(p.id)}">Sửa sản phẩm</button>
        <button data-action="delete-product" data-id="${esc(p.id)}">Xóa</button></div>
    </div></article>`).join('');
  const policy = faqs.map(f => `<article class="faq-item"><h3>${esc(f.question)}</h3><p>${esc(f.answer)}</p>
    <small class="muted">Từ khóa: ${esc(f.keywords.join(', '))}</small>
    <div class="card-actions"><button data-action="edit-faq" data-id="${esc(f.id)}">Sửa</button>
    <button data-action="delete-faq" data-id="${esc(f.id)}">Xóa</button></div></article>`).join('');
  $('#content').innerHTML = `<section><div class="section-bar"><h2>Sản phẩm (${products.length})</h2></div>
    ${products.length ? '<div class="catalog-grid">' + items + '</div>' : empty('Chưa có sản phẩm.')}
    </section><section class="panel"><div class="section-bar"><h2>Câu hỏi thường gặp (${faqs.length})</h2>
    <button data-action="new-faq" class="quiet">Thêm FAQ</button></div>
    ${policy || empty('Chưa có câu hỏi thường gặp.')}</section>`;
}
function modal(title,html){$('#modal-title').textContent=title;$('#modal-content').innerHTML=html;$('#modal').showModal();}
function variantRow(v={}){return `<div class="field-row variant-row"><label class="row-field">Màu<input data-field="color" placeholder="Hồng" value="${esc(v.color||'')}" required maxlength="40"></label><label class="row-field">Size<input data-field="size" placeholder="S" value="${esc(v.size||'')}" required maxlength="15"></label><label class="row-field">Tồn kho<input data-field="stock" type="number" min="0" max="1000000" step="1" value="${v.stock||0}" required></label><button type="button" class="row-remove" data-action="remove-row" aria-label="Bỏ dòng">×</button></div>`;}
function sizeRow(s={}){return `<div class="field-row sizes size-row">${['size','heightMin','heightMax','weightMin','weightMax'].map((key,i)=>`<label class="row-field">${['Size','Cao từ (cm)','Cao đến (cm)','Nặng từ (kg)','Nặng đến (kg)'][i]}<input data-field="${key}" placeholder="${['S','150','165','40','55'][i]}" ${i?'type="number" min="15" max="250" step="0.1"':'maxlength="15"'} value="${esc(s[key]??'')}" required></label>`).join('')}<button type="button" class="row-remove" data-action="remove-row" aria-label="Bỏ dòng">×</button></div>`;}
function imageRow(i={}){return `<div class="field-row images image-row"><label class="row-field">Màu ảnh<input data-field="color" placeholder="Màu / chung" value="${esc(i.color||'')}" maxlength="40"></label><label class="row-field">Địa chỉ ảnh<input data-field="url" type="url" placeholder="https://…" value="${esc(i.url||'')}" required></label><button type="button" class="row-remove" data-action="remove-row" aria-label="Bỏ dòng">×</button></div>`;}
function productForm(key){
  const p=state.products.find(p=>p.id===key)||{visible:true,images:[],variants:[{}],sizeChart:[]};
  modal(key?'Sửa sản phẩm':'Thêm sản phẩm',`<form id="product-form" data-id="${esc(key||'')}"><div class="form-grid"><label>Tên sản phẩm<input name="name" required maxlength="120" value="${esc(p.name||'')}"></label><label>Loại sản phẩm<input name="category" required maxlength="60" placeholder="áo, quần, váy…" value="${esc(p.category||'')}"></label></div><label>Giá (VND)<input name="price" type="number" min="1" max="100000000" step="1" required value="${p.price||''}"></label><label>Mô tả ngắn<textarea name="description" maxlength="800">${esc(p.description||'')}</textarea></label><label>Khuyến mãi / combo và điều kiện<textarea name="promotion" maxlength="500" placeholder="Để trống khi không có ưu đãi">${esc(p.promotion||'')}</textarea></label><label class="check"><input name="visible" type="checkbox" ${p.visible?'checked':''}>Cho phép bot hiển thị sản phẩm</label><section class="subsection"><h3>Ảnh theo màu</h3><p class="small muted">Dán URL ảnh HTTPS công khai. Có thể để màu trống cho ảnh chung. Tối đa 8 ảnh.</p><div id="image-rows">${p.images.map(imageRow).join('')}</div><button type="button" data-action="add-image" class="quiet">+ Thêm ảnh</button></section><section class="subsection"><h3>Tồn kho theo màu / size</h3><p class="field-head">Màu · Size · Số lượng</p><div id="variant-rows">${p.variants.map(variantRow).join('')}</div><button type="button" data-action="add-variant" class="quiet">+ Thêm màu / size</button></section><section class="subsection"><h3>Bảng size của riêng mẫu này</h3><p class="field-head">Size · Cao từ (cm) · Cao đến (cm) · Nặng từ (kg) · Nặng đến (kg)</p><div id="size-rows">${p.sizeChart.map(sizeRow).join('')}</div><button type="button" data-action="add-size" class="quiet">+ Thêm dòng size</button></section><p class="error form-error" role="alert"></p><button type="submit" class="primary wide">Lưu sản phẩm</button></form>`);
}
function faqForm(key){const f=state.faqs.find(f=>f.id===key)||{};modal(key?'Sửa FAQ':'Thêm FAQ',`<form id="faq-form" data-id="${esc(key||'')}"><label>Câu hỏi<input name="question" required maxlength="200" value="${esc(f.question||'')}"></label><label>Từ khóa, cách nhau bằng dấu phẩy<input name="keywords" required value="${esc((f.keywords||[]).join(', '))}"></label><label>Câu trả lời từ chính sách shop<textarea name="answer" required maxlength="1500">${esc(f.answer||'')}</textarea></label><p class="error form-error" role="alert"></p><button class="primary wide" type="submit">Lưu FAQ</button></form>`);}
function renderSettings(){
  const fresh=!$('#system-settings');
  if(!$('#system-settings'))$('#content').innerHTML=`<div id="system-settings" class="settings-layout">
    <nav class="settings-nav" aria-label="Nhóm cài đặt"><a href="#settings" data-settings-anchor="settings-general">Chung</a><a href="#settings" data-settings-anchor="settings-ai">Dịch vụ AI</a><a href="#settings" data-settings-anchor="settings-shops">Kết nối dữ liệu</a><a href="#settings" data-settings-anchor="settings-privacy">Dữ liệu & quyền riêng tư</a></nav>
    <div class="settings-body"><section class="panel" id="settings-general"><h2>Giờ làm việc</h2><p class="muted">Bot sử dụng múi giờ Việt Nam.</p>
    <form id="hours-form"><div class="form-grid"><label>Giờ mở cửa<input name="open" type="time" value="${esc(state.settings.open)}" required></label><label>Giờ đóng cửa<input name="close" value="${esc(state.settings.close)}" placeholder="24:00" pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" required></label></div><p class="error form-error" role="alert"></p><div class="toolbar"><button type="submit" class="primary">Lưu giờ làm việc</button><span class="small muted" id="hours-draft" role="status"></span></div></form></section>
    <section class="panel" id="settings-ai"><div class="section-bar"><h2>Dịch vụ AI</h2><span class="badge" id="settings-ai-state"></span></div><div class="setting-row"><div><h3>Chatbot OpenAI</h3><p class="muted" id="settings-ai-note"></p></div><a href="#catalog">Dữ liệu tư vấn</a></div><div class="setting-row"><div><h3>Nghiên cứu thị trường</h3><p class="muted" id="settings-research" role="status">Đang đọc cấu hình…</p></div><a href="#market">Mở nghiên cứu</a></div><details><summary>Cấu hình dành cho máy chủ</summary><p class="small muted">Khóa OpenAI đặt trong .env của backend (OPENAI_API_KEY). Nghiên cứu cần MARKET_WEB_SEARCH_ENABLED=true khi bạn đồng ý phí API. Khởi động lại backend sau khi chỉnh. Khóa không hiển thị hoặc nhập tại trình duyệt.</p></details></section>
    <section class="panel" id="settings-shops"><div class="section-bar"><h2>Kết nối dữ liệu</h2><a class="button primary" href="/sync-connect.html">Ghép nối Extension</a></div><p class="muted">Kết nối tài khoản 2121 với tiện ích trình duyệt bằng mã dùng một lần.</p><p class="notice small">Shopee và TikTok Shop: adapter chưa hỗ trợ đọc tự động. Chưa xác minh định dạng báo cáo để nhập. Ghép nối không đồng nghĩa đã nhận dữ liệu từ sàn.</p><div id="settings-shop-list" role="status">Đang tải kết nối…</div><details><summary>Cài Extension Chrome / Edge</summary><ol><li>Mở chrome://extensions hoặc edge://extensions và bật Chế độ nhà phát triển.</li><li>Chọn “Tải tiện ích đã giải nén”, mở thư mục extension của app 2121.</li><li>Sao chép ID hiển thị vào SYNC_EXTENSION_IDS trong .env của backend rồi khởi động lại.</li><li>Mở popup, chọn “Mở 2121 để tạo mã”, khai báo đúng shop và nhập mã vào popup trong 5 phút.</li></ol><p class="small muted">Bản hiện tại chỉ xin quyền localhost:2121 hoặc 127.0.0.1:2121 khi bạn bấm kết nối. Backend triển khai thật cần HTTPS và domain chính xác trong manifest.</p></details><div class="setting-row"><div><h3>Messenger</h3><p class="muted" id="settings-messenger"></p></div><a href="#messages">Tin nhắn khách</a></div></section>
    <section class="panel" id="settings-privacy"><h2>Dữ liệu & quyền riêng tư</h2><p class="muted">Dữ liệu lưu tại SQLite trên máy chủ. Trang quản trị cần đăng nhập; các thay đổi được xác thực bằng phiên và CSRF.</p><p class="small muted">Xóa dữ liệu shop chỉ xóa nhóm đồng bộ và giá vốn của shop được chọn. Ngắt kết nối chỉ thu hồi quyền Extension, giữ dữ liệu đã lưu.</p><details><summary>Lưu trữ và triển khai</summary><p class="small muted">DATABASE_PATH và BACKUP_DIR được cấu hình ở backend. Dùng ổ đĩa bền khi triển khai; lệnh npm run backup tạo bản sao. Không hiển thị đường dẫn nội bộ, mật khẩu hoặc token trên trang này.</p></details></section></div></div>`;
  $('#settings-ai-state').textContent=state.aiConfigured?'Đã thiết lập · chưa xác minh':'Chưa thiết lập';
  $('#settings-ai-note').textContent=state.aiConfigured?'Backend đã có khóa. Chưa gọi API để xác minh hoạt động.':'Chưa có khóa trên backend; chatbot dùng những quy tắc hiện có.';
  $('#settings-messenger').textContent=(state.facebookConfigured?'Backend đã có token · chưa xác minh. ':'Backend chưa có token. ')+(state.sendEnabled?'Gửi tin đang được bật theo cấu hình máy chủ.':'Gửi tin thật đang khóa.');
  const hours=$('#hours-form');
  if(fresh&&hoursDraft){hours.elements.open.value=hoursDraft.open;hours.elements.close.value=hoursDraft.close;hours.dataset.dirty='true';$('#hours-draft').textContent='Chưa lưu thay đổi';}
  if(hours.dataset.dirty!=='true'){hours.elements.open.value=state.settings.open;hours.elements.close.value=state.settings.close;$('#hours-draft').textContent='';}
  if(fresh)loadSettingsStatus();
}
async function loadSettingsStatus(){
  const request=++settingsRequest,session=csrf;
  const results=await Promise.allSettled([api('/research/status'),api('/shop-sync/shops')]);
  if(!csrf||csrf!==session||view!=='settings'||request!==settingsRequest)return;
  const [research,shops]=results;
  $('#settings-research').textContent=research.status==='fulfilled'?research.value.notice:research.reason.message;
  const status={unverified:'Chưa xác minh',disconnected:'Đã ngắt kết nối',connected:'Đã ghép nối',ready:'Sẵn sàng',unsupported:'Nguồn chưa hỗ trợ',error:'Lỗi đồng bộ'};
  $('#settings-shop-list').innerHTML=shops.status==='rejected'?`<p class="error">${esc(shops.reason.message)}</p>`:shops.value.length?shops.value.map(shop=>{
    return `<div class="setting-row"><div><h3>${esc(shop.shopName)}</h3><p class="small muted">${shop.platform==='shopee'?'Shopee':'TikTok Shop'} · ${esc(shop.shopId)} · ${esc(status[shop.connectionStatus]||shop.connectionStatus)}</p><p class="small muted" data-sync-detail>Chưa tải thời điểm đồng bộ.</p></div><div class="toolbar"><button type="button" class="quiet" data-action="sync-status" data-platform="${esc(shop.platform)}" data-shop="${esc(shop.shopId)}">Xem đồng bộ</button><a href="/sync-connect.html">Quản lý</a></div></div>`;
  }).join(''):'<p class="empty">Chưa ghép nối shop. Mở ghép nối Extension để bắt đầu.</p>';
}

function chart(title, rows) {
  const max = Math.max(1, ...rows.map(row => row.value));
  const bars = rows.map(row => `<div class="chart-row"><span>${esc(row.label)}</span>
    <div class="bar-track"><div class="bar" style="width:${Math.round(row.value / max * 100)}%"></div></div>
    <strong>${row.value}</strong></div>`).join('');
  return `<section class="panel"><h2>${title}</h2>${bars || '<p class="muted">Chưa có dữ liệu.</p>'}</section>`;
}

function renderStats() {
  const products = state.stats.products.map(row => ({
    ...row, label: state.products.find(p => p.id === row.label)?.name || 'Sản phẩm đã xóa'
  }));
  const day = new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh'});
  const today = day.format(Date.now());
  const closed = state.cards.filter(c => c.channel === 'messenger' && c.status === 'closed'
    && c.closed && day.format(c.closed) === today).length;
  $('#content').innerHTML = `<p class="section-bar">Thẻ đã đóng hôm nay: ${closed}</p>`
    + '<div class="grid-two">' + chart('Số khách theo ngày', state.stats.days)
    + chart('Sản phẩm được hỏi nhiều', products) + '</div>'
    + chart('Tin nhắn theo giờ Việt Nam', state.stats.hours.map(row => ({...row, label: row.label + ':00'})));
}

async function renderMessages() {
  const request = ++messageRequest;
  if (!$('#conversation-list')) $('#content').innerHTML = '<div class="messages-list" id="conversation-list">Đang tải tin nhắn…</div>';
  try {
    const list = (await api('/conversations')).filter(c => c.channel === 'messenger');
    if (view !== 'messages' || !csrf || request !== messageRequest) return;
    $('#conversation-list').innerHTML = list.map(c => `<article class="message-row">
      <button class="message-link" data-action="open-message" data-id="${esc(c.id)}">
        <strong>${esc(c.name)}</strong><small>${date(c.last_activity)}</small>
        <p>${esc(c.latest || 'Mở hội thoại')}</p></button>
      <button class="quiet" data-action="read" data-id="${esc(c.id)}">Lịch sử</button>
    </article>`).join('') || empty('Chưa có tin nhắn khách.');
  } catch (error) {
    if (view === 'messages' && request === messageRequest && $('#conversation-list')) {
      $('#conversation-list').textContent = error.message;
    }
  }
}

async function openMessenger(key, claim) {
  const session = csrf;
  // Mở tab ngay trong lần bấm để trình duyệt không chặn khi chờ máy chủ tìm liên kết.
  const popup = window.open('about:blank', '_blank');
  if (popup) {
    popup.opener = null;
    popup.document.documentElement.lang = 'vi';
    popup.document.title = 'Đang mở Messenger';
    popup.document.body.textContent = 'Đang tìm cuộc trò chuyện…';
  }
  let url;
  try {
    const path = encodeURIComponent(key);
    const result = claim ? await api('/cards/' + path + '/claim', 'POST', {})
                         : await api('/conversations/' + path + '/open');
    if(!csrf || csrf!==session){if(popup&&!popup.closed)popup.close();return;}
    url = result.inbox;
    if (!url) throw Error(result.notice || 'Chưa có liên kết Messenger cho hội thoại này.');
    const message = [claim ? 'Bot đã tạm dừng.' : '', result.exact ? '' : result.notice].filter(Boolean).join(' ');
    if (!result.exact || !popup || popup.closed) {
      modal(result.exact ? 'Mở cuộc trò chuyện' : 'Chọn khách trong hộp thư',
        `<p>${esc(message || 'Bấm liên kết để mở Messenger.')}</p>
         <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${result.exact ? 'Mở cuộc trò chuyện' : 'Mở hộp thư Facebook'}</a>`);
    } else if (claim) toast('Thẻ đang xử lý. Bot đã tạm dừng.');
    if (popup && !popup.closed) {
      if (!result.exact) toast(result.notice);
      popup.location.replace(url);
    }
  } catch (error) {
    if (popup && !popup.closed) popup.close();
    throw error;
  } finally {
    if (claim) await load();
  }
}

async function readHistory(key) {
  const session = csrf;
  const messages = await api('/messages/' + encodeURIComponent(key));
  if (!csrf || csrf !== session) return;
  const roles = {customer: 'Khách', staff: 'Nhân viên', bot: '2121'};
  const rows = messages.map(m => `<article class="history-entry" data-role="${esc(m.role)}">
    <small>${esc(roles[m.role] || '2121')} · ${date(m.created)}</small><p>${esc(m.text)}</p></article>`).join('');
  modal('Lịch sử hội thoại', '<div class="history-list">' + (rows || empty('Chưa có tin nhắn được lưu.')) + '</div>');
}
document.addEventListener('submit',async event=>{
  event.preventDefault();const form=event.target;
  form.querySelector('.form-error')?.replaceChildren();
  if(form.id==='login-form')$('#login-error').replaceChildren();
  if(form.dataset.saving==='true')return;
  form.dataset.saving='true';
  const button=form.querySelector('[type=submit]');if(button)button.disabled=true;
  try{
    const values=Object.fromEntries(new FormData(form));
    if(form.id==='login-form'){const r=await api('/login','POST',values);csrf=r.csrf;$('#login').hidden=true;$('#shell').hidden=false;form.reset();view=currentView();await load();subscribe();}
    if(form.id==='product-form'){
      // Giữ mã cố định qua lần thử lại khi phản hồi mạng bị mất.
      form.dataset.id ||= crypto.randomUUID();
      const rows=(selector,numberFields=[])=>[...form.querySelectorAll(selector)].map(row=>Object.fromEntries([...row.querySelectorAll('[data-field]')].map(i=>[i.dataset.field,numberFields.includes(i.dataset.field)?Number(i.value):i.value])));
      await api('/products','POST',{...values,id:form.dataset.id||undefined,price:Number(values.price),visible:form.elements.visible.checked,images:rows('.image-row'),variants:rows('.variant-row',['stock']),sizeChart:rows('.size-row',['heightMin','heightMax','weightMin','weightMax'])});$('#modal').close();toast('Đã lưu sản phẩm. Bot sẽ dùng dữ liệu mới.');await load();
    }
    if(form.id==='faq-form'){form.dataset.id ||= crypto.randomUUID();await api('/faqs','POST',{...values,id:form.dataset.id,keywords:values.keywords.split(',').map(s=>s.trim()).filter(Boolean)});$('#modal').close();toast('Đã lưu FAQ.');await load();}
    if(form.id==='hours-form'){await api('/settings','POST',values);form.dataset.dirty='false';hoursDraft=null;toast('Đã lưu giờ làm việc theo múi giờ Việt Nam.');await load();}
  }catch(e){const error=form.querySelector('.form-error')||(form.id==='login-form'?$('#login-error'):null);if(error)error.textContent=e.message;else toast(e.message);}finally{form.dataset.saving='false';if(button)button.disabled=false;}
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');if(!button)return;
  if(button.disabled)return;
  button.disabled=true;
  const action=button.dataset.action,key=button.dataset.id;
  try{
    if(action==='refresh'){await load();if(view==='settings')await loadSettingsStatus();}
    if(action==='sync-status'){
      button.disabled=true;const session=csrf;
      const status=await api('/shop-sync/'+encodeURIComponent(button.dataset.platform)+'/'+encodeURIComponent(button.dataset.shop)+'/status');
      if(csrf!==session||!button.isConnected)return;
      const rows=status.datasets||[],last=rows.map(row=>row.lastSuccessAt).filter(Boolean).sort().at(-1),attempt=rows.map(row=>row.lastAttemptAt).filter(Boolean).sort().at(-1);
      button.closest('.setting-row').querySelector('[data-sync-detail]').textContent='Lần thử: '+(attempt?date(new Date(attempt)):'Chưa có')+' · Nhận dữ liệu: '+(last?date(new Date(last)):'Chưa có')+(rows.some(row=>row.errorCode)?' · Có lỗi nguồn, xem chi tiết trong Sức khỏe cửa hàng.':'');
    }
    if(action==='new-product')productForm();
    if(action==='edit-product')productForm(key);
    if(action==='new-faq')faqForm();
    if(action==='edit-faq')faqForm(key);
    if(action==='remove-row')button.parentElement.remove();
    if(action==='add-image'&&$('#image-rows').children.length<8)$('#image-rows').insertAdjacentHTML('beforeend',imageRow());
    if(action==='add-variant'&&$('#variant-rows').children.length<100)$('#variant-rows').insertAdjacentHTML('beforeend',variantRow());
    if(action==='add-size'&&$('#size-rows').children.length<30)$('#size-rows').insertAdjacentHTML('beforeend',sizeRow());
    if(action==='delete-product'&&confirm('Xóa sản phẩm này khỏi dữ liệu tư vấn?')){await api('/products/'+encodeURIComponent(key),'DELETE');toast('Đã xóa sản phẩm.');await load();}
    if(action==='delete-faq'&&confirm('Xóa FAQ này?')){await api('/faqs/'+encodeURIComponent(key),'DELETE');toast('Đã xóa FAQ.');await load();}
    if (action === 'claim' || action === 'open-message') {
      button.disabled = true;
      await openMessenger(key, action === 'claim');
    }
    if(action==='replied'&&confirm('Bạn đã thực sự gửi tin cho khách trong Messenger?')){await api(`/cards/${encodeURIComponent(key)}/replied`,'POST',{});toast('Đã ghi nhận trả lời và dừng báo động cho lượt chờ này.');await load();}
    if(action==='close'){await api(`/cards/${encodeURIComponent(key)}/close`,'POST',{});toast('Đã đóng thẻ. Bot có thể tư vấn lại khi khách nhắn mới.');await load();}
    if(action==='delete-card'&&confirm('Xóa thẻ tiềm năng và dữ liệu khách trong app? Lịch sử Messenger được giữ nguyên.')){await api(`/cards/${encodeURIComponent(key)}/delete`,'POST',{});await load();toast('Đã xóa dữ liệu khách trong app.');}
    if (action === 'read') await readHistory(key);
  }catch(e){toast(e.message);}finally{if(button.isConnected)button.disabled=false;}
});
document.addEventListener('input', event => {
  if(event.target.closest('#hours-form')){$('#hours-form').dataset.dirty='true';hoursDraft=Object.fromEntries(new FormData($('#hours-form')));$('#hours-draft').textContent='Chưa lưu thay đổi';}
  if (event.target.id === 'card-search') {
    search = event.target.value;
    renderCards();
  }
});
// Dùng ràng buộc HTML hiện có; hiển thị lỗi tiếng Việt cạnh đúng ô nhập.
function showFieldError(input){
  if(!input.form||!input.willValidate)return;
  for(let details=input.closest('details');details;details=details.parentElement?.closest('details'))details.open=true;
  const validity=input.validity;
  const message=validity.valueMissing?'Vui lòng điền hoặc chọn mục này.':validity.tooShort?'Nhập ít nhất '+input.minLength+' ký tự.':validity.typeMismatch?'Định dạng chưa đúng.':validity.patternMismatch?'Nhập đúng định dạng được yêu cầu.':validity.rangeUnderflow?'Giá trị tối thiểu là '+input.min+'.':validity.rangeOverflow?'Giá trị tối đa là '+input.max+'.':validity.stepMismatch?'Giá trị chưa đúng bước số được yêu cầu.':validity.badInput?'Vui lòng nhập số hợp lệ.':'';
  let hint=input.parentElement.querySelector('[data-input-error]');
  if(!hint){hint=document.createElement('small');hint.className='field-error';hint.dataset.inputError='';hint.id='input-error-'+(++fieldErrorId);input.insertAdjacentElement('afterend',hint);input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),hint.id].filter(Boolean).join(' '));}
  hint.textContent=message;input.setAttribute('aria-invalid',String(!!message));input.setCustomValidity(message);
}
document.addEventListener('invalid',event=>showFieldError(event.target),true);
document.addEventListener('input',event=>{const input=event.target;if(!input.form||!input.setCustomValidity)return;input.setCustomValidity('');if(input.getAttribute('aria-invalid')==='true')showFieldError(input);});
document.addEventListener('change',event=>{const input=event.target;if(!input.form||!input.setCustomValidity)return;input.setCustomValidity('');if(input.getAttribute('aria-invalid')==='true')showFieldError(input);});
$('#modal-close').onclick=()=>$('#modal').close();
$('#more-close').onclick=()=>$('#more-menu').close();
$('#toast-close').onclick=()=>{clearTimeout(toastTimer);$('#toast').classList.remove('show');};
$('#toast').addEventListener('mouseenter',()=>clearTimeout(toastTimer));
$('#toast').addEventListener('focusin',()=>clearTimeout(toastTimer));
$('#sidebar-toggle').onclick=()=>{const compact=$('#shell').classList.toggle('is-rail');$('#sidebar-toggle').setAttribute('aria-expanded',String(!compact));$('#sidebar-toggle').setAttribute('aria-label',compact?'Mở rộng điều hướng':'Thu gọn điều hướng');};
document.addEventListener('click',event=>{const link=event.target.closest('[data-settings-anchor]');if(link){event.preventDefault();const target=document.getElementById(link.dataset.settingsAnchor);target?.scrollIntoView({block:'start'});if(target){target.tabIndex=-1;target.focus({preventScroll:true});}}if(event.target.closest('#more-navigation a'))$('#more-menu').close();});
$('#sound').onclick=async()=>{if(soundEnabled){soundEnabled=false;$('#sound').textContent='Bật âm thanh';await audio?.suspend();return;}try{audio ||= new (window.AudioContext||window.webkitAudioContext)();await audio.resume();soundEnabled=true;$('#sound').textContent='Âm thanh đang bật';beep();}catch{toast('Trình duyệt chưa cho phép âm thanh. Thử bấm lại hoặc kiểm tra cài đặt.');}};
$('#notifications').onclick=async()=>{if(!('Notification'in window))return toast('Trình duyệt này chưa hỗ trợ thông báo. Hãy theo dõi chấm đỏ trong app.');const permission=await Notification.requestPermission();$('#notifications').textContent=permission==='granted'?'Thông báo đang bật':'Chưa bật thông báo';if(permission!=='granted')toast('Thông báo chưa được cho phép. Có thể bật lại trong cài đặt trình duyệt.');};
$('#logout').onclick=async()=>{try{await api('/logout','POST',{});events?.close();state=null;audio?.suspend();soundEnabled=false;showLogin();}catch(e){toast(e.message);}};
$('#logout-mobile').onclick=()=>$('#logout').click();
window.addEventListener('hashchange',()=>{view=currentView();search='';$('#more-menu').close();if(state){renderNav();render();$('#main').focus({preventScroll:true});}});
window.addEventListener('pagehide',()=>events?.close());
window.addEventListener('pageshow',()=>{if(csrf&&events?.readyState===2)subscribe();});
async function init(){
  try{const auth=await api('/auth');if(!auth.configured)$('#login-error').textContent='Chưa cấu hình tài khoản. Điền ADMIN_USERNAME, ADMIN_PASSWORD và SESSION_SECRET trong .env, rồi chạy lại npm start.';if(auth.authenticated){csrf=auth.csrf;$('#login').hidden=true;$('#shell').hidden=false;view=currentView();await load();subscribe();}if('Notification'in window&&Notification.permission==='granted')$('#notifications').textContent='Thông báo đang bật';if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});}catch{ $('#login-error').textContent='Chưa kết nối được máy chủ. Hãy chạy npm start rồi tải lại trang.';}
}
init();
