export const clean = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
export const money = value => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);
export const textField = (value, max = 500) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
export function publicUrl(value) {
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !host.includes('.') || host.includes(':') || /(^|\.)(localhost|local|internal|test|invalid)$/.test(host) || /^\d+(\.\d+){3}$/.test(host)) return false;
    return true;
  } catch { return false; }
}
export function validateProduct(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Dữ liệu sản phẩm chưa hợp lệ.');
  const p = { name: textField(value.name, 120), category: textField(value.category, 60), description: textField(value.description, 800), price: value.price, visible: value.visible === true, promotion: textField(value.promotion, 500) };
  if (!p.name || !p.category || !Number.isSafeInteger(p.price) || p.price <= 0 || p.price > 100000000) throw new Error('Tên, loại sản phẩm và giá nguyên dương (VND) là bắt buộc.');
  if (!Array.isArray(value.images) || value.images.length > 8 || !Array.isArray(value.variants) || !value.variants.length || value.variants.length > 100 || !Array.isArray(value.sizeChart) || value.sizeChart.length > 30) throw new Error('Cần 1–100 biến thể, tối đa 8 ảnh và 30 dòng bảng size.');
  p.images = value.images.map(i => {
    if (!i || !publicUrl(i.url)) throw new Error('Ảnh phải là đường dẫn HTTPS công khai hợp lệ.');
    return { url: i.url, color: textField(i.color, 40) };
  });
  const keys = new Set();
  p.variants = value.variants.map(v => {
    if (!v || typeof v !== 'object') throw new Error('Biến thể màu/size chưa hợp lệ.');
    const color = textField(v.color, 40), size = textField(v.size, 15), key = clean(color + '|' + size);
    if (!color || !size || !Number.isSafeInteger(v.stock) || v.stock < 0 || v.stock > 1000000 || keys.has(key)) throw new Error('Màu/size không được trùng; tồn kho phải là số nguyên không âm.');
    keys.add(key);
    return { color, size, stock: v.stock };
  });
  p.sizeChart = value.sizeChart.map(s => {
    if (!s || typeof s !== 'object') throw new Error('Dòng bảng size chưa hợp lệ.');
    if (!textField(s.size, 15) || !['heightMin', 'heightMax', 'weightMin', 'weightMax'].every(k => Number.isFinite(s[k])) || s.heightMin < 80 || s.heightMax > 250 || s.weightMin < 15 || s.weightMax > 250 || s.heightMin > s.heightMax || s.weightMin > s.weightMax || !p.variants.some(v => v.size === s.size)) throw new Error('Bảng size chưa hợp lệ; kiểm tra khoảng chiều cao (cm), cân nặng (kg) và size có trong biến thể.');
    return { size: s.size, heightMin: s.heightMin, heightMax: s.heightMax, weightMin: s.weightMin, weightMax: s.weightMax };
  });
  return p;
}
export function sizeAdvice(product, memory) {
  if (!product.sizeChart.length) return { handoff: true, text: 'Dạ mẫu này chưa có bảng size, em đã báo nhân viên kiểm tra giúp mình ạ.' };
  if (!memory.height || !memory.weight) return { text: memory.height ? 'Dạ mình cho em xin cân nặng (kg) để đối chiếu bảng size ạ?' : memory.weight ? 'Dạ mình cho em xin chiều cao (cm) để đối chiếu bảng size ạ?' : 'Dạ mình cho em xin chiều cao (cm) và cân nặng (kg) để đối chiếu bảng size ạ?' };
  const matches = product.sizeChart.filter(s => memory.height >= s.heightMin && memory.height <= s.heightMax && memory.weight >= s.weightMin && memory.weight <= s.weightMax).sort((a,b)=>a.weightMax-b.weightMax||a.heightMax-b.heightMax);
  if (!matches.length) return { handoff: true, text: 'Dạ số đo hiện chưa có trong bảng size mẫu này, em đã báo nhân viên tư vấn kỹ hơn ạ.' };
  if (matches.length > 1 && !memory.fit) return { text: 'Dạ số đo nằm giữa hai size, mình thích mặc vừa hay rộng ạ?' };
  const chosen = memory.fit === 'rộng' ? matches.at(-1) : matches[0];
  const available = product.variants.filter(v => v.size === chosen.size && v.stock > 0 && (!memory.color || clean(v.color) === clean(memory.color)));
  if (!available.length) return { text: `Dạ size ${chosen.size}${memory.color ? ' màu ' + memory.color : ''} phù hợp theo bảng đang hết hàng. Em chưa có căn cứ để khuyên đổi sang size khác ạ.` };
  return { size: chosen.size, text: `Dạ theo bảng size của ${product.name}, mình có thể tham khảo size ${chosen.size}; hiện còn màu ${[...new Set(available.map(v => v.color))].slice(0,4).join(', ')}. Độ vừa thực tế còn tùy kiểu mặc và số đo chi tiết ạ.` };
}
