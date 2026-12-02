/* Lucian UX/UI Prompt #434 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#434 */
import { calculatePricing, feeReferences, pricingFields } from './pricing.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const formatPct = value => Number.isFinite(value)
  ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value) + '%' : '—';
const finite = Number.isFinite;

function chartTable(title, rows, unit, note, format, heading = 'Khoản mục') {
  const valid = rows.filter(row => finite(row.value));
  if (valid.length < 2) return `<section class="price-chart"><h4>${escape(title)}</h4>
    <p class="small muted">Chưa đủ dữ liệu để vẽ biểu đồ.</p></section>`;
  const min = Math.min(0, ...valid.map(row => row.value));
  const max = Math.max(0, ...valid.map(row => row.value));
  const span = max - min;
  const zero = span ? 100 * (-min / span) : 0;
  // Mọi hàng dùng cùng thang và mốc 0. Bảng bên cạnh hiển thị số chính xác hơn độ dài thanh.
  const body = valid.map(row => {
    const end = span ? 100 * ((row.value - min) / span) : zero;
    return `<tr><th scope="row">${escape(row.label)}</th><td class="price-bar-cell" aria-hidden="true">
      <svg viewBox="0 0 100 12" width="100%" height="16" preserveAspectRatio="none">
        <rect class="${row.value < 0 ? 'is-negative' : ''}" x="${Math.min(zero,end)}" y="2" width="${Math.abs(end-zero)}" height="8" fill="${row.value < 0 ? 'var(--danger)' : 'var(--gold)'}"/>
        <line x1="${zero}" x2="${zero}" y1="0" y2="12" stroke="var(--muted)" vector-effect="non-scaling-stroke"/>
      </svg></td><td class="${row.value < 0 ? 'price-negative' : ''}">${escape(format(row.value))}</td></tr>`;
  }).join('');
  return `<section class="price-chart"><h4>${escape(title)} (${escape(unit)})</h4>
    <p class="small muted">${escape(note)}</p><table class="price-data"><thead>
    <tr><th scope="col">${escape(heading)}</th><th scope="col" aria-label="Biểu đồ thanh"></th><th scope="col">Số tiền</th></tr>
    </thead><tbody>${body}</tbody></table></section>`;
}

function sensitivityRates(text, base) {
  const entries = text.trim() ? text.split(';').map(v => v.trim()) : [];
  if (entries.some(v => !/^\d+(?:[.,]\d+)?$/.test(v) || Number(v.replace(',', '.')) > 100)) {
    return { error: 'Nhập tỷ lệ từ 0 đến 100, cách nhau bằng dấu chấm phẩy.' };
  }
  const rates = entries.map(v => Number(v.replace(',', '.')));
  if (base != null && base !== '' && finite(Number(base)) && Number(base) >= 0 && Number(base) <= 100) rates.push(Number(base));
  return { rates: [...new Set(rates)].sort((a,b) => a-b) };
}

function currencyFormat(currency) {
  const formatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency });
  return value => finite(value) ? formatter.format(value) : '—';
}

function draft() {
  return { values: {}, checked: {}, source: '', referenceCategory: '', rates: '', confirmed: false, openGroups: new Set() };
}
export const pricingDraftKey=context=>JSON.stringify([String(context.name||'').trim().normalize('NFC').toLocaleLowerCase('vi'),context.channel,context.currency,context.market]);

export function mountPricing(container, initialContext, onChange = () => {}) {
  const drafts = new Map();
  let context, formState, fields, references, formatMoney, draftKey;
  const find = selector => container.querySelector(selector);
  const cod = () => context.channel === 'facebook';
  const vnMarket = () => /^(?:vn|vnm|việt nam|viet nam|vietnam)$/i.test((context.market || '').trim());
  const showReferences = () => vnMarket() && context.currency === 'VND';

  function referenceFor(key) {
    if (!showReferences()) return null;
    if (key === 'platformRate') {
      const row = references.categories.find(item => item.label === formState.referenceCategory);
      return row ? { value: row.rate, cell: 'Phí ngành hàng · ' + row.label } : null;
    }
    return references.fields[key] || null;
  }

  function refAmount(field, ref) {
    return field.kind === 'percent' ? formatPct(ref.value) : formatMoney(ref.value);
  }

  function referenceHtml(field) {
    const reference = referenceFor(field.key);
    if (!reference) return '';
    const value = refAmount(field, reference);
    return `<small>Excel · ${escape(reference.cell)} · tham khảo ${escape(value)}</small>
      <button type="button" class="quiet" data-price-ref="${escape(field.key)}">Dùng mức ${escape(value)}</button>`;
  }

  function fieldHtml(field) {
    const key = escape(field.key), value = formState.values[field.key] ?? '';
    const unit = field.kind === 'money' ? ' (' + context.currency + ')' : '';
    let control;
    if (field.kind === 'select') {
      const options = field.options.map(([v, label]) =>
        `<option value="${escape(v)}" ${String(value) === String(v) ? 'selected' : ''}>${escape(label)}</option>`).join('');
      control = `<select id="price-${key}" data-price-field="${key}"><option value="">Chọn…</option>${options}</select>`;
    } else {
      const max = field.kind === 'percent' && field.key !== 'targetPct' ? 'max="100"' : '';
      control = `<input id="price-${key}" data-price-field="${key}" type="number" inputmode="decimal" min="0" ${max}
        step="any" placeholder="Chưa nhập" value="${escape(value)}">`;
    }
    const categorySelector = field.key === 'platformRate' && showReferences() && references.categories.length
      ? `<label class="small">Tra phí theo ngành trong Excel<select data-price-category>
        <option value="">Chọn ngành tham khảo</option>${references.categories.map(item =>
          `<option value="${escape(item.label)}" ${formState.referenceCategory === item.label ? 'selected' : ''}>${escape(item.label)} · ${formatPct(item.rate)}</option>`).join('')}
        </select></label>` : '';
    return `<div class="price-field"><label for="price-${key}">${escape(field.label + unit)}</label>${control}
      ${field.help ? '<small class="muted">' + escape(field.help) + '</small>' : ''}
      ${categorySelector}<div class="price-reference" data-price-reference="${key}">${referenceHtml(field)}</div>
      <small class="price-status" data-price-status="${key}">${escape(fieldState(field.key))}</small><small class="field-error" id="price-error-${key}" data-price-error="${key}"></small></div>`;
  }

  function fieldState(key) {
    if (formState.values[key] == null || formState.values[key] === '') return '';
    return formState.checked[key] || 'Bạn nhập · chưa xác nhận';
  }

  function build() {
    const groups = new Map();
    for (const field of fields) {
      if (!groups.has(field.group)) groups.set(field.group, []);
      groups.get(field.group).push(field);
    }
    const inputs = [...groups].map(([group, items], index) => `
      <details class="price-group" data-price-group="${escape(group)}" ${index === 0 || formState.openGroups.has(group) ? 'open' : ''}>
        <summary>${escape(group)}</summary><div class="price-fields form-grid">${items.map(fieldHtml).join('')}</div>
      </details>`).join('');
    container.innerHTML = `<div class="price-layout"><div class="price-inputs"><div class="section-bar"><p class="small muted">Nhập tiền bằng ${escape(context.currency)}. Điền 0 nếu thực sự không phát sinh. Ô trống sẽ được báo thiếu.</p><button type="button" class="quiet price-jump" data-price-jump>Xem kết quả</button></div>
      ${inputs}
      <div class="toolbar"><button type="button" class="quiet" data-price-confirm>Xác nhận các khoản đã nhập</button>
      <small class="muted" data-price-confirm-state></small></div></div>
      <aside class="price-output" aria-label="Kết quả tính giá" tabindex="-1"><section class="price-result"><div class="section-bar"><h3>Kết quả dự kiến</h3><button type="button" class="quiet price-jump" data-price-back>Nhập chi phí</button></div><div data-price-top></div></section><div data-price-report></div></aside></div>`;
    for (const details of container.querySelectorAll('[data-price-group]')) {
      details.addEventListener('toggle', () => {
        if (!details.isConnected) return;
        const group = details.dataset.priceGroup;
        if (details.open) formState.openGroups.add(group);
        else formState.openGroups.delete(group);
      });
    }
    calculate();
  }

  function metric(label, value, help, bad = false) {
    return `<div class="price-metric"><span>${escape(label)}</span>
      <strong class="${bad ? 'price-negative' : ''}">${escape(value)}</strong>
      <small class="muted">${escape(help)}</small></div>`;
  }

  function detailTable(scenario) {
    const basis = cod() ? 'mỗi đơn chốt' : 'mỗi đơn giao thành công';
    const rows = [
      ['Doanh thu sản phẩm sau giảm giá', scenario.productRevenue, 'Giá hàng sau chiết khấu và voucher shop chịu.' + (cod() ? ' Nhân với tỷ lệ giao thành công.' : '')],
      [cod() ? 'Doanh thu thu được trung bình' : 'Doanh thu dùng để tính lãi', scenario.netRevenue, 'Doanh thu sản phẩm cộng tiền vận chuyển shop thực thu.' + (cod() ? ' Chỉ thu tiền khi giao thành công.' : '')],
      ['Giá vốn hàng bán', scenario.costOfGoods, 'Tiền nhập hàng cộng vận chuyển nhập phân bổ.' + (cod() ? ' Hàng hoàn bán lại được chỉ tiêu hao giá vốn khi giao thành công.' : '')],
      ['Lãi gộp', scenario.grossProfit, 'Doanh thu sản phẩm trừ giá vốn hàng bán, trước các phí khác.'],
      [cod() ? 'Phí thu hộ COD' : context.channel === 'website' ? 'Phí giao dịch và xử lý' : 'Phí sàn và hoa hồng', scenario.platformFees, 'Tổng phí áp dụng cho nguồn đơn đang chọn.'],
      ['Quảng cáo', scenario.advertising, 'Chi phí quảng cáo áp dụng cho nguồn đơn này.'],
      ['Vận hành và chi phí khác', scenario.operating, 'Gồm vận chuyển, đóng gói, vận hành và dự phòng đã nhập.'],
      ['Thuế trên doanh thu', scenario.tax, 'Tính theo tỷ lệ thuế shop đã nhập.'],
      ['Lợi nhuận dự kiến', scenario.profit, 'Doanh thu thực thu trừ giá vốn, phí kênh, quảng cáo, vận hành và thuế.']
    ];
    return `<details class="price-group"><summary>Doanh thu và chi phí theo ${basis}</summary>
      <table class="price-data"><thead><tr><th scope="col">Chỉ số</th><th scope="col">${escape(context.currency)}</th></tr></thead><tbody>
        ${rows.map(([label,value,help]) => `<tr><th scope="row">${escape(label)}<small class="muted">${escape(help)}</small></th>
          <td class="${value < 0 ? 'price-negative' : ''}">${escape(formatMoney(value))}</td></tr>`).join('')}
      </tbody></table></details>`;
  }

  function sensitivityHtml() {
    return `<section class="price-chart"><label>Tỷ lệ hoàn muốn so sánh (%)
      <input data-price-rates type="text" inputmode="text" placeholder="Ví dụ: 5; 12,5; 20" value="${escape(formState.rates)}"></label>
      <div data-price-sensitivity></div></section>`;
  }

  function drawSensitivity() {
    const target = find('[data-price-sensitivity]');
    if (!target) return;
    const parsed = sensitivityRates(formState.rates, formState.values.returnRate);
    if (parsed.error) { target.textContent = parsed.error; return; }
    const rows = parsed.rates.map(rate => {
      const changed = calculatePricing(context.channel, { ...formState.values, returnRate: rate }, context.currency);
      return { label: formatPct(rate), value: changed.scenarios[0]?.profit };
    });
    target.innerHTML = chartTable('Lợi nhuận dự kiến theo tỷ lệ hoàn', rows, context.currency,
      'Các tỷ lệ hoàn do bạn giả định. Giữ nguyên mọi khoản còn lại trên mỗi đơn chốt.', formatMoney, 'Tỷ lệ hoàn');
  }

  function calculate() {
    const sourceFocused=document.activeElement===find('[data-price-source]');
    const result = calculatePricing(context.channel, formState.values, context.currency);
    const s = result.scenarios.find(item => item.id === formState.source) || result.scenarios[0];
    if (!s) {
      showUnavailable(result.errors.join(' ') || 'Chọn kênh bán để tính giá.');
      return;
    }
    formState.source = s.id;
    const basis = cod() ? 'đơn chốt' : 'đơn giao thành công';
    const sourceSelect = result.scenarios.length > 1 ? `<label>Nguồn đơn đang xem<select data-price-source>
      ${result.scenarios.map(item => `<option value="${escape(item.id)}" ${item.id === s.id ? 'selected' : ''}>${escape(item.label)}</option>`).join('')}
      </select></label>` : '';
    const errors = result.errors || [];
    for(const field of fields){
      const input=find(`[data-price-field="${field.key}"]`),hint=find(`[data-price-error="${field.key}"]`);
      const touched=Object.hasOwn(formState.values,field.key);
      const invalid=input.validity.badInput||input.validity.rangeUnderflow||input.validity.rangeOverflow;
      const missing=touched&&s.missing.includes(field.label);
      const modelError=errors.find(error=>error.startsWith(field.label+' '))||(field.key==='voucher'?errors.find(error=>error.startsWith('Voucher vượt')):'');
      const text=modelError||(invalid?'Nhập số từ '+(input.min||'0')+(input.max?' đến '+input.max:' trở lên')+'.':missing?'Cần bổ sung khoản này để tính đủ.':'');
      hint.textContent=text;input.setAttribute('aria-invalid',String(!!text));input.setAttribute('aria-describedby',hint.id);
    }
    const checkedPrice = finite(s.verifiedProfit) ? 'Tính xuôi ở giá này, lợi nhuận dự kiến ' + formatMoney(s.verifiedProfit) + '.' : '';
    find('[data-price-top]').innerHTML = sourceSelect + `<div class="price-recommendation">${metric('Giá bán để đạt mục tiêu', formatMoney(s.suggestedPrice), [s.priceNote, checkedPrice].filter(Boolean).join(' '))}</div><div class="price-metrics">
      ${metric(finite(s.profit) && s.profit < 0 ? 'Lỗ dự kiến' : 'Lợi nhuận dự kiến', formatMoney(s.profit), 'Trên một ' + basis, s.profit < 0)}
      ${metric('Biên lợi nhuận', formatPct(s.marginPct), 'Lợi nhuận chia cho doanh thu thu được.', s.marginPct < 0)}
      ${metric('Lợi nhuận theo giá vốn', formatPct(s.returnOnCostPct), 'Lợi nhuận chia cho giá vốn hàng bán.', s.returnOnCostPct < 0)}
      </div>${errors.length ? '<p class="error">' + errors.map(escape).join(' · ') + '</p>' : ''}
      ${s.missing.length ? `<details class="price-missing"><summary>Thiếu ${s.missing.length} khoản để tính lợi nhuận</summary><p>${s.missing.map(escape).join(', ')}</p></details>` : ''}`;
    find('[data-price-confirm-state]').textContent = formState.confirmed ? 'Đã xác nhận các khoản hiện có.' : '';
    if(sourceFocused)find('[data-price-source]')?.focus({preventScroll:true});
    find('[data-price-confirm]').disabled = !!errors.length || !Object.values(formState.values).some(value => value !== '');
    const suggestion = `<div class="price-metrics">
      ${metric('Hòa vốn theo tháng', finite(s.monthlyOrders) ? new Intl.NumberFormat('vi-VN').format(s.monthlyOrders) + ' ' + basis : '—', s.monthlyNote || 'Định phí tháng chia cho lãi mỗi đơn trước định phí phân bổ, làm tròn lên.')}
      ${cod() ? metric('CPA hòa vốn', formatMoney(s.breakEvenCPA), 'Số tiền quảng cáo tối đa trên một đơn chốt để không lỗ.')
        + metric('CPA mục tiêu', formatMoney(s.targetCPA), 'Số tiền quảng cáo tối đa trên một đơn chốt để đạt mức lãi đã chọn.') : ''}
      </div>`;
    const comparison = result.scenarios.map(item => ({label: item.label, value: item.profit}));
    const incomplete = result.scenarios.filter(item => !finite(item.profit));
    const report = find('[data-price-report]');
    const detailOpen = report.querySelector('details')?.open;
    report.innerHTML = detailTable(s) + suggestion + chartTable('Chi phí dự kiến trên ' + basis,
      s.components || [], context.currency, 'Theo các khoản đã nhập cho ' + s.label + '.', formatMoney)
      + (comparison.length > 1 ? chartTable('Lợi nhuận theo nguồn đơn', comparison, context.currency,
        'Dùng cùng giá bán và sản phẩm. Số âm thể hiện lỗ trên mỗi đơn.', formatMoney, 'Nguồn đơn')
        + (incomplete.length ? '<p class="small muted">Nguồn đơn chưa đủ dữ liệu: ' + incomplete.map(item => escape(item.label)).join(', ') + '.</p>' : '') : '')
      + (cod() ? sensitivityHtml() : '');
    if (detailOpen) report.querySelector('details').open = true;
    if (cod()) drawSensitivity();
    onChange({
      complete: finite(s.profit) && !errors.length, confirmed: formState.confirmed,
      currency: context.currency, profit: s.profit, source: s.label, missing: [...s.missing],
      issues: [...errors], netRevenue: s.netRevenue, marginPct: s.marginPct, suggestedPrice: s.suggestedPrice
    });
  }

  function recordField(key, value, status = '') {
    formState.values[key] = value;
    formState.checked[key] = status;
    formState.confirmed = false;
    find(`[data-price-status="${key}"]`).textContent = fieldState(key);
    calculate();
  }
  function clearConfirmation() {
    formState.confirmed = false;
    for (const [key, status] of Object.entries(formState.checked)) {
      formState.checked[key] = status.startsWith('Theo Excel') ? status.replace(' · đã xác nhận', ' · chưa xác nhận') : '';
      const label = find(`[data-price-status="${key}"]`);
      if (label) label.textContent = fieldState(key);
    }
  }
  container.addEventListener('input', event => {
    const control = event.target;
    if (control.matches('input[data-price-field]')) recordField(control.dataset.priceField, control.value);
    if (control.matches('[data-price-rates]')) {
      formState.rates = control.value;
      drawSensitivity();
    }
  });
  container.addEventListener('change', event => {
    const control = event.target;
    if (control.matches('select[data-price-field]')) recordField(control.dataset.priceField, control.value);
    if (control.matches('[data-price-source]')) {
      formState.source = control.value;
      clearConfirmation();
      calculate();
    }
    if (control.matches('[data-price-category]')) {
      formState.referenceCategory = control.value;
      const field = fields.find(f => f.key === 'platformRate');
      find('[data-price-reference="platformRate"]').innerHTML = referenceHtml(field);
    }
  });
  container.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if(button.hasAttribute('data-price-jump')){const output=find('.price-output');output.scrollIntoView({block:'start'});output.focus({preventScroll:true});}
    if(button.hasAttribute('data-price-back')){const group=find('[data-price-group]');if(group)group.open=true;find('[data-price-field]')?.focus();}
    if (button.hasAttribute('data-price-confirm')) {
      formState.confirmed = true;
      for (const key of Object.keys(formState.values)) {
        if (formState.values[key] === '') continue;
        formState.checked[key] = formState.checked[key]?.replace('chưa xác nhận', 'đã xác nhận') || 'Bạn đã xác nhận';
        find(`[data-price-status="${key}"]`).textContent = fieldState(key);
      }
      calculate();
    }
    if (button.hasAttribute('data-price-ref')) {
      const key = button.dataset.priceRef, ref = referenceFor(key);
      if (!ref) return;
      const value = String(ref.value);
      find(`[data-price-field="${key}"]`).value = value;
      recordField(key, value, 'Theo Excel · ' + ref.cell + ' · chưa xác nhận');
    }
  });
  function showUnavailable(message) {
    container.textContent = message;
    onChange({complete: false, confirmed: false, currency: context.currency, profit: null, source: '',
      missing: [message], issues: [], netRevenue: null, marginPct: null, suggestedPrice: null});
  }
  function updateContext(next) {
    const nextKey = pricingDraftKey(next);
    const changed = nextKey !== draftKey;
    context = { ...next };
    if (!changed) {
      if (!formState) return;
      if (formState.productName !== next.name) {
        formState.productName = next.name;
        if (formState.confirmed || Object.values(formState.checked).some(status => status.includes('đã xác nhận'))) {
          clearConfirmation();
          calculate();
        }
      }
      const selector = find('[data-price-category]');
      if (!formState?.referenceCategory && selector && references.categories.some(row => row.label === next.category)) {
        formState.referenceCategory = selector.value = next.category;
        find('[data-price-reference="platformRate"]').innerHTML = referenceHtml(fields.find(field => field.key === 'platformRate'));
      }
      return;
    }
    draftKey = nextKey;
    if (!next.currency) {
      formState = null;
      showUnavailable('Chọn đơn vị tiền ở phần sản phẩm để nhập chi phí và tính giá.');
      return;
    }
    if (!drafts.has(nextKey)) drafts.set(nextKey, draft());
    formState = drafts.get(nextKey);
    if (formState.productName !== next.name) {
      formState.productName = next.name;
      clearConfirmation();
    }
    fields = pricingFields(context.channel);
    references = feeReferences(context.channel);
    formatMoney = currencyFormat(context.currency);
    if (!formState.referenceCategory && references.categories.some(row => row.label === next.category)) {
      formState.referenceCategory = next.category;
    }
    build();
  }
  function reset() {
    drafts.clear();
    draftKey = null;
    updateContext(context);
  }
  updateContext(initialContext);
  return {updateContext, reset,
    exportDrafts:()=>[...drafts].filter(([,state])=>Object.keys(state.values).length).map(([key,state])=>[key,{...state,openGroups:[...state.openGroups]}]),
    restoreDrafts(rows){drafts.clear();for(const [key,state]of rows||[])drafts.set(key,{...draft(),...state,openGroups:new Set(state.openGroups||[])});draftKey=null;updateContext(context);}
  };
}
