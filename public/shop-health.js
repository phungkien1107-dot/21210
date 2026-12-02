const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const platforms={shopee:'Shopee',tiktok:'TikTok Shop'};
const sections={overview:'Tổng quan',products:'Sản phẩm',orders:'Đơn hàng',finance:'Tài chính'};
const missing='Chưa có dữ liệu';
const types={actual:'Thực tế',estimated:'Dự kiến',unavailable:'Chưa có dữ liệu'};
const qualities={full:'Đầy đủ',partial:'Một phần',unverified:'Chưa xác minh',error:'Nguồn đang lỗi'};
const statusNames={unverified:'Chưa xác minh',unsupported:'Chưa hỗ trợ tự động',disconnected:'Đã ngắt kết nối',ready:'Sẵn sàng',error:'Lỗi đồng bộ',network_error:'Lỗi mạng',session_expired:'Hết phiên',permission_denied:'Thiếu quyền',captcha:'Cần xác thực CAPTCHA'};
const datasetNames={orders:'đơn hàng',orderItems:'dòng sản phẩm',inventory:'tồn kho',settlements:'quyết toán'};
const number=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const axisNumber=new Intl.NumberFormat('vi-VN',{notation:'compact',maximumFractionDigits:1});
const currencies=new Set(Intl.supportedValuesOf('currency'));
const finite=Number.isFinite;
const key=shop=>JSON.stringify([shop.platform,shop.shopId]);
function time(value){
  const date=new Date(value);
  return value&&finite(date.valueOf())?new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(date):missing;
}
function format(value,unit){
  if(!finite(value))return missing;
  if(unit==='percent')return number.format(value)+'%';
  if(currencies.has(unit)){
    try{return new Intl.NumberFormat('vi-VN',{style:'currency',currency:unit}).format(value);}catch{return number.format(value)+' '+unit;}
  }
  return number.format(value);
}
function badge(metric){
  if(!metric)return '<span class="health-tag">Chưa hỗ trợ</span>';
  return '<span class="health-tag">'+escape(types[metric.type]||'Chưa xác minh')+
    (metric.completeness&&metric.completeness!=='full'?' · '+escape(qualities[metric.completeness]||metric.completeness):'')+'</span>';
}
function metadata(metric){
  if(!metric)return '<p class="muted">API chưa cung cấp chỉ số này.</p>';
  const sources=(metric.source||[]).flatMap(source=>typeof source==='string'?[source]:(source.sources||[]));
  return '<details class="health-meta"><summary>Cách tính và nguồn</summary><p>'+escape(metric.definition)+'</p><p>Nguồn '+escape([...new Set(sources)].map(source=>source==='normalized-v1'?'Dữ liệu đồng bộ 2121, chưa xác minh với sàn':source).join(', ')||'chưa xác định')+
    ' · Cập nhật '+escape(time(metric.updatedAt))+'</p></details>';
}
function metricHtml(label,metric,change,large=false){
  const value=format(metric?.value,metric?.unit);
  const growth=finite(change?.value)?'<span class="health-change" data-direction="'+(change.value>0?'up':'down')+'">'+(change.value>0?'+':'')+escape(format(change.value,'percent'))+' so với kỳ trước</span>':'';
  const digits=finite(metric?.value)?'<span class="sr-only">'+escape(value)+'</span><span class="health-counter-visual" aria-hidden="true" data-counter-value="'+metric.value+'" data-counter-unit="'+escape(metric.unit)+'">'+escape(value)+'</span>':escape(value);
  return '<div class="health-metric '+(large?'health-main-metric':'')+'"><span>'+escape(label)+'</span><strong class="'+(metric?.value<0?'health-loss':'')+'">'+digits+'</strong>'+badge(metric)+(metric?.period?.asOf?'<small class="muted">Tạm tính đến '+escape(time(metric.period.asOf))+'</small>':'')+growth+metadata(metric)+'</div>';
}
function table(headings,rows,emptyMessage=missing){
  return '<div class="health-table-wrap" tabindex="0"><table><thead><tr>'+headings.map(label=>'<th scope="col">'+escape(label)+'</th>').join('')+'</tr></thead><tbody>'+
    (rows.length?rows.map(row=>'<tr>'+row.map((cell,index)=>'<'+(index?'td':'th scope="row"')+'>'+cell+'</'+(index?'td':'th')+'>').join('')+'</tr>').join(''):
      '<tr><td colspan="'+headings.length+'" class="muted">'+escape(emptyMessage)+'</td></tr>')+'</tbody></table></div>';
}
function trend(shop,kind){
  const rows=shop.metrics.dailySeries?.value;
  const title=kind==='orders'?'Đơn hàng theo ngày':'Doanh thu sau điều chỉnh theo ngày';
  const field=kind==='orders'?'orders':'adjustedRevenue',unit=kind==='orders'?'đơn':shop.currency;
  if(!Array.isArray(rows))return '<p class="health-empty">Chưa đủ dữ liệu để vẽ biểu đồ.</p>';
  const points=rows.map((row,index)=>({row,index,value:row[field]?.value}));
  const valid=points.filter(point=>finite(point.value));
  const records=rows.map(row=>[escape(row.date),escape(format(row.orders?.value,'order')),escape(format(row.adjustedRevenue?.value,shop.currency))]);
  let plot='<p class="health-empty">Chưa đủ dữ liệu để vẽ biểu đồ.</p>';
  if(valid.length>=2){
    const low=Math.min(0,...valid.map(point=>point.value)),high=Math.max(0,...valid.map(point=>point.value)),span=high-low||1;
    const x=index=>48+index/Math.max(1,rows.length-1)*650,y=value=>175-(value-low)/span*140;
    const segments=[];let segment=[];
    for(const point of points){
      if(finite(point.value))segment.push(x(point.index)+','+y(point.value));
      else if(segment.length){segments.push(segment);segment=[];}
    }
    if(segment.length)segments.push(segment);
    plot='<svg class="health-trend" viewBox="0 0 730 210" role="img" aria-label="'+escape(title)+'">'+
      '<path class="health-axis" d="M48 25V175H700"/><path class="health-grid" d="M48 35H700M48 105H700"/>'+
      '<text x="4" y="39">'+escape(axisNumber.format(high))+'</text><text x="4" y="179">'+escape(axisNumber.format(low))+'</text>'+
      segments.map(segment=>'<polyline points="'+segment.join(' ')+'"/>').join('')+
      valid.map(point=>'<circle tabindex="0" aria-label="'+escape(point.row.date+' · '+format(point.value,kind==='orders'?'order':shop.currency))+'" cx="'+x(point.index)+'" cy="'+y(point.value)+'" r="4"><title>'+escape(point.row.date+' · '+format(point.value,kind==='orders'?'order':shop.currency))+'</title></circle>').join('')+
      '<text x="48" y="203">'+escape(rows[0].date)+'</text><text x="698" y="203" text-anchor="end">'+escape(rows.at(-1).date)+'</text></svg>';
  }
  return '<figure class="health-figure"><figcaption>'+escape(title)+' · '+escape(unit||'chưa rõ tiền tệ')+'</figcaption>'+plot+
    '<p class="muted">Theo ngày tạo đơn, giờ Việt Nam. Đoạn thiếu dữ liệu được để trống.</p>'+badge(shop.metrics.dailySeries)+
    '<details><summary>Bảng số liệu theo ngày</summary>'+table(['Ngày','Đơn hàng','Doanh thu sau điều chỉnh'],records)+'</details></figure>';
}
function orderBars(shop){
  const values=[['Đơn hủy',shop.metrics.cancelledOrders],['Đơn hoàn',shop.metrics.returnedOrders]];
  if(values.some(([,metric])=>!finite(metric?.value)))return '<p class="health-empty">Chưa đủ dữ liệu để vẽ biểu đồ hủy/hoàn.</p>';
  const max=Math.max(1,...values.map(([,metric])=>metric.value));
  return '<div class="health-bars">'+values.map(([label,metric])=>'<div><span>'+label+'</span><meter min="0" max="'+max+'" value="'+metric.value+'"></meter><strong>'+escape(format(metric.value,'order'))+'</strong></div>').join('')+'</div><p class="muted">Số đơn trong cùng kỳ tạo đơn. Trạng thái hoàn dựa trên cấu hình nguồn.</p>';
}
function alertText(alert){
  const names={
    low_stock:'SKU '+alert.skuId+' còn '+format(alert.value,'item')+' sản phẩm, dưới ngưỡng '+alert.threshold+'.',
    fast_selling_low_stock:'SKU '+alert.skuId+' bán nhanh và tồn thấp. Dự kiến còn '+format(alert.daysOfStock)+' ngày hàng theo kỳ đang xem.',
    cancellationRate_increased:'Tỷ lệ hủy tăng '+format(alert.value,'percent')+' so với kỳ trước.',
    returnRate_increased:'Tỷ lệ hoàn tăng '+format(alert.value,'percent')+' so với kỳ trước.',
    stale_data:'Dữ liệu '+(datasetNames[alert.dataset]||alert.dataset)+' cần được cập nhật.',
    settlement_mismatch:'Quyết toán chênh '+format(alert.value,alert.unit)+' so với đối chiếu. Cần kiểm tra.',
    refund_exceeds_gross:'Có khoản hoàn tiền vượt giá trị đặt hàng.',
    missing_cost:'Cần bổ sung giá vốn theo SKU và ngày áp dụng.',
    missing_financial_data:'Thiếu phí hoặc định nghĩa quyết toán.',
    missing_inventory:'Có SKU chưa biết số lượng tồn kho.'
  };
  return alert.message||names[alert.code]||'Cần kiểm tra dữ liệu nguồn.';
}

/* Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416 */
export function createHealthWorkspace(api,{analyze=payload=>api('/shop-health/analysis','POST',payload)}={}){
  const element=document.createElement('div');element.className='health-workspace';
  element.innerHTML='<header class="health-header"><p class="health-description">Số liệu giữ nguyên định nghĩa và mức độ đầy đủ của nguồn.</p><div class="health-actions"><button type="button" data-health-action="sync">Hướng dẫn đồng bộ</button><button type="button" class="primary" data-health-action="refresh">Tải lại số liệu</button></div></header>'+
    '<div class="health-filter-toolbar"><button type="button" data-health-action="filters" aria-haspopup="dialog" aria-expanded="false">Bộ lọc</button><span data-filter-summary></span></div><div data-filter-home><form class="health-filters"><label>Sàn<select name="platform"><option value="">Tất cả sàn</option><option value="shopee">Shopee</option><option value="tiktok">TikTok Shop</option></select></label>'+
    '<label>Shop<select name="shop"><option value="">Tất cả shop</option></select></label><label>Thời gian<select name="range"><option value="today">Hôm nay</option><option value="7d" selected>7 ngày</option><option value="30d">30 ngày</option><option value="custom">Tùy chọn</option></select></label>'+
    '<label data-custom hidden>Từ ngày<input type="date" name="from"></label><label data-custom hidden>Đến ngày<input type="date" name="to"></label><button type="submit">Áp dụng</button></form></div><dialog class="health-filter-sheet bottom-sheet" aria-labelledby="health-filter-title"><div class="modal-header"><h2 id="health-filter-title">Lọc số liệu cửa hàng</h2><button type="button" class="icon-button" data-health-action="close-filters" aria-label="Đóng bộ lọc">×</button></div><div data-filter-slot></div><p class="small muted">Giờ Việt Nam. Chọn Áp dụng để tải đúng phạm vi.</p></dialog>'+
    '<div class="health-connection-strip"><span data-connection-status>Đang tải kết nối…</span><button type="button" class="text-button" data-health-action="connections">Quản lý kết nối</button></div>'+
    '<details class="health-connections"><summary>Cài đặt và quản lý kết nối</summary><p>Trong chrome://extensions hoặc edge://extensions, bật chế độ nhà phát triển và tải thư mục extension trong mã nguồn 2121. Thêm ID vào SYNC_EXTENSION_IDS của backend rồi khởi động lại.</p><p><a href="/sync-connect.html" target="_blank" rel="noopener noreferrer">Mở trang ghép nối 2121</a>. Nhập mã dùng một lần trong popup Extension.</p><p class="health-sync-note">Chưa hỗ trợ gửi lệnh đồng bộ từ app. Dùng “Cập nhật ngay” trong popup Extension. Adapter Shopee/TikTok hiện chưa hỗ trợ đọc tự động và nhập báo cáo chưa được xác minh định dạng.</p><div data-connections-list></div></details>'+
    '<nav class="health-nav u416-tl" role="tablist" aria-label="Mục Sức khỏe cửa hàng">'+Object.entries(sections).map(([id,label])=>'<button type="button" class="u416-tab" id="health-tab-'+id+'" role="tab" aria-controls="health-panel" data-section="'+id+'">'+label+'</button>').join('')+'</nav>'+
    '<div class="health-feedback" role="status" aria-live="polite"></div><p class="health-period muted"></p><div data-health-body id="health-panel" role="tabpanel" tabindex="0"></div>';
  const q=selector=>element.querySelector(selector),form=q('.health-filters');
  const filterSheet=q('.health-filter-sheet');
  const filterFeedback=document.createElement('p');filterFeedback.className='health-feedback';filterFeedback.setAttribute('role','status');filterSheet.append(filterFeedback);
  filterSheet.addEventListener('close',()=>{q('[data-filter-home]')?.append(form);q('[data-health-action="filters"]')?.setAttribute('aria-expanded','false');});
  let shops=[],data=null,section='overview',request=0,disposed=false,busy=false,loadedFilter=null,statsError='';
  let chartKind='revenue',productSearch='',productFilter='all',productSort='quantity',financeShop='';
  let ai={status:'not_analyzed'},aiEpoch=0;
  let syncRefreshTimer;
  let orderSearch='',orderStatus='',orderPage=1,orderResult=null,orderRequest=0,orderTimer,ordersBusy=false,costRequest=0;
  const costCache=new Map();
  const drafts=new Map();
  let counterFrame=0,counterTargets=new Map(),counterNodes=[];
  function stopCounters(){
    cancelAnimationFrame(counterFrame);counterFrame=0;
    for(const item of counterNodes)item.node.textContent=item.text;
    counterNodes=[];
  }
  // Chỉ nội suy chữ hiển thị; dữ liệu gốc và nội dung đọc màn hình luôn là số cuối.
  function revealCounters(){
    const previous=counterTargets;counterTargets=new Map();
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    for(const [index,node] of [...element.querySelectorAll('[data-counter-value]')].entries()){
      const value=Number(node.dataset.counterValue),unit=node.dataset.counterUnit;
      const id=loadedFilter+'|'+section+'|'+index+'|'+node.closest('.health-metric').firstElementChild.textContent;
      const from=previous.get(id)??0;counterTargets.set(id,value);
      if(index<12&&from!==value&&!reduced.matches&&element.isConnected&&!document.hidden){
        const print=currencies.has(unit)?new Intl.NumberFormat('vi-VN',{style:'currency',currency:unit}).format:unit==='percent'?value=>number.format(value)+'%':value=>number.format(Math.round(value));
        node.style.minHeight=node.offsetHeight+'px';counterNodes.push({node,value,from,print,text:node.textContent});
      }
    }
    if(!counterNodes.length)return;
    const start=performance.now();
    const tick=now=>{
      if(disposed||!element.isConnected||document.hidden||reduced.matches){stopCounters();return;}
      const progress=Math.min(1,(now-start)/560),ease=1-Math.pow(1-progress,3);
      for(const item of counterNodes)item.node.textContent=item.print(item.from+(item.value-item.from)*ease);
      if(progress<1)counterFrame=requestAnimationFrame(tick);else stopCounters();
    };
    counterFrame=requestAnimationFrame(tick);
  }
  const currentFilter=()=>Object.fromEntries(new FormData(form));
  function queryFor(filter){
    const query=new URLSearchParams({range:filter.range,topBy:productSort==='revenue'?'revenue':'quantity'});
    if(filter.platform)query.set('platform',filter.platform);
    const shop=shops.find(shop=>key(shop)===filter.shop);
    if(shop){query.set('platform',shop.platform);query.set('shopId',shop.shopId);}
    if(filter.range==='custom'){query.set('from',filter.from);query.set('to',filter.to);}
    return query;
  }
  function message(value,error=false){const feedback=element.querySelector(':scope > .health-feedback');feedback.textContent=value;feedback.classList.toggle('health-error',error);if(filterSheet.open){filterFeedback.textContent=value;filterFeedback.classList.toggle('health-error',error);}}
  function shopOptions(){
    const saved=form.elements.shop.value;
    form.elements.shop.innerHTML='<option value="">Tất cả shop</option>'+shops.filter(shop=>!form.elements.platform.value||shop.platform===form.elements.platform.value).map(shop=>'<option value="'+escape(key(shop))+'">'+escape(shop.shopName)+'</option>').join('');
    if([...form.elements.shop.options].some(option=>option.value===saved))form.elements.shop.value=saved;
  }
  function connectionPanel(){
    q('[data-filter-summary]').textContent=(form.elements.shop.selectedOptions[0]?.textContent||'Tất cả shop')+' · '+form.elements.range.selectedOptions[0].textContent;
    const filter=currentFilter(),visible=shops.filter(shop=>(!filter.platform||shop.platform===filter.platform)&&(!filter.shop||key(shop)===filter.shop));
    q('[data-connection-status]').textContent=visible.length?visible.map(shop=>(platforms[shop.platform]||shop.platform)+' · '+shop.shopName+' · '+(statusNames[shop.connectionStatus]||shop.connectionStatus)).join('   /   '):'Chưa có shop kết nối.';
    q('[data-connections-list]').innerHTML=shops.map((shop,index)=>'<div class="health-connection-row"><div><strong>'+escape(shop.shopName)+'</strong><small>'+escape(platforms[shop.platform]||shop.platform)+' · '+escape(shop.shopId)+' · '+escape(statusNames[shop.connectionStatus]||shop.connectionStatus)+'</small></div><div class="health-actions"><button type="button" data-health-action="revoke" data-index="'+index+'">Ngắt kết nối</button><button type="button" data-health-action="delete" data-index="'+index+'">Xóa dữ liệu shop</button></div></div>').join('')||'<p class="muted">Ghép nối Extension để bắt đầu nhận dữ liệu.</p>';
  }
  function shopHeading(shop){
    const updated=Object.values(shop.metrics).map(metric=>metric.updatedAt).filter(Boolean).sort().at(-1);
    return '<div class="health-shop-heading"><h2>'+escape(shop.shopName)+'</h2><span>'+escape(platforms[shop.platform]||shop.platform)+
      '<small>Cập nhật nguồn '+escape(time(updated))+'</small>'+((shop.alerts||[]).some(alert=>alert.code==='stale_data')?'<small>Cần bổ sung hoặc cập nhật nguồn</small>':'')+'</span></div>';
  }
  function hero(shop){
    return '<section class="health-hero">'+shopHeading(shop)+metricHtml('Doanh thu sau điều chỉnh',shop.metrics.adjustedRevenue,shop.changes.adjustedRevenue,true)+
      '<div class="health-hero-secondary">'+metricHtml('Quyết toán thực tế',shop.metrics.actualSettlement)+metricHtml('Lợi nhuận dự kiến',shop.metrics.profit)+'</div></section>';
  }
  function aiPanel(){
    const context=data?.analysis;
    const empty=!context?.eligible;
    const state=empty&&ai.status==='not_analyzed'?'insufficient':ai.status;
    const captions={not_analyzed:'Chưa phân tích',loading:'Đang phân tích…',stale:'Kết quả phân tích đã cũ',insufficient:'Chưa đủ dữ liệu phân tích',error:'Chưa phân tích được',ready:'Phân tích gần nhất'};
    const priorities={high:'Ưu tiên cao',watch:'Cần theo dõi',opportunity:'Cơ hội cải thiện',missing:'Thiếu dữ liệu'};
    const factMap=new Map((context?.facts||[]).map(fact=>[fact.id,fact]));
    const evidenceHtml=facts=>'<ul class="health-ai-evidence">'+facts.map(fact=>{
      const shop=data.shops.find(shop=>shop.platform===fact.target.platform&&shop.shopId===fact.target.shopId);
      const value=Array.isArray(fact.value)?fact.code==='channel_comparison'?fact.value.map(row=>(platforms[row.platform]||row.platform)+' · Doanh thu '+format(row.revenue,fact.unit)+' · '+format(row.orders,'order')+' đơn · Lợi nhuận '+format(row.profit,fact.unit)).join(' / '):
        fact.value.map((row,index)=>(index+1)+'. '+format(row.value,fact.unit)).join(' · '):format(fact.value,fact.unit);
      return '<li><span>'+escape(shop?.shopName||'Shop')+(fact.target.skuId?' · SKU '+escape(fact.target.skuId):'')+' · '+escape(fact.label)+'</span><strong>'+escape(value)+'</strong><small>'+escape(qualities[fact.completeness]||fact.completeness)+' · '+escape(time(fact.updatedAt))+'</small></li>';
    }).join('')+'</ul>';
    const program=(context?.findings||[]).slice(0,3).map((finding,index)=>'<li class="health-ai-priority-'+finding.priority+'"><strong>'+escape(finding.title)+'</strong><span class="health-tag">'+escape(priorities[finding.priority])+'</span>'+
      evidenceHtml(finding.evidenceIds.map(id=>factMap.get(id)).filter(Boolean))+'<p>'+escape(finding.action)+'</p><button type="button" data-health-action="finding-target" data-index="'+index+'">Xem chi tiết</button></li>').join('');
    let content='<p class="muted">'+(empty?'Cần bổ sung dữ liệu trước khi phân tích.':context?.findings?.length?'Các vấn đề được chương trình phát hiện từ số liệu đang xem.':'Hệ thống chưa phát hiện vấn đề vượt ngưỡng theo dõi trong dữ liệu hiện có.')+'</p>'+
      (program?(state==='ready'?'<details class="health-program-findings"><summary>Dữ kiện hệ thống cập nhật</summary>':'<div class="health-program-findings"><h3>Hệ thống phát hiện</h3>')+
        '<ol class="health-ai-issues">'+program+'</ol>'+(state==='ready'?'</details>':'</div>'):'');
    if(ai.result){
      const result=ai.result;
      content+='<details class="health-ai-result" '+(state==='ready'?'open':'')+'><summary>'+(state==='ready'?'Nhận xét của AI':'Nhận xét AI trước đó cần đối chiếu lại')+'</summary><p>'+escape(result.overallAssessment)+'</p><details><summary>Căn cứ nhận định tổng quan</summary>'+evidenceHtml(result.overallEvidence||[])+'</details>'+
        '<ol class="health-ai-issues">'+(result.insights||[]).slice(0,3).map((issue,index)=>'<li class="health-ai-priority-'+issue.priority+'"><strong>'+escape(issue.title)+'</strong><span class="health-tag">'+escape(priorities[issue.priority])+'</span><p>'+escape(issue.observation)+'</p>'+
        evidenceHtml(issue.evidence||[])+'<p><strong>Ảnh hưởng có thể có</strong> · '+escape(issue.impact)+'</p><p><strong>Việc cần làm</strong> · '+escape(issue.recommendedAction)+'</p><small>'+escape(issue.uncertainty)+'</small>'+
        (['products','orders','finance'].includes(issue.target?.section)?'<button type="button" data-health-action="ai-target" data-index="'+index+'">Xem chi tiết</button>':'')+'</li>').join('')+'</ol>'+
        ((result.positiveSignals||[]).length?'<h3>Tín hiệu tích cực</h3>'+result.positiveSignals.map(signal=>'<p>'+escape(signal.text)+'</p>'+evidenceHtml(signal.evidence||[])).join(''):'')+
        ((result.missingData||[]).length?'<h3>Cần bổ sung</h3><ul>'+result.missingData.map(fact=>'<li>'+escape(fact.label)+'</li>').join('')+'</ul>':'')+
        '<small>Phân tích '+escape(time(result.generatedAt))+' · Kỳ '+escape(result.period.from)+' – '+escape(result.period.to)+'</small></details>';
    }
    if(state==='error')content+='<p class="health-error">'+escape(ai.error||'Dịch vụ AI chưa phản hồi. Hãy thử lại khi sẵn sàng.')+'</p>';
    return '<aside class="health-ai" data-ai-state="'+escape(state)+'"><div class="health-section-head"><h2>Trợ lý kinh doanh AI</h2><span class="health-tag">'+escape(captions[state]||'Chưa phân tích')+'</span></div>'+content+
      '<p class="health-ai-cost">'+escape(context?.notice||'Chưa nhận được trạng thái dịch vụ phân tích.')+'</p>'+
      '<details><summary>Ngưỡng theo dõi</summary><p class="muted">Ngưỡng nội bộ, không phải chuẩn chung của ngành.</p>'+
      (context?.thresholds?'<ul><li>Mỗi kỳ cần ít nhất '+escape(context.thresholds.minimumOrders)+' đơn để xét biến động.</li><li>Tỷ lệ hủy/hoàn tăng từ '+escape(context.thresholds.rateIncreasePoints)+' điểm phần trăm để theo dõi.</li><li>Doanh thu thay đổi từ '+escape(context.thresholds.revenueChangePct)+'% để đối chiếu.</li><li>Dự kiến tồn dưới '+escape(context.thresholds.stockCoverDays)+' ngày để kiểm tra nhập hàng.</li><li>Cần ít nhất '+escape(context.thresholds.minimumSkuUnits)+' sản phẩm và một ngày quan sát trước khi nâng ưu tiên theo tốc độ bán.</li></ul>':'')+'</details>'+
      '<button type="button" data-health-action="analyze" '+(!analyze||!context?.enabled||empty||state==='loading'||busy||loadedFilter!==JSON.stringify(currentFilter())?'disabled':'')+' title="Phân tích dữ kiện của đúng phạm vi đang xem">'+(ai.result?'Cập nhật phân tích':'Phân tích AI')+'</button></aside>';
  }
  function productRows(shop,lowOnly=false){
    if(!shop)return [];
    if(lowOnly)return (shop.metrics.lowStock?.value||[]).map(row=>({shop,skuId:row.skuId,name:row.skuId,quantity:null,revenue:null,stock:row.availableStock,observedAt:row.observedAt,kind:'stock'}));
    return (shop.metrics.topProducts?.value||[]).map(row=>({shop,productId:row.productId,name:row.productName||row.productId,quantity:row.quantity,revenue:row.revenue,stock:null,kind:'product'}));
  }
  function productsTable(rows,limit){
    return table(['Sản phẩm / SKU','Shop · Sàn','Đã bán','Doanh thu dòng hàng','Tồn kho','Dữ liệu'],rows.slice(0,limit||rows.length).map(row=>[
      '<button type="button" class="health-link" data-health-action="product-detail" data-shop="'+escape(key(row.shop))+'" data-code="'+escape(row.skuId||row.productId)+'">'+escape(row.name)+'</button>',
      escape(row.shop.shopName)+'<small>'+escape(platforms[row.shop.platform])+'</small>',escape(format(row.quantity,'item')),escape(format(row.revenue,row.shop.currency)),escape(format(row.stock,'item')),badge(row.kind==='stock'?row.shop.metrics.lowStock:row.shop.metrics.topProducts)
    ]),'Chưa có dữ liệu sản phẩm phù hợp.');
  }
  function channelPanel(){
    const rows=data.shops;
    if(!rows.length)return '';
    const comparable=data.crossShopComparisonAvailable;
    const totals={};
    if(comparable)for(const shop of rows){
      totals[shop.platform] ||= {revenue:0,orders:0};
      totals[shop.platform].revenue+=shop.metrics.adjustedRevenue.value;totals[shop.platform].orders+=shop.metrics.orders.value;
    }
    const grand=comparable?Object.values(totals).reduce((sum,row)=>sum+row.revenue,0):null;
    const lines=comparable?Object.entries(totals).map(([platform,row])=>[escape(platforms[platform]),escape(format(row.revenue,rows[0].currency)),escape(format(row.orders,'order')),escape(format(grand>0?row.revenue/grand*100:null,'percent'))]):
      rows.map(shop=>[escape(shop.shopName)+'<small>'+escape(platforms[shop.platform])+'</small>',escape(format(shop.metrics.adjustedRevenue.value,shop.currency)),escape(format(shop.metrics.orders.value,'order')),missing]);
    return '<aside class="health-channel"><h2>Hiệu quả kênh bán</h2>'+table(['Kênh / shop','Doanh thu','Đơn','Tỷ trọng'],lines)+
      (!comparable?'<p class="muted">Tỷ trọng chờ dữ liệu cùng tiền tệ, định nghĩa và mức bao phủ tương đương.</p>':'')+'</aside>';
  }
  function overview(){
    const heroHtml=data.shops.map(hero).join('');
    const compact=data.shops.map(shop=>'<section class="health-summary">'+shopHeading(shop)+'<div class="health-small-metrics">'+metricHtml('Đơn hàng',shop.metrics.orders,shop.changes.orders)+metricHtml('Đơn hủy',shop.metrics.cancelledOrders)+metricHtml('Đơn hoàn',shop.metrics.returnedOrders)+
      metricHtml('SKU tồn thấp',shop.metrics.lowStock?{...shop.metrics.lowStock,value:Array.isArray(shop.metrics.lowStock.value)?shop.metrics.lowStock.value.length:null}:null)+'</div></section>').join('');
    const best=data.shops.flatMap(shop=>productRows(shop)),attention=data.shops.flatMap(shop=>productRows(shop,true));
    return '<div class="health-lead"><div class="health-hero-stack">'+heroHtml+'</div>'+aiPanel()+'</div>'+compact+
      '<section class="health-notices"><h2>Việc cần chú ý</h2>'+alertsHtml()+'</section>'+
      '<div class="health-performance"><section class="health-trends"><div class="health-section-head"><h2>Hiệu quả kinh doanh</h2><label class="health-inline-label">Hiển thị<select data-chart><option value="revenue" '+(chartKind==='revenue'?'selected':'')+'>Doanh thu</option><option value="orders" '+(chartKind==='orders'?'selected':'')+'>Đơn hàng</option></select></label></div>'+
      data.shops.map(shop=>'<h3>'+escape(shop.shopName)+'</h3>'+trend(shop,chartKind)).join('')+'</section>'+channelPanel()+'</div>'+
      '<div class="health-highlights"><section><div class="health-section-head"><h2>Sản phẩm bán chạy theo shop</h2><button type="button" data-section="products">Xem tất cả</button></div>'+productsTable(best,5)+
      (best.length>5?'<p class="muted">Đang hiển thị 5 dòng theo thứ tự shop. Xem chi tiết từng shop để đối chiếu.</p>':'')+'</section>'+
      '<section><div class="health-section-head"><h2>Sản phẩm cần chú ý</h2><button type="button" data-health-action="low-products">Xem tất cả</button></div>'+productsTable(attention,5)+'</section></div>';
  }
  function alertsHtml(){
    const alerts=data.shops.flatMap(shop=>(shop.alerts||[]).map(alert=>({shop,alert})));
    return alerts.length?'<ul>'+alerts.map(({shop,alert})=>'<li><strong>'+escape(shop.shopName)+'</strong> · '+escape(alertText(alert))+'</li>').join('')+'</ul>':'<p class="muted">Chưa có cảnh báo từ dữ liệu hiện tại.</p>';
  }
  function filteredProducts(){
    let rows=data.shops.flatMap(shop=>productFilter==='low'?productRows(shop,true):productRows(shop));
    const term=productSearch.trim().toLocaleLowerCase('vi');
    rows=rows.filter(row=>[row.name,row.skuId,row.productId,row.shop.shopName].some(value=>value?.toLocaleLowerCase('vi').includes(term)));
    rows.sort((a,b)=>(finite(b[productSort])?b[productSort]:-Infinity)-(finite(a[productSort])?a[productSort]:-Infinity));
    return rows;
  }
  function products(){
    const rows=filteredProducts();
    return '<section class="health-detail-section"><div class="health-section-head"><h2>Hiệu quả sản phẩm</h2><p class="muted">Dữ liệu top 5 theo shop và SKU tồn thấp.</p></div>'+
      '<div class="health-product-controls"><label>Tìm sản phẩm / SKU<input type="search" data-product-search value="'+escape(productSearch)+'"></label><label>Nhóm<select data-product-filter><option value="all">Bán chạy đang có</option><option value="low" '+(productFilter==='low'?'selected':'')+'>Tồn kho thấp</option></select></label>'+
      '<label>Sắp xếp<select data-product-sort><option value="quantity">Số lượng bán</option><option value="revenue" '+(productSort==='revenue'?'selected':'')+'>Doanh thu</option><option value="stock" '+(productSort==='stock'?'selected':'')+'>Tồn kho</option></select></label></div>'+
      '<div data-product-table>'+productsTable(rows)+'</div><p class="health-support-note">API chưa cung cấp toàn bộ SKU, ảnh sản phẩm và ánh xạ sản phẩm sàn với catalog 2121. Dòng tồn thấp chưa thể ghép vào sản phẩm bán chạy nếu thiếu ánh xạ.</p><div data-product-detail></div></section>';
  }
  function orders(){
    return '<section class="health-detail-section"><h2>Đơn hàng trong kỳ</h2>'+data.shops.map(shop=>shopHeading(shop)+'<div class="health-small-metrics">'+metricHtml('Tổng đơn',shop.metrics.orders)+metricHtml('Hợp lệ',shop.metrics.validOrders)+metricHtml('Hủy',shop.metrics.cancelledOrders)+metricHtml('Hoàn một phần',shop.metrics.partialReturnedOrders)+metricHtml('Hoàn toàn bộ',shop.metrics.fullReturnedOrders)+'</div>'+orderBars(shop)).join('')+
      '<h3>Danh sách đơn hàng</h3><div class="health-product-controls"><label>Tìm mã đơn<input type="search" data-order-search value="'+escape(orderSearch)+'" placeholder="Nhập mã đơn"></label><label>Trạng thái<select data-order-status><option value="">Tất cả trạng thái</option>'+
      (orderResult?.statuses||[]).map(status=>'<option value="'+escape(status)+'" '+(status===orderStatus?'selected':'')+'>'+escape(status)+'</option>').join('')+'</select></label></div>'+
      '<div data-order-table>'+(orderResult?'<p class="muted">Danh sách lần tải thành công gần nhất.</p>'+orderTable(orderResult):'<p role="status">Đang tải danh sách đơn…</p>')+'</div></section>';
  }
  function orderTable(result){
    return table(['Mã đơn','Shop · Sàn','Thời gian tạo','Giá trị đặt hàng','Trạng thái','Dữ liệu'],result.rows.map(row=>[
      escape(row.orderId),escape(row.shopName)+'<small>'+escape(platforms[row.platform])+'</small>',escape(time(row.createdAt)),escape(format(row.grossAmount,row.currency)),escape(row.status||missing),
      escape(qualities[row.completeness]||'Chưa xác minh')+'<small>'+escape(time(row.updatedAt))+'</small>'
    ]),'Không tìm thấy đơn trong dữ liệu đã đồng bộ và bộ lọc đang chọn.')+
      '<div class="health-actions"><button type="button" data-health-action="orders-prev" '+(result.page<=1?'disabled':'')+'>Trang trước</button><span>Trang '+result.page+' · '+result.total+' đơn đã lưu phù hợp</span><button type="button" data-health-action="orders-next" '+(result.page*result.pageSize>=result.total?'disabled':'')+'>Trang sau</button></div><p class="muted">'+escape(result.definition)+'</p>';
  }
  async function loadOrders(){
    const id=++orderRequest,scope=loadedFilter,query=queryFor(JSON.parse(scope));
    ordersBusy=true;for(const button of element.querySelectorAll('[data-health-action="orders-prev"],[data-health-action="orders-next"]'))button.disabled=true;
    query.set('search',orderSearch);query.set('status',orderStatus);query.set('page',String(orderPage));query.set('pageSize','20');
    message('Đang tải danh sách đơn…');
    try{
      const result=await api('/shop-health/orders?'+query);
      if(disposed||id!==orderRequest||section!=='orders'||scope!==loadedFilter||!q('[data-order-table]'))return;
      orderResult=result;
      const select=q('[data-order-status]');
      select.innerHTML='<option value="">Tất cả trạng thái</option>'+result.statuses.map(status=>'<option value="'+escape(status)+'" '+(status===orderStatus?'selected':'')+'>'+escape(status)+'</option>').join('');
      if(orderStatus&&!result.statuses.includes(orderStatus)){const option=document.createElement('option');option.value=orderStatus;option.textContent=orderStatus;option.selected=true;select.append(option);}
      q('[data-order-table]').innerHTML=orderTable(result);
      message('Đã tải danh sách đơn trong dữ liệu đồng bộ.');
    }catch(error){
      if(!disposed&&id===orderRequest&&section==='orders'&&q('[data-order-table]'))message(error.message+' Danh sách chưa tải lại được.',true);
    }finally{if(id===orderRequest){ordersBusy=false;const prev=q('[data-health-action="orders-prev"]'),next=q('[data-health-action="orders-next"]');if(prev)prev.disabled=!orderResult||orderResult.page<=1;if(next)next.disabled=!orderResult||orderResult.page*orderResult.pageSize>=orderResult.total;}}
  }
  function finance(){
    const lines=[['Doanh số đặt hàng','grossSales'],['Doanh thu sau điều chỉnh','adjustedRevenue'],['Quyết toán thực tế','actualSettlement'],['Quyết toán dự kiến','expectedSettlement'],['Phí sàn đã quyết toán','fees'],['Điều chỉnh','adjustments'],['Giá vốn tiêu hao','costOfGoods'],['Chi phí ngoài quyết toán','outsideCosts'],['Lợi nhuận','profit']];
    return '<section class="health-detail-section"><h2>Đối chiếu tài chính</h2>'+data.shops.map(shop=>shopHeading(shop)+table(['Khoản mục','Giá trị','Tình trạng / cơ sở'],lines.map(([label,name])=>[escape(label),escape(format(shop.metrics[name]?.value,shop.currency)),badge(shop.metrics[name])+metadata(shop.metrics[name])]).concat(
      ['Hoàn tiền theo số tiền'].map(label=>[label,missing,'API chưa cung cấp tổng chi tiết.'])))+
      '<p class="health-support-note">'+escape(shop.metrics.profit?.definition||'Chưa chọn cơ sở tính lợi nhuận.')+'</p>'+
      (shop.metrics.profit?.missing?.length?'<details open><summary>Các khoản còn thiếu</summary><ul>'+[...new Set(shop.metrics.profit.missing)].map(text=>'<li>'+escape(text)+'</li>').join('')+'</ul></details>':'')+
      '<details><summary>Giả định và nguồn dữ liệu</summary><ul>'+[...(shop.assumptions||[]),...(shop.metrics.profit?.assumptions||[])].map(text=>'<li>'+escape(text)+'</li>').join('')+'</ul></details>'+
      '<details><summary>Chi tiết phí và quyết toán</summary>'+table(['Giao dịch','Mã đơn','Phí','Điều chỉnh','Trạng thái'],(shop.metrics.feeDetails?.value||[]).map(row=>[escape(row.settlementId),escape(row.orderId||'Chưa gắn đơn'),escape(format(row.fees,shop.currency)),escape(format(row.adjustments,shop.currency)),escape(row.settlementStatus)]))+'</details>').join('')+
      '<div class="health-cost-entry"><h2>Bổ sung giá vốn và chi phí</h2><label>Shop nhận dữ liệu<select data-finance-shop><option value="">Chọn một shop</option>'+data.shops.map(shop=>'<option value="'+escape(key(shop))+'" '+(financeShop===key(shop)?'selected':'')+'>'+escape(shop.shopName)+' · '+escape(platforms[shop.platform])+'</option>').join('')+'</select></label>'+
      '<p class="muted">Nhập 0 khi thực sự không phát sinh. Chi phí đã lưu được tải lại theo đúng shop, kỳ và tiền tệ.</p><div data-cost-forms>'+costForms()+'</div><p data-cost-message role="status"></p></div></section>';
  }
  function costForms(){
    const shop=data?.shops.find(shop=>key(shop)===financeShop);
    if(!shop)return '<p class="health-empty">Chọn một shop để nhập chi phí.</p>';
    const currencies=Intl.supportedValuesOf('currency'),period=data.current;
    const unitSelect=name=>'<label>Tiền tệ<select name="'+name+'" required><option value="">Chọn tiền tệ</option>'+currencies.map(unit=>'<option '+(unit===shop.currency?'selected':'')+'>'+unit+'</option>').join('')+'</select></label>';
    const moneyInput=(name,label)=>'<label>'+label+'<input type="number" name="'+name+'" min="0" step="any" required placeholder="Chưa nhập"></label>';
    return '<details><summary>Giá vốn theo SKU và ngày áp dụng</summary><form data-cost-form="sku"><div class="health-form-grid"><label>Mã SKU chính xác<input name="skuId" required maxlength="160"></label><label>Ngày bắt đầu áp dụng<input name="effectiveDate" type="date" required></label>'+unitSelect('currency')+moneyInput('purchaseCost','Giá nhập / sản phẩm')+moneyInput('inboundShipping','Vận chuyển nhập / sản phẩm')+'</div><label class="check"><input type="checkbox" name="estimated"> Giá vốn đang là dự kiến</label><button type="submit">Lưu giá vốn</button></form></details>'+
      '<details><summary>Chi phí bổ sung của kỳ đang xem</summary><p>'+escape(period.from)+' đến '+escape(period.to)+' · giờ Việt Nam</p><form data-cost-form="period">'+unitSelect('currency')+
      [['packaging','Đóng gói'],['advertising','Quảng cáo'],['shipping','Vận chuyển'],['other','Chi phí khác']].map(([name,label])=>'<fieldset><legend>'+label+'</legend>'+moneyInput(name,label+' trong kỳ')+'<label class="check"><input type="checkbox" name="'+name+'Included"> Đã khấu trừ trong quyết toán / phí nguồn</label><label class="check"><input type="checkbox" name="'+name+'Estimated"> Khoản dự kiến</label></fieldset>').join('')+
      '<p class="muted">Lưu sẽ thay thế bốn khoản của đúng shop, kỳ và tiền tệ đã chọn.</p><button type="submit">Lưu chi phí kỳ</button></form></details>'+
      '<details><summary>Chọn cơ sở tính lợi nhuận</summary><form data-cost-form="basis"><label>Cơ sở<select name="profitBasis" required><option value="">Chọn cơ sở đã đối chiếu</option><option value="settlement">Quyết toán ròng − giá vốn − chi phí ngoài quyết toán</option><option value="revenue">Doanh thu − hoàn tiền − phí − giá vốn − chi phí khác</option></select></label><p class="muted">Định nghĩa nguồn, trạng thái đơn và quyết toán cần được cấu hình chính xác ở backend.</p><button type="submit">Lưu cơ sở</button></form></details>';
  }
  function renderSection(){
    if(disposed)return;
    stopCounters();
    for(const button of element.querySelectorAll('[data-section]')){const active=button.dataset.section===section;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
    const body=q('[data-health-body]');
    body.setAttribute('aria-labelledby','health-tab-'+section);body.setAttribute('aria-busy',String(busy));
    if(!data){body.innerHTML=busy?'<div class="health-skeleton" role="status" aria-label="Đang tải số liệu"><div></div><div></div><div></div></div>':'<p class="health-empty">'+(statsError?'Chưa tải được số liệu. Bấm “Tải lại số liệu” để thử lại.':'Chưa có dữ liệu.')+'</p>';return;}
    q('.health-period').textContent='Kỳ '+data.current.from+' – '+data.current.to+' · Giờ Việt Nam · Phạm vi tính đến '+time(data.current.effectiveEnd)+
      (loadedFilter!==JSON.stringify(currentFilter())?' · Đang hiển thị bộ lọc lần tải thành công gần nhất.':'');
    if(!data.shops.length){body.innerHTML='<section class="health-empty"><h2>Chưa có shop trong phạm vi này</h2><p>Ghép nối Extension hoặc chọn lại bộ lọc để xem dữ liệu.</p><button type="button" data-health-action="connections">Quản lý kết nối</button></section>';return;}
    body.innerHTML=({overview,products,orders,finance})[section]();
    if(section==='finance'){restoreDrafts();lockCosts();loadCosts();}
    if(section==='orders'&&!busy)loadOrders();
    if(!busy)revealCounters();
  }
  function draftKey(form){return financeShop+'|'+form.dataset.costForm+'|'+(data?.current.from||'')+'|'+(data?.current.to||'')+'|'+(form.elements.currency?.value||'');}
  function lockCosts(){
    const allowed=!busy&&loadedFilter===JSON.stringify(currentFilter());
    const prefix=financeShop+'|'+data?.current.from+'|'+data?.current.to+'|';
    for(const form of element.querySelectorAll('[data-cost-form]')){const read=form.dataset.costForm==='basis'?[...costCache.keys()].some(key=>key.startsWith(prefix)):costCache.has(prefix+form.elements.currency.value);form.inert=!allowed||form.dataset.saving==='true';form.querySelector('[type="submit"]').disabled=!allowed||!read||form.dataset.saving==='true';}
  }
  function fillCostForm(form,values){for(const input of form.elements)if(input.name&&Object.hasOwn(values,input.name)){if(input.type==='checkbox')input.checked=values[input.name];else input.value=values[input.name]??'';}}
  async function loadCosts(unit){
    const shop=data?.shops.find(shop=>key(shop)===financeShop);if(!shop||section!=='finance'||busy)return;
    unit ||= shop.currency;if(!currencies.has(unit))return;
    const scope=financeShop,period=data.current,cacheKey=scope+'|'+period.from+'|'+period.to+'|'+unit,id=++costRequest;
    try{
      const saved=costCache.get(cacheKey)||await api('/shop-health/'+encodeURIComponent(shop.platform)+'/'+encodeURIComponent(shop.shopId)+'/costs?'+new URLSearchParams({from:period.from,to:period.to,currency:unit}));
      if(disposed||id!==costRequest||scope!==financeShop||section!=='finance'||period.from!==data.current.from||period.to!==data.current.to)return;
      costCache.set(cacheKey,saved);
      for(const form of element.querySelectorAll('[data-cost-form]')){
        if(form.dataset.costForm!=='basis'&&form.elements.currency.value!==unit)continue;
        if(!drafts.has(draftKey(form))){
          if(form.dataset.costForm==='basis')fillCostForm(form,{profitBasis:saved.settings.profitBasis||''});
          if(form.dataset.costForm==='period'&&saved.periodCosts){const values={};for(const name of ['packaging','advertising','shipping','other']){const row=saved.periodCosts[name];values[name]=row?.amount??'';values[name+'Included']=row?.includedInSettlement===true;values[name+'Estimated']=row?.estimated===true;}fillCostForm(form,values);}
        }
        if(form.dataset.costForm==='sku'){
          let select=form.querySelector('[data-saved-cost]');
          if(!select){const label=document.createElement('label');label.textContent='Giá vốn đã lưu';select=document.createElement('select');select.dataset.savedCost='';label.append(select);form.prepend(label);}
          select.replaceChildren(new Option('Chọn SKU và ngày áp dụng để xem / sửa',''));
          for(const [index,row]of saved.skuCosts.entries())select.add(new Option(row.skuId+' · '+new Date(Date.parse(row.effectiveFrom)+7*3600000).toISOString().slice(0,10),String(index)));
          select.onchange=()=>{const row=saved.skuCosts[Number(select.value)];if(select.value===''||!row)return;fillCostForm(form,{...row,effectiveDate:new Date(Date.parse(row.effectiveFrom)+7*3600000).toISOString().slice(0,10)});form.dataset.effectiveFrom=row.effectiveFrom;form.dataset.savedSku=row.skuId;captureDraft(form);};
        }
      }
      const note=q('[data-cost-message]');if(note)note.textContent='Đã tải chi phí '+unit+' · '+period.from+' – '+period.to+'.';
      lockCosts();
    }catch(error){if(!disposed&&id===costRequest)message('Chưa đọc được chi phí đã lưu: '+error.message,true);}
  }
  function restoreDrafts(){
    for(const costForm of element.querySelectorAll('[data-cost-form]')){
      const values=drafts.get(draftKey(costForm));if(!values)continue;
      for(const input of costForm.elements)if(input.name&&Object.hasOwn(values,input.name)){if(input.type==='checkbox')input.checked=values[input.name];else input.value=values[input.name];}
    }
  }
  function captureDraft(costForm){
    const values={};
    for(const input of costForm.elements)if(input.name)values[input.name]=input.type==='checkbox'?input.checked:input.value;
    drafts.set(draftKey(costForm),values);
  }
  async function refresh(){
    const id=++request;busy=true;statsError='';message('Đang tải số liệu…');if(!data)renderSection();else{q('[data-health-body]').setAttribute('aria-busy','true');lockCosts();}
    const filter=currentFilter();
    let changed=true;
    for(const button of element.querySelectorAll('[data-health-action="refresh"],.health-filters button'))button.disabled=true;
    try{
      const nextShops=await api('/shop-sync/shops');
      if(disposed||id!==request)return;
      shops=nextShops;shopOptions();connectionPanel();
      if(filter.shop&&!shops.some(shop=>key(shop)===filter.shop)){form.elements.shop.value='';filter.shop='';}
      const report=await api('/shop-health/stats?'+queryFor(filter));
      if(disposed||id!==request)return;
      if(!report?.current||!Array.isArray(report.shops))throw Error('Dữ liệu thống kê chưa đúng định dạng.');
      if(loadedFilter!==JSON.stringify(filter)){orderPage=1;orderResult=null;}
      const fingerprint=value=>JSON.stringify({shops:value?.shops,analysis:value?.analysis?.result,status:value?.analysis?.status},(key,value)=>['effectiveEnd','asOf'].includes(key)?undefined:value);
      changed=loadedFilter!==JSON.stringify(filter)||fingerprint(data)!==fingerprint(report);
      if(changed)costCache.clear();
      data=report;loadedFilter=JSON.stringify(filter);aiEpoch++;
      const context=report.analysis;
      ai=context?{status:context.status,result:context.result,error:context.status==='error'?context.notice:null}:{status:'not_analyzed'};
      if(!report.shops.some(shop=>key(shop)===financeShop))financeShop=report.shops.length===1?key(report.shops[0]):'';
      message('Đã tải số liệu từ 2121. Thời điểm đồng bộ nguồn được ghi tại từng chỉ số.');
    }catch(error){if(!disposed&&id===request){statsError=error.message;message(error.message+(data?' Đang giữ số liệu thành công gần nhất.':''),true);}}
    finally{
      if(!disposed&&id===request){busy=false;for(const button of element.querySelectorAll('[data-health-action="refresh"],.health-filters button'))button.disabled=false;if(changed)renderSection();else{q('[data-health-body]').setAttribute('aria-busy','false');lockCosts();}}
    }
  }
  async function saveCost(costForm){
    if(costForm.dataset.saving==='true')return;
    if(busy||loadedFilter!==JSON.stringify(currentFilter())){message('Áp dụng bộ lọc trước khi lưu chi phí. Chưa ghi dữ liệu.',true);return;}
    if(!costForm.reportValidity())return;
    const shop=shops.find(shop=>key(shop)===financeShop);if(!shop)return;
    const scope=financeShop,period={...data.current},values=Object.fromEntries(new FormData(costForm)),kind=costForm.dataset.costForm;
    const prefix=scope+'|'+period.from+'|'+period.to+'|';
    if(kind==='basis'?![...costCache.keys()].some(key=>key.startsWith(prefix)):!costCache.has(prefix+values.currency)){message('Chưa đọc được chi phí hiện tại. Tải lại số liệu trước khi lưu.',true);return;}
    const savedDraftKey=draftKey(costForm);
    let payload,path;
    if(kind==='sku'){
      const savedDate=costForm.dataset.effectiveFrom;
      const effectiveFrom=savedDate&&new Date(Date.parse(savedDate)+7*3600000).toISOString().slice(0,10)===values.effectiveDate?savedDate:new Date(values.effectiveDate+'T00:00:00+07:00').toISOString();
      payload={skuId:values.skuId.trim(),effectiveFrom,currency:values.currency,purchaseCost:Number(values.purchaseCost),inboundShipping:Number(values.inboundShipping),estimated:costForm.elements.estimated.checked};
      path='sku-costs';
    }else if(kind==='period'){
      if(!confirm('Thay thế bốn khoản chi phí của '+shop.shopName+' trong kỳ '+period.from+' – '+period.to+'?'))return;
      payload={from:period.from,to:period.to,currency:values.currency,asOf:new Date().toISOString()};
      for(const name of ['packaging','advertising','shipping','other'])payload[name]={amount:Number(values[name]),includedInSettlement:costForm.elements[name+'Included'].checked,estimated:costForm.elements[name+'Estimated'].checked};
      path='period-costs';
    }else{payload={profitBasis:values.profitBasis};path='settings';}
    costForm.dataset.saving='true';costForm.inert=true;const button=costForm.querySelector('[type="submit"]');button.disabled=true;
    try{
      await api('/shop-health/'+encodeURIComponent(shop.platform)+'/'+encodeURIComponent(shop.shopId)+'/'+path,'POST',payload);
      if(disposed)return;
      drafts.delete(savedDraftKey);costCache.clear();
      await refresh();if(!disposed)message('Đã lưu '+(kind==='sku'?'giá vốn':kind==='period'?'chi phí kỳ':'cơ sở lợi nhuận')+' cho '+shop.shopName+'.'+(statsError?' Số liệu đang chờ tải lại.':''));
    }catch(error){if(!disposed)message(error.message,true);}
    finally{costForm.dataset.saving='false';if(costForm.isConnected)lockCosts();}
  }
  form.addEventListener('submit',async event=>{event.preventDefault();event.stopPropagation();if(form.reportValidity()){await refresh();if(!statsError&&filterSheet.open)filterSheet.close();}});
  form.addEventListener('change',event=>{
    if(event.target.name==='platform')shopOptions();
    const custom=form.elements.range.value==='custom';
    for(const label of form.querySelectorAll('[data-custom]'))label.hidden=!custom;
    form.elements.from.required=custom;form.elements.to.required=custom;
    connectionPanel();if(data){
      message('Bộ lọc đã thay đổi. Bấm Áp dụng để tải số liệu tương ứng.');
      q('.health-period').textContent='Số liệu đang hiển thị thuộc kỳ '+data.current.from+' – '+data.current.to+' của bộ lọc lần tải thành công gần nhất.';
    }
    lockCosts();
  });
  element.addEventListener('submit',event=>{
    const costForm=event.target.closest('[data-cost-form]');if(!costForm)return;
    event.preventDefault();event.stopPropagation();saveCost(costForm).catch(error=>{if(!disposed)message(error.message,true);});
  });
  element.addEventListener('input',event=>{
    const skuForm=event.target.closest('[data-cost-form="sku"]');
    if(skuForm&&event.target.name==='skuId'&&skuForm.dataset.savedSku&&event.target.value!==skuForm.dataset.savedSku){delete skuForm.dataset.savedSku;delete skuForm.dataset.effectiveFrom;fillCostForm(skuForm,{purchaseCost:'',inboundShipping:'',estimated:false});}
    const costForm=event.target.closest('[data-cost-form]');if(costForm&&event.target.name!=='currency')captureDraft(costForm);
    if(event.target.matches('[data-product-search]')){
      productSearch=event.target.value;
      q('[data-product-table]').innerHTML=productsTable(filteredProducts());
    }
    if(event.target.matches('[data-order-search]')){
      orderSearch=event.target.value;orderPage=1;clearTimeout(orderTimer);
      orderTimer=setTimeout(()=>{if(section==='orders'&&!disposed)loadOrders();},300);
    }
  });
  element.addEventListener('change',event=>{
    if(event.target.matches('[data-chart]')){chartKind=event.target.value;renderSection();}
    if(event.target.matches('[data-order-status]')){orderStatus=event.target.value;orderPage=1;loadOrders();}
    if(event.target.matches('[data-product-filter]')){productFilter=event.target.value;renderSection();}
    if(event.target.matches('[data-product-sort]')){productSort=event.target.value;refresh();}
    if(event.target.matches('[data-finance-shop]')){if(loadedFilter!==JSON.stringify(currentFilter())){event.target.value=financeShop;message('Áp dụng bộ lọc trước khi đổi shop nhập chi phí.',true);return;}financeShop=event.target.value;q('[data-cost-forms]').innerHTML=costForms();restoreDrafts();lockCosts();loadCosts();}
    const costForm=event.target.closest('[data-cost-form]');
    if(costForm&&event.target.name==='currency'){
      for(const input of costForm.elements)if(input.name&&input.name!=='currency'){if(input.type==='checkbox')input.checked=false;else input.value='';}
      delete costForm.dataset.effectiveFrom;restoreDrafts();loadCosts(event.target.value);return;
    }
    if(costForm)captureDraft(costForm);
  });
  element.addEventListener('click',async event=>{
    const button=event.target.closest('[data-section],[data-health-action]');if(!button)return;
    if(button.dataset.section){section=button.dataset.section;renderSection();return;}
    const action=button.dataset.healthAction;
    if(action==='filters'){filterFeedback.textContent='';q('[data-filter-slot]').append(form);filterSheet.showModal();button.setAttribute('aria-expanded','true');return;}
    if(action==='close-filters'){filterSheet.close();return;}
    if(action==='orders-prev'||action==='orders-next'){
      if(button.disabled||ordersBusy)return;orderPage=(orderResult?.page||1)+(action==='orders-next'?1:-1);loadOrders();return;
    }
    if(action==='refresh'){costCache.clear();refresh().then(()=>{if(section==='finance')loadCosts();});return;}
    if(action==='sync'||action==='connections'){q('.health-connections').open=true;q('.health-connections').scrollIntoView({block:'nearest'});if(action==='sync')message('Chưa hỗ trợ gửi lệnh đồng bộ từ app. Hãy cập nhật trong popup Extension.');return;}
    if(action==='low-products'){section='products';productFilter='low';renderSection();return;}
    if(action==='product-detail'){
      const shop=data.shops.find(shop=>key(shop)===button.dataset.shop);
      const row=[...productRows(shop),...productRows(shop,true)].find(row=>(row.skuId||row.productId)===button.dataset.code);
      if(!row)return;
      if(section!=='products'){section='products';renderSection();}
      q('[data-product-detail]').innerHTML='<section class="health-product-detail"><h3>'+escape(row.name)+'</h3><p>'+escape(row.shop.shopName)+' · '+escape(platforms[row.shop.platform])+'</p><p>'+(row.skuId?'SKU '+escape(row.skuId):'Mã sản phẩm '+escape(row.productId))+'</p>'+
        (row.skuId?'<button type="button" data-health-action="sku-cost" data-shop="'+escape(key(row.shop))+'" data-code="'+escape(row.skuId)+'">Bổ sung giá vốn SKU</button>':'<p class="muted">Chưa có ánh xạ SKU để mở giá vốn của sản phẩm này.</p>')+'</section>';
      return;
    }
    if(action==='sku-cost'){
      financeShop=button.dataset.shop;section='finance';renderSection();
      const input=q('[name="skuId"]');if(input){input.value=button.dataset.code;input.closest('details').open=true;captureDraft(input.form);input.focus();}return;
    }
    if(action==='ai-target'||action==='finding-target'){
      const target=(action==='ai-target'?ai.result?.insights?.[Number(button.dataset.index)]:data.analysis?.findings?.[Number(button.dataset.index)])?.target;
      if(target&&sections[target.section]){
        const shop=shops.find(shop=>shop.platform===target.platform&&shop.shopId===target.shopId);
        section=target.section;
        if(target.section==='products'){productSearch=target.query||'';productFilter=target.skuId?'low':'all';}
        if(target.section==='finance'&&shop)financeShop=key(shop);
        if(shop){form.elements.platform.value=shop.platform;shopOptions();form.elements.shop.value=key(shop);await refresh();}
        else renderSection();
      }return;
    }
    if(action==='analyze'&&analyze){
      if(busy||ai.status==='loading'||!data?.analysis?.enabled||!data.analysis.eligible||loadedFilter!==JSON.stringify(currentFilter()))return;
      const epoch=++aiEpoch;ai={status:'loading',result:ai.result};renderSection();
      try{
        const response=await analyze({filters:Object.fromEntries(queryFor(currentFilter())),expectedVersion:data.analysis.dataVersion});
        if(!response||!['ready','stale','error','insufficient','not_analyzed'].includes(response.status))throw Error('Kết quả phân tích chưa đúng định dạng.');
        if(!disposed&&epoch===aiEpoch){
          if(response.scopeKey!==data.analysis.scopeKey){await refresh();return;}
          if(response.dataVersion!==data.analysis.dataVersion){await refresh();return;}
          ai={status:response.status,result:response.result||ai.result,error:response.status==='error'?response.notice:null};
          renderSection();
        }
      }
      catch(error){if(!disposed&&epoch===aiEpoch){ai={status:'error',result:ai.result,error:error.message};renderSection();}}return;
    }
    if(action==='revoke'||action==='delete'){
      const shop=shops[Number(button.dataset.index)];if(!shop||button.disabled)return;
      if(!confirm(action==='delete'?'Xóa toàn bộ dữ liệu đồng bộ và giá vốn của '+shop.shopName+'?':'Ngắt kết nối Extension của '+shop.shopName+'?'))return;
      button.disabled=true;
      try{
        await api('/shop-sync/'+encodeURIComponent(shop.platform)+'/'+encodeURIComponent(shop.shopId)+(action==='revoke'?'/revoke':''),action==='delete'?'DELETE':'POST',{});
        if(disposed)return;
        if(action==='delete'){
          for(const name of drafts.keys())if(name.startsWith(key(shop)+'|'))drafts.delete(name);
          if(data){data={...data,shops:data.shops.filter(row=>key(row)!==key(shop)),analysis:null};}
          ai={status:'not_analyzed'};aiEpoch++;
          if(financeShop===key(shop))financeShop='';
        }
        await refresh();if(!disposed)message(action==='delete'?'Đã xóa dữ liệu shop đã chọn.':'Đã thu hồi kết nối shop đã chọn.');
      }catch(error){if(!disposed)message(error.message,true);}finally{button.disabled=false;}
    }
  });
  q('.health-nav').addEventListener('keydown',event=>{
    const buttons=[...element.querySelectorAll('[data-section]')],index=buttons.indexOf(document.activeElement);
    if(index<0||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    buttons[next].click();buttons[next].focus();
  });
  refresh();
  return {element,dispose(){disposed=true;stopCounters();counterTargets.clear();if(filterSheet.open)filterSheet.close();clearTimeout(syncRefreshTimer);clearTimeout(orderTimer);orderRequest++;request++;aiEpoch++;data=null;shops=[];ai={status:'not_analyzed'};drafts.clear();element.replaceChildren();},
    onDataUpdate(){
      clearTimeout(syncRefreshTimer);
      syncRefreshTimer=setTimeout(()=>{
        const editing=element.contains(document.activeElement)&&document.activeElement?.matches('input,textarea,select');
        if(!disposed&&element.isConnected&&!busy&&ai.status!=='loading'&&!editing)refresh();
      },1000);
    }};
}
