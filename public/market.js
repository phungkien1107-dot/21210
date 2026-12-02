/* Lucian UX/UI Prompt #224 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#224 */
import { mountPricing } from './pricing-view.js';

const channelNames = {tiktok: 'TikTok Shop', shopee: 'Shopee', facebook: 'Facebook / COD', website: 'Website'};
const markets = {'Việt Nam':'VND', 'Hoa Kỳ':'USD', 'Thái Lan':'THB', 'Singapore':'SGD', 'Nhật Bản':'JPY', 'Hàn Quốc':'KRW', 'Khác':''};
const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const number = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 6});
const findingNames = {customer:'Khách hàng', competitor:'Đối thủ', feedback:'Phản hồi', market:'Thị trường', price:'Giá công bố', category:'Ngành hàng', trend:'Xu hướng'};
const textTime = value => {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Intl.DateTimeFormat('vi-VN', {timeZone:'Asia/Ho_Chi_Minh', dateStyle:'short', timeStyle:'short'}).format(parsed) : 'chưa rõ';
};
function sourceLink(source) {
  try {
    const url = new URL(source.url);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      return `<a href="${safe(url.href)}" target="_blank" rel="noopener noreferrer">${safe(source.title || url.hostname)}</a>`;
    }
  } catch { /* Nguồn không hợp lệ được hiển thị bằng chữ. */ }
  return 'Chưa xác minh được địa chỉ nguồn';
}

// Chỉ nhóm những số đo có chung điều kiện so sánh. Điểm thời gian cần cùng đối tượng.
export function observationGroups(observations) {
  const groups = new Map();
  for (const row of observations) {
    if (!['price','category','trend'].includes(row.kind) || !Number.isFinite(row.value) || (row.kind === 'price' && row.value < 0) || !row.source?.url) continue;
    const keys = [row.kind, row.unit, row.spec, row.market, row.method, row.kind === 'trend' ? row.label : row.period];
    if (!row.label || !row.period || keys.some(k => typeof k !== 'string' || !k.trim())) continue;
    if (row.kind === 'trend') {
      if (!/^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?)?$/.test(row.period)) continue;
      const date = new Date(row.period);
      if (!Number.isFinite(date.valueOf()) || !date.toISOString().startsWith(row.period)) continue;
    }
    const id = JSON.stringify(keys.map(k => k.trim().normalize('NFC').toLowerCase()));
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  const valid = [];
  for (const rows of groups.values()) {
    const timeline = rows[0].kind === 'trend';
    const labels = new Set(rows.map(r => timeline ? r.period : r.label.trim().normalize('NFC').toLowerCase()));
    if (labels.size < 2) continue;
    if (timeline) {
      if (labels.size !== rows.length || new Set(rows.map(r => r.period.length)).size !== 1 || rows.some(r => !Number.isFinite(Date.parse(r.period)))) continue;
      rows.sort((a,b) => a.period.localeCompare(b.period));
    }
    valid.push(rows);
  }
  return valid;
}

function observationChart(rows) {
  const first = rows[0], isTrend = first.kind === 'trend';
  const title = isTrend ? 'Diễn biến ' + first.label : first.kind === 'price' ? 'Giá công bố theo nguồn' : 'So sánh theo nhóm';
  const values = rows.map(r => r.value), low = Math.min(0,...values), high = Math.max(0,...values);
  const range = high - low || 1;
  const table = `<table><caption>Số liệu và nguồn đối chiếu</caption><thead><tr><th>${isTrend ? 'Kỳ' : 'Đối tượng'}</th><th>Giá trị (${safe(first.unit)})</th><th>Nguồn</th></tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${safe(isTrend ? r.period : r.label)}</th><td>${number.format(r.value)}</td><td>${sourceLink(r.source)}<br><small>Tra cứu ${safe(textTime(r.source.checkedAt))}</small></td></tr>`).join('')}</tbody></table>`;
  let plot;
  if (isTrend) {
    const start = Date.parse(first.period), span = Date.parse(rows.at(-1).period) - start;
    if (!(span > 0)) return '';
    const y = value => 94 - (value-low)/range*84;
    const points = rows.map(r => [8 + (Date.parse(r.period)-start) / span * 384, y(r.value)]);
    plot = `<svg viewBox="0 0 400 100" class="market-trend" role="img" aria-label="${safe(title)}"><path d="M8 9V94M8 ${y(0)}H392" class="axis"/><polyline points="${points.map(p=>p.join(',')).join(' ')}"/>${points.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</svg><div class="market-axis-labels"><small>${safe(first.period)}</small><small>${safe(rows.at(-1).period)}</small></div>`;
  } else {
    const zero = 100 * (-low/range);
    plot = `<div class="market-bars">${rows.map(r => {
      const end = 100*(r.value-low)/range;
      return `<div><span>${safe(r.label)}</span><svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><rect x="${Math.min(zero,end)}" y="2" width="${Math.abs(end-zero)}" height="8"/><line x1="${zero}" x2="${zero}" y1="0" y2="12"/></svg><strong>${number.format(r.value)}</strong></div>`;
    }).join('')}</div>`;
  }
  return `<figure class="market-figure"><figcaption>${safe(title)} · ${safe(first.unit)}</figcaption><p class="muted">${safe([first.market,first.spec,first.method,...(isTrend?[]:[first.period])].join(' · '))}</p>${plot}<div class="market-table-wrap">${table}</div></figure>`;
}

function renderEvidence(host, report) {
  if (!report) { host.textContent = 'Chưa có kết quả nghiên cứu cho sản phẩm này.'; return; }
  const findings = report.findings || [], observations = report.observations || [];
  const groups = observationGroups(observations);
  const citations = sources => sources.map((s,index) => `<li class="u224-sc"><header><em>Nguồn ${index+1}</em></header><b>${sourceLink(s)}</b><small>${s.publishedAt ? 'Đăng ' + safe(s.publishedAt) : 'Chưa rõ ngày đăng'} · Tra cứu ${safe(textTime(s.checkedAt || report.checkedAt))}</small></li>`).join('');
  const comparisons = groups.map(observationChart).join('');
  host.innerHTML = `<p role="status">${safe(report.notice)}</p>${report.referenceNotice ? `<p class="muted">${safe(report.referenceNotice)}</p>` : ''}
    ${findings.length ? `<h3>Thông tin từ nguồn bên ngoài</h3><ul class="market-findings">${findings.map(f => `<li class="u224"><p class="u224-an"><strong>${safe(findingNames[f.kind] || 'Nguồn ngoài')}</strong> · ${safe(f.text)}</p><ul class="u224-sl">${citations(f.sources || [])}</ul></li>`).join('')}</ul><label class="check"><input type="checkbox" data-reviewed> Tôi đã đối chiếu các nguồn và thấy có cơ sở để thử sản phẩm tại thị trường này.</label>` : ''}
    ${comparisons || '<p class="muted">Chưa đủ dữ liệu để vẽ biểu đồ.</p>'}
    ${observations.length && observations.some(r => !groups.some(g => g.includes(r))) ? `<details><summary>Số liệu riêng lẻ chưa thể so sánh</summary><ul>${observations.filter(r => !groups.some(g => g.includes(r))).map(r => `<li>${safe(r.label)} · ${number.format(r.value)} ${safe(r.unit)} · ${safe(r.spec)} · ${safe(r.period)} · ${sourceLink(r.source)}</li>`).join('')}</ul></details>` : ''}`;
}

export function createMarketWorkspace(api) {
  const root = document.createElement('div');
  root.className = 'market-workspace';
  const currencies = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['VND','USD','THB','SGD','EUR','JPY','KRW','GBP','AUD','CAD','CNY','MYR','PHP','IDR'];
  root.innerHTML = `<div class="workspace-switch"><a href="#market">Nghiên cứu thị trường</a><a href="#pricing">Tính giá bán</a></div><section class="panel market-brief-panel"><h2>Sản phẩm và thị trường</h2>
    <form id="market-brief"><label>Tên sản phẩm<input name="name" required maxlength="160" placeholder="Tên, mẫu hoặc quy cách cần nghiên cứu"></label>
    <div class="form-grid"><label>Thị trường<select name="region">${Object.keys(markets).map(m => `<option>${m}</option>`).join('')}</select></label>
    <label data-custom-market hidden>Tên thị trường<input name="customMarket" maxlength="80"></label>
    <label>Kênh bán<select name="channel">${Object.entries(channelNames).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label>
    <label>Đơn vị tiền<select name="currency" required><option value="">Chọn tiền tệ</option>${currencies.map(c=>`<option ${c==='VND'?'selected':''}>${c}</option>`).join('')}</select></label></div>
    <details><summary>Nguồn tham khảo, ngành hàng và ngân sách thử</summary><label>Liên kết sản phẩm hoặc nguồn tham khảo<input name="url" type="url" maxlength="2000" placeholder="https://"></label><div class="form-grid"><label>Ngành hàng<input name="category" maxlength="100"></label><label>Phân ngành<input name="subcategory" maxlength="100"></label><label>Ngân sách thử (<span data-currency></span>)<input name="budget" type="number" step="any" min="0"></label></div></details></form></section>
    <section class="panel market-evidence-panel" aria-labelledby="market-evidence-heading"><h2 id="market-evidence-heading">Nghiên cứu thị trường</h2>
    <p class="muted" data-service role="status">Đang kiểm tra cấu hình nghiên cứu…</p>
    <button type="button" class="primary" data-research disabled>Nghiên cứu bằng OpenAI</button><p class="small muted" data-evidence-state role="status"></p><div data-evidence></div></section>
    <section class="panel market-finance-panel"><h2>Chi phí và lợi nhuận dự kiến</h2><div data-finance></div></section>
    <section class="panel market-verdict-panel" aria-labelledby="market-verdict-heading"><h2 id="market-verdict-heading">Kết luận và việc cần kiểm chứng</h2><div data-verdict></div></section>`;
  const el = selector => root.querySelector(selector);
  const form = el('#market-brief'), field = name => form.elements.namedItem(name);
  const button = el('[data-research]');
  const saveBar=document.createElement('div');saveBar.className='toolbar';saveBar.innerHTML='<span class="small muted" data-workspace-status role="status">Đang khôi phục bản lưu…</span><button type="button" data-workspace-save disabled>Lưu phương án</button>';root.prepend(saveBar);
  root.inert=true;
  let report = null,reportBrief=null,reviewed=false, finance = null, config = null, inFlight = false, priorCurrency = 'VND';
  let loaded=false,disposed=false,saveTimer,saving=null,change=0,savedChange=0;
  const briefKey=b=>JSON.stringify(['name','market','channel','currency','category','subcategory','url'].map(key=>b?.[key]||''));
  const activeReport=()=>report&&briefKey(brief())===briefKey(reportBrief)?report:null;
  function evidenceState(){
    const stale=report&&!activeReport();
    el('[data-evidence-state]').textContent=stale?'Kết quả bên dưới thuộc “'+reportBrief.name+'”. Đầu vào đã đổi; cần nghiên cứu lại để áp dụng.':'';
    const check=el('[data-reviewed]');if(check){check.disabled=!!stale;check.checked=reviewed;}
  }
  function brief() {
    const values = Object.fromEntries(new FormData(form));
    return {name:values.name.trim(), market:values.region === 'Khác' ? values.customMarket.trim() : values.region,
      channel:values.channel, currency:values.currency, category:values.category.trim(), subcategory:values.subcategory.trim(), url:values.url.trim()};
  }
  function verdict() {
    const b = brief(), budget = field('budget').value;
    const current=activeReport(),evidence = current?.findings || [];
    const hosts = new Set(evidence.flatMap(f=>f.sources || []).flatMap(s=>{try{return [new URL(s.url).hostname.replace(/^www\./,'')];}catch{return [];}}));
    const usable = finance?.complete && Number.isFinite(finance.profit);
    const hasReviewed = !!current&&reviewed;
    const checks = [];
    if (!evidence.length) checks.push('Tìm nguồn phù hợp với sản phẩm và thị trường để đối chiếu nhu cầu, đối thủ và mức giá.');
    else if (hosts.size < 2) checks.push('Đối chiếu thông tin với một nguồn độc lập khác.');
    if (evidence.length && !hasReviewed) checks.push('Đọc các nguồn và đối chiếu nhu cầu thực tế của nhóm khách bạn muốn tiếp cận.');
    if (!usable) checks.push('Bổ sung chi phí còn thiếu cho nguồn đơn đang chọn.');
    if (usable && !finance.confirmed) checks.push('Xác nhận các mức phí đang áp dụng cho shop.');
    if (usable && finance.profit <= 0) checks.push('Phương án đang hòa vốn hoặc lỗ. Kiểm tra giá bán và những khoản chi phí lớn nhất.');
    if (!(Number(budget) > 0)) checks.push('Xác định ngân sách có thể dùng để thử trước khi bán.');
    const verdictLabel = !b.name || !evidence.length || !usable ? 'Chưa đủ dữ liệu'
      : hosts.size >= 2 && hasReviewed && finance.profit > 0 && finance.confirmed && Number(budget) > 0 ? 'Có thể cân nhắc thử' : 'Cần kiểm chứng thêm';
    el('[data-verdict]').dataset.status=verdictLabel==='Có thể cân nhắc thử'?'positive':'pending';
    const explain = (current?.ideas || []).filter(Boolean);
    const formatted = (n) => b.currency ? new Intl.NumberFormat('vi-VN', {style:'currency',currency:b.currency}).format(n) : number.format(n);
    const profit = usable ? `${finance.profit < 0 ? 'Lỗ' : 'Lợi nhuận'} dự kiến ${formatted(Math.abs(finance.profit))} cho ${finance.source}.` : 'Chưa xác định được lợi nhuận dự kiến.';
    el('[data-verdict]').innerHTML = `<h3>${verdictLabel}</h3><p><strong>Dữ liệu bạn nhập</strong> · ${safe([b.name || 'Chưa nhập sản phẩm', b.market,channelNames[b.channel],b.category,b.subcategory,b.currency].filter(Boolean).join(' · '))}${budget !== '' && form.elements.budget.validity.valid ? ' · Ngân sách thử '+safe(formatted(Number(budget))) : ''}</p>
      ${b.url ? `<p>Nguồn bạn cung cấp: ${sourceLink({url:b.url,title:b.url})}</p>` : ''}<p>${safe(profit)}</p>
      ${explain.length ? `<h4>Nhận định của AI cần kiểm chứng</h4><ul>${explain.map(item=>`<li>${safe(item)}</li>`).join('')}</ul>` : ''}
      ${checks.length ? `<h4>Việc cần kiểm chứng</h4><ul>${checks.map(s=>`<li>${safe(s)}</li>`).join('')}</ul>` : '<p>Đo số đơn giao thành công và chi phí thực tế trong phạm vi ngân sách đã nhập.</p>'}`;
  }
  let pricing = mountPricing(el('[data-finance]'), brief(), result => {finance = result; verdict();});
  el('[data-evidence]').addEventListener('change',()=>{reviewed=!!el('[data-reviewed]')?.checked;verdict();});
  function synchronize(event) {
    if (event.target.name === 'region') {
      el('[data-custom-market]').hidden = field('region').value !== 'Khác';
      field('customMarket').required = !el('[data-custom-market]').hidden;
      field('currency').value = markets[field('region').value];
    }
    if (priorCurrency !== field('currency').value) {field('budget').value = ''; priorCurrency = field('currency').value;}
    el('[data-currency]').textContent = priorCurrency || 'chưa chọn tiền';
    if (event.target.name !== 'budget') {
      pricing.updateContext(brief());
      evidenceState();
    }
    verdict();
  }
  form.addEventListener('submit',e=>e.preventDefault());
  form.addEventListener('input',synchronize);
  el('[data-currency]').textContent = priorCurrency;
  renderEvidence(el('[data-evidence]'), null);
  verdict();
  api('/research/status').then(result => {
    config = result;
    el('[data-service]').textContent = result.notice;
    button.disabled = !result.enabled;
  }).catch(error => {el('[data-service]').textContent = error.message;});
  button.addEventListener('click', async () => {
    if (inFlight || !loaded || !config?.enabled || !form.reportValidity()) return;
    const query = brief();
    inFlight = true; button.disabled = true; button.textContent = 'Đang chờ OpenAI…';
    el('[data-evidence-state]').textContent = 'Đang nghiên cứu. Kết quả trước được giữ lại để đối chiếu.';
    el('[data-evidence]').setAttribute('aria-busy','true');
    verdict();
    try {
      const result = await api('/research','POST',query);
      if(result.status!=='available'&&report){el('[data-evidence-state]').textContent=result.notice+' Kết quả trước vẫn được giữ.';return;}
      if(!disposed){report=result;reportBrief=query;reviewed=false;renderEvidence(el('[data-evidence]'),report);evidenceState();queueSave();}
    } catch (error) {
      if(!disposed)el('[data-evidence-state]').textContent=error.message+' Kết quả trước vẫn được giữ.';
    } finally {
      inFlight = false; button.disabled = !config?.enabled; button.textContent = 'Nghiên cứu bằng OpenAI';el('[data-evidence]').setAttribute('aria-busy','false'); verdict();
    }
  });
  const status=text=>{if(!disposed)el('[data-workspace-status]').textContent=text;};
  function queueSave(){if(!loaded||disposed)return;change++;status('Có thay đổi chưa lưu');clearTimeout(saveTimer);saveTimer=setTimeout(()=>save().catch(()=>{}),600);}
  async function save(keepalive=false){
    if(!loaded||disposed)return;if(saving)return saving;clearTimeout(saveTimer);
    saving=(async()=>{while(savedChange<change&&!disposed){const revision=change,payload={brief:Object.fromEntries(new FormData(form)),pricing:pricing.exportDrafts(),reviewed};status('Đang lưu…');try{await api('/workspace/market','POST',payload,{keepalive});savedChange=revision;if(savedChange===change)status('Đã lưu phương án trên máy chủ');}catch(error){status('Chưa lưu được: '+error.message);throw error;}}})();
    try{await saving;}finally{saving=null;}
  }
  const leave=event=>{if(loaded&&savedChange<change){event.preventDefault();event.returnValue='';}};
  const pagehide=()=>{if(!saving)save(true).catch(()=>{});};
  window.addEventListener('beforeunload',leave);window.addEventListener('pagehide',pagehide);
  root.addEventListener('input',queueSave);root.addEventListener('change',queueSave);
  root.addEventListener('click',event=>{if(event.target.closest('[data-price-confirm],[data-price-ref]'))queueSave();});
  el('[data-workspace-save]').onclick=()=>save().catch(()=>{});
  api('/workspace/market').then(saved=>{
    if(disposed)return;
    if(saved.brief)for(const [name,value]of Object.entries(saved.brief))if(field(name))field(name).value=value;
    priorCurrency=field('currency').value;el('[data-currency]').textContent=priorCurrency;
    el('[data-custom-market]').hidden=field('region').value!=='Khác';field('customMarket').required=!el('[data-custom-market]').hidden;
    report=saved.report||null;reportBrief=saved.reportBrief||null;reviewed=saved.reviewed===true;
    pricing.updateContext(brief());pricing.restoreDrafts(saved.pricing||[]);
    renderEvidence(el('[data-evidence]'),report);evidenceState();verdict();loaded=true;status(saved.brief?'Đã khôi phục phương án đã lưu':'Tự động lưu sau khi nhập');el('[data-workspace-save]').disabled=false;
  }).catch(error=>status('Chưa khôi phục được bản lưu: '+error.message+' Chưa tự ghi đè dữ liệu.')).finally(()=>{if(!disposed)root.inert=false;});
  root.dispose=()=>{disposed=true;clearTimeout(saveTimer);window.removeEventListener('beforeunload',leave);window.removeEventListener('pagehide',pagehide);};
  return root;
}
