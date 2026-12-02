import { clean, money, sizeAdvice } from './catalog.js';
import { ruleIntent, classify } from './ai.js';

export function isOpen(settings, time = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Ho_Chi_Minh', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(time).split(':').map(Number);
  const minutes = parts[0]*60 + parts[1], n = x => x.split(':').map(Number).reduce((h,m) => h*60+m);
  return minutes >= n(settings.open) && minutes < n(settings.close);
}
function measurements(text, memory) {
  const t = clean(text).replace(/,/g,'.');
  const h = /(?:cao\s*)?(\d{2,3}(?:\.\d+)?)\s*cm\b/.exec(t);
  const meter = /\b(\d)[m.](\d{2})\b/.exec(t);
  const w = /(?:nang\s*)?(\d{1,3}(?:\.\d+)?)\s*(?:kg|ky|can)\b/.exec(t);
  const height = h ? +h[1] : meter ? +meter[1]*100 + +meter[2] : null;
  const weight = w ? +w[1] : null;
  if (height !== null && (height < 80 || height > 250) || weight !== null && (weight < 15 || weight > 250)) return false;
  if (height !== null) memory.height = height;
  if (weight !== null) memory.weight = weight;
  if (/mac rong|thich rong/.test(t)) memory.fit = 'rộng';
  if (/mac vua|thich vua|mac om|thich om/.test(t)) memory.fit = 'vừa';
  const scale = unit => /k|nghin|ngan/.test(unit) ? 1000 : /tr/.test(unit) ? 1000000 : 1;
  const price = [...t.matchAll(/(\d{1,7}(?:\.\d+)?)\s*(k|nghin|ngan|trieu|tr|d|dong)\b/g)].map(m => Math.round(+m[1]*scale(m[2])));
  const range=/(\d{1,7})\s*[-–]\s*(\d{1,7})\s*(k|nghin|ngan|trieu|tr|dong)\b/.exec(t);
  if(range)price.push(+range[1]*scale(range[3]),+range[2]*scale(range[3]));
  if (price.length && !/\d\s*(cm|kg)/.test(t)) { memory.budgetMax = Math.max(...price); memory.budgetMin = price.length > 1 ? Math.min(...price) : 0; }
  return true;
}
export async function answer(store, cid, input, options = {}) {
  const c = store.get('SELECT * FROM conversations WHERE id=?', cid);
  if (!c) throw new Error('Không tìm thấy cuộc trò chuyện.');
  const text = String(input.text || '').trim(), test = c.channel === 'test';
  if ((!text && !input.image) || text.length > 2000) return { text:'Dạ mình gửi câu hỏi tối đa 2.000 ký tự hoặc một ảnh giúp em ạ.', suggestions:[] };
  store.message(cid, 'customer', text || '[Ảnh khách gửi]');
  const currentTime = test && options.time ? options.time : Date.now();
  store.run('UPDATE conversations SET last_customer=?,last_activity=? WHERE id=?', options.receivedAt || Date.now(), Date.now(), cid);
  if (store.paused(cid)) {
    const card=store.get('SELECT * FROM cards WHERE conversation_id=?',cid);
    if(card.staff_replied || card.status==='potential') store.run("UPDATE cards SET status='processing',staff_replied=0,created=?,updated=?,last_alert=?,reminder_count=0,apology=0 WHERE id=?",Date.now(),Date.now(),Date.now(),card.id);
    return { silent:true, text:'Bot đang tạm dừng để nhân viên hỗ trợ.', suggestions:[] };
  }
  const memory = JSON.parse(c.memory), started = memory.started;
  delete memory.appointment; // Dừng lượt đặt lịch còn sót từ phiên bản cũ.
  let products = store.products(test ? undefined : false).filter(p => p.visible);
  let faqs = store.faqs(test ? undefined : false);
  const settings = store.settings();
  let transfer = false;
  const interrupted = () => store.paused(cid) || store.get('SELECT version FROM conversations WHERE id=?',cid)?.version !== c.version;
  const finish = (text, suggestions = [], images = []) => {
    if (interrupted()) return { silent:true, text:'Bot đã dừng vì trạng thái hỗ trợ vừa thay đổi.', suggestions:[] };
    memory.started = true;
    store.memory(cid, memory);
    if (store.paused(cid)) return { silent:true, text:'Bot đang tạm dừng để nhân viên hỗ trợ.', suggestions:[] };
    const full = (!started ? 'Dạ em là trợ lý ảo của shop 2121. ' : '') + text;
    const result = { text:full, suggestions:transfer ? [] : suggestions.slice(0,3), images };
    store.message(cid, 'bot', full);
    return result;
  };
  const handoff = (reason, reply) => {
    if (interrupted()) return { silent:true, text:'Bot đã dừng để nhân viên hỗ trợ.', suggestions:[] };
    transfer = true;
    const product = products.find(p => p.id === memory.productId);
    const summary = [product?.name, memory.color && 'Màu ' + memory.color, memory.size && 'Size ' + memory.size, memory.height && memory.height + ' cm', memory.weight && memory.weight + ' kg', memory.advice].filter(Boolean).join(' · ');
    store.card(cid, reason, summary);
    if (!isOpen(settings, currentTime)) {
      return finish(`${reply} Nhân viên làm việc ${settings.open}–${settings.close} (giờ Việt Nam) và sẽ kiểm tra tin nhắn khi mở cửa ạ.`);
    }
    return finish(reply);
  };
  if (/ban la (nguoi|bot)|nguoi that khong|co phai.*nguoi/.test(clean(text))) return finish('Dạ em là trợ lý ảo của shop, em có thể báo nhân viên nếu mình cần ạ.');
  if (!measurements(text, memory)) return finish('Dạ số đo chưa hợp lý, mình kiểm tra lại chiều cao (80–250 cm) và cân nặng (15–250 kg) giúp em ạ?');
  const rules = ruleIntent(text, products, faqs, test ? options.imageKind : undefined);
  let intent = rules;
  try {
    if (options.fault && test) throw new Error('AI_' + options.fault.toUpperCase());
    // AI chỉ hiểu ý định/ảnh; giá, tồn kho và size luôn do code lấy từ database.
    if ((options.useAI || !test) && !['complaint','human','offtopic'].includes(rules.intent)) intent = await classify({ text, image:input.image, products, faqs, memory, history:store.all('SELECT role,text FROM messages WHERE conversation_id=? ORDER BY created DESC,rowid DESC LIMIT 6',cid).reverse(), env:options.env || process.env, fetcher:options.fetcher });
  } catch (error) {
    console.warn('[2121] AI:', /^AI_[A-Z0-9_]+$/.test(error.message) ? error.message : 'TIMEOUT_OR_NETWORK');
    return handoff('Hệ thống AI cần kiểm tra', 'Dạ em chưa xử lý được câu hỏi này, em đã báo nhân viên hỗ trợ mình ạ.');
  }
  // Đọc lại sau khi AI trả về: quản trị có thể vừa sửa giá/tồn kho trong lúc chờ.
  products=store.products(test?undefined:false).filter(p=>p.visible);
  faqs=store.faqs(test?undefined:false);
  if(intent.product_ids.some(key=>!products.some(p=>p.id===key))) return handoff('Dữ liệu sản phẩm vừa thay đổi','Dạ dữ liệu mẫu này vừa thay đổi, em đã báo nhân viên kiểm tra lại giúp mình ạ.');
  // Các dấu hiệu an toàn rõ ràng luôn được ưu tiên hơn phân loại của AI.
  if (['complaint','human','offtopic'].includes(rules.intent)) intent = { ...intent, intent:rules.intent };
  if (['receipt','defect'].includes(intent.image_kind) || intent.intent === 'complaint') return handoff('Khiếu nại / ảnh cần nhân viên kiểm tra', /di ung/.test(clean(text)) ? 'Dạ em rất tiếc về phản ánh của mình. Mình nên ngừng sử dụng sản phẩm và tìm hỗ trợ y tế khi cần; em đã báo nhân viên hỗ trợ ạ.' : 'Dạ em rất tiếc về bất tiện này, em đã báo nhân viên kiểm tra và hỗ trợ; em không thể xác nhận thanh toán hay hoàn tiền ạ.');
  if (intent.intent === 'human') return handoff('Khách yêu cầu người thật', 'Dạ em đã báo nhân viên hỗ trợ mình ạ.');
  if (intent.intent === 'offtopic' || intent.image_kind === 'unrelated') return finish('Dạ em chỉ hỗ trợ thông tin của shop thời trang, mình cần tư vấn sản phẩm nào ạ?');
  if (intent.image_kind === 'unmatched') return finish('Dạ em chưa tìm thấy mẫu tương ứng trong dữ liệu shop, mình muốn xem dòng sản phẩm nào ạ?');
  if (intent.image_kind === 'product') {
    const candidates = intent.product_ids.filter(key => products.some(p => p.id === key)).slice(0,2);
    if (!candidates.length) return finish('Dạ em chưa tìm thấy mẫu tương ứng trong dữ liệu shop ạ.');
    memory.candidates = candidates;
    return finish('Dạ mình đang quan tâm ' + candidates.map((key,index) => `${index ? 'B' : 'A'}: ${products.find(p => p.id === key).name}`).join(' hay ') + ' ạ?');
  }
  if (memory.candidates) {
    memory.candidates = memory.candidates.filter(key => products.some(p => p.id === key));
    if (!memory.candidates.length) {
      delete memory.candidates;
      return handoff('Mẫu ảnh không còn hiển thị', 'Dạ mẫu vừa đối chiếu hiện không còn trong danh sách tư vấn, em đã báo nhân viên kiểm tra ạ.');
    }
    const letter = /^(?:mau\s*)?([ab])(?:\s|$)/.exec(clean(text));
    const matched = letter ? memory.candidates[letter[1] === 'a' ? 0 : 1] : intent.product_ids.find(key => memory.candidates.includes(key));
    if (!matched) return finish('Dạ mình chọn mẫu A hay mẫu B trong các mẫu vừa đối chiếu ạ?');
    intent.product_ids = [matched]; intent.intent = 'product'; delete memory.candidates;
  }
  if (intent.intent === 'faq') {
    const faq = faqs.find(f => f.id === intent.faq_id);
    if (!faq) return handoff('Thiếu dữ liệu FAQ', 'Dạ em chưa có thông tin này, em đã báo nhân viên kiểm tra ạ.');
    return finish(faq.answer, ['Xem sản phẩm','Tư vấn size','Gặp nhân viên']);
  }
  if (intent.category && clean(intent.category) !== clean(memory.category)) {
    memory.category = intent.category; delete memory.productId; delete memory.color; delete memory.size; delete memory.advice;
  }
  let product = products.find(p => p.id === intent.product_ids[0]) || products.find(p => p.id === memory.productId);
  if (product && product.id !== memory.productId) { delete memory.color; delete memory.size; delete memory.advice; }
  if (product) {
    memory.productId = product.id; memory.category = product.category;
    const color = product.variants.find(v => new RegExp('(?:^|\\s)' + clean(v.color).replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '(?:$|\\s)').test(clean(text)))?.color;
    if (color) memory.color = color;
    const size = product.variants.find(v => new RegExp('(?:size\\s*|^)' + clean(v.size).replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '(?:$|\\s|[?.!,])').test(clean(text)))?.size;
    if (size) memory.size = size;
    store.run('INSERT INTO events(kind,product_id,test,created) VALUES(?,?,?,?)','product',product.id,test?1:0,Date.now());
    if (intent.intent === 'buy') return handoff('Khách muốn đặt hàng', 'Dạ em đã báo nhân viên hỗ trợ mình đặt mẫu này, hiện em chưa giữ hàng hay chốt đơn ạ.');
    if (intent.intent === 'size' && (!size || /tu van|chon|cao|nang|mac|\d\s*(cm|kg)/.test(clean(text)))) {
      const result = sizeAdvice(product,memory);
      if (result.size) memory.size = result.size;
      memory.advice = result.text;
      return result.handoff ? handoff('Cần kiểm tra bảng size', result.text) : finish(result.text,['Xem màu còn hàng','Gặp nhân viên']);
    }
    const variants = product.variants.filter(v => v.stock > 0 && (!memory.color || clean(v.color) === clean(memory.color)) && (!memory.size || v.size === memory.size));
    const stock = variants.length ? 'Còn hàng: ' + variants.slice(0,4).map(v => `${v.color}/${v.size}`).join(', ') + (variants.length>4?`; còn ${variants.length-4} lựa chọn khác`:'') : 'Hiện đã hết hàng ở lựa chọn này';
    const images = product.images.filter(i => !memory.color || clean(i.color) === clean(memory.color) || !i.color).slice(0,2).map(i=>i.url);
    const description=product.description.length>160?product.description.slice(0,157)+'…':product.description;
    return finish(`${product.name} — ${money(product.price)}. ${description} ${stock}.${product.promotion ? ' Ưu đãi và điều kiện: '+product.promotion : ''}`,['Tư vấn size','Xem màu còn hàng','Gặp nhân viên'],images);
  }
  if (intent.intent === 'buy' || intent.intent === 'browse' || intent.intent === 'product' || intent.intent === 'size' || memory.budgetMax) {
    if (!memory.category) return finish('Dạ mình đang tìm loại sản phẩm nào ạ?');
    if (!memory.budgetMax) return finish(`Dạ mình muốn xem ${memory.category} trong khoảng giá bao nhiêu ạ?`);
    const matches = products.filter(p => clean(p.category).includes(clean(memory.category)) && p.price >= (memory.budgetMin||0) && p.price <= memory.budgetMax && p.variants.some(v => v.stock > 0)).slice(0,2);
    if (!matches.length) return finish('Dạ hiện chưa có mẫu còn hàng phù hợp trong khoảng giá này, mình có muốn đổi khoảng giá không ạ?');
    return finish(matches.map(p => `${p.name}: ${money(p.price)}`).join('; ') + '. Mình muốn xem mẫu nào ạ?', matches.map(p => p.name.length <= 20 ? p.name : p.id));
  }
  if (/^(xin chao|chao|hello|hi|alo)[.!\s]*$/.test(clean(text))) return finish('Em có thể giúp mình xem mẫu, màu và tư vấn size. Mình đang tìm sản phẩm nào ạ?',['Xem sản phẩm','Chính sách đổi trả','Gặp nhân viên']);
  memory.unresolved = (memory.unresolved||0)+1;
  return handoff(memory.unresolved > 1 ? 'Khách hỏi lại chưa được giải quyết' : 'Thiếu dữ liệu trả lời', 'Dạ em chưa có đủ thông tin để trả lời chính xác, em đã báo nhân viên hỗ trợ mình ạ.');
}
