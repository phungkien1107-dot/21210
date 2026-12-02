// Các số tiền dùng cùng đơn vị người dùng chọn, theo một sản phẩm trên mỗi đơn.
// Các tỷ lệ nhập theo phần trăm (ví dụ nhập 6 để biểu thị 6%).
const groups = {
  sale: 'Giá sản phẩm', operations: 'Vận hành', platform: 'Phí kênh bán',
  marketing: 'Nguồn đơn và quảng cáo', cod: 'Giao hàng và thu hộ', goal: 'Mục tiêu và hòa vốn'
};
const fields = {
  salePrice: ['Giá bán niêm yết','money','sale'],
  purchaseCost: ['Giá nhập một sản phẩm','money','sale'],
  inboundShipping: ['Vận chuyển nhập hàng phân bổ / sản phẩm','money','sale'],
  discountRate: ['Giảm giá shop chịu (% giá niêm yết)','percent','sale'],
  voucher: ['Voucher shop chịu / đơn','money','sale','Nhập số tiền sau khi đã tách phần sàn tài trợ.'],
  customerShipping: ['Tiền vận chuyển shop thực thu từ khách / đơn giao','money','sale','Chỉ nhập phần vận chuyển shop thực nhận. Phần sàn hoặc hãng vận chuyển giữ không tính vào đây.'],
  packaging: ['Đóng gói / đơn','money','operations'],
  allocatedFixed: ['Định phí vận hành phân bổ / đơn','money','operations','Chỉ nhập phần phân bổ từ tổng định phí tháng bên dưới.'],
  other: ['Chi phí khác / đơn','money','operations','Ví dụ KOC, livestream, biến phí khác. Không cộng lại các khoản đã nhập.'],
  outbound: ['Tiền shop trả hãng vận chuyển / đơn gửi','money','operations','Tính một lần cho cả đơn giao thành công và đơn bị hoàn.'],
  taxRate: ['Thuế shop chịu (% doanh thu thực thu)','percent','platform'],
  platformRate: ['Phí sàn theo ngành (% doanh thu)','percent','platform'],
  transactionRate: ['Phí giao dịch (% doanh thu)','percent','platform'],
  fixedFee: ['Phí xử lý / đơn giao','money','platform'],
  programRate: ['Tổng phí chương trình tham gia (% doanh thu)','percent','platform','Cộng tỷ lệ các chương trình thực sự tham gia, như voucher hoặc Flash Sale.'],
  programFixed: ['Phí chương trình cố định / đơn giao','money','platform','Ví dụ phí gói vận chuyển, tách khỏi số tiền shop trả hãng vận chuyển.'],
  lossRate: ['Dự phòng hàng lỗi, hoàn hủy, tồn kho (% doanh thu)','percent','operations'],
  affiliateRate: ['Hoa hồng tiếp thị liên kết tự nhiên (% doanh thu)','percent','marketing'],
  combinedAffiliateRate: ['Hoa hồng tiếp thị liên kết qua quảng cáo (% doanh thu)','percent','marketing'],
  adRate: ['Chi quảng cáo (% doanh thu)','percent','marketing','Chỉ áp dụng cho nguồn đơn quảng cáo.'],
  adTaxRate: ['Thuế quảng cáo (% tiền quảng cáo)','percent','marketing'],
  adOverheadRate: ['Chi phí quảng cáo hao hụt (% tiền quảng cáo)','percent','marketing','Là phần chi cộng thêm do hoàn, hủy tính theo tiền quảng cáo, không phải tỷ lệ đơn bị hoàn.'],
  cpa: ['Chi phí quảng cáo / đơn chốt (CPA)','money','marketing','Gồm chi phí trên cả đơn giao thành công và đơn bị hoàn.'],
  returnRate: ['Tỷ lệ đơn bị hoàn hoặc bom (%)','percent','cod'],
  returnShipping: ['Phí vận chuyển chiều về / đơn bị hoàn','money','cod'],
  resale: ['Hàng hoàn có thể bán lại?','select','cod','Nếu bán lại được, giá vốn sản phẩm chỉ tiêu hao ở đơn thành công.'],
  codRate: ['Phí thu hộ COD (% số tiền thu thành công)','percent','cod'],
  gift: ['Quà tặng / đơn giao thành công','money','cod'],
  targetBasis: ['Cơ sở tính lợi nhuận mong muốn','select','goal'],
  targetPct: ['Lợi nhuận mong muốn (%)','percent','goal','Mục tiêu trên doanh thu tối đa 100%; mục tiêu trên giá vốn có thể cao hơn.'],
  monthlyFixed: ['Tổng định phí mỗi tháng','money','goal','Nhập toàn bộ định phí tháng, gồm khoản đã phân bổ vào mỗi đơn. Khi tính hòa vốn, phần phân bổ được cộng lại đúng một lần.']
};
const common = ['salePrice','purchaseCost','inboundShipping','discountRate','voucher','customerShipping','packaging','allocatedFixed','other','outbound','taxRate'];
const platform = ['platformRate','transactionRate','fixedFee','programRate','programFixed','lossRate','affiliateRate','adRate','adTaxRate'];
const channelFields = {
  tiktok:[...platform,'combinedAffiliateRate','adOverheadRate'],
  shopee:platform, facebook:['returnRate','resale','returnShipping','codRate','gift','cpa'],
  website:['transactionRate','fixedFee','cpa']
};
const choices = {
  resale:[['yes','Có, bán lại được'],['no','Không, mất giá vốn']],
  targetBasis:[['cost','Theo giá vốn tiêu hao'],['revenue','Theo doanh thu thực nhận']]
};
export function pricingFields(channel) {
  if(!Object.hasOwn(channelFields,channel)) return [];
  return [...common,...channelFields[channel],'targetBasis','targetPct','monthlyFixed'].map(key=>{
    const [label,kind,group,help] = fields[key];
    return {key,label,kind,group:groups[group],help:help||'',optional:group==='goal',options:choices[key]};
  });
}

// Chép từ sheet “Phí ngành hàng”, B4:C28 và E4:F24; null = file không có dòng đó.
const categories = [
  ["Thời trang & Phụ kiện",12,9],
  ["Giày dép",12,9],
  ["Túi xách & Balo",12,9],
  ["Trang sức & Phụ kiện",13,10],
  ["Đồng hồ & Kính",13,null],
  ["Đồng hồ",null,10],
  ["Sắc đẹp / Mỹ phẩm",13,10],
  ["Chăm sóc cá nhân",12,9],
  ["Sức khỏe",10,8],
  ["Mẹ & Bé",12.5,9],
  ["Thời trang trẻ em",12,null],
  ["Nhà cửa & Đời sống",13,8],
  ["Đồ dùng nhà bếp",13,8],
  ["Nội thất",10,null],
  ["Bách hóa - Thực phẩm",10,6],
  ["Thể thao & Dã ngoại",12,8],
  ["Đồ chơi",12,8],
  ["Thú cưng",12,8],
  ["Ô tô - Xe máy & Phụ tùng",9,8],
  ["Điện tử & Phụ kiện",8,5],
  ["Điện gia dụng",7,null],
  ["Điện thoại & Máy tính bảng",5,null],
  ["Điện thoại & Phụ kiện",null,4],
  ["Máy tính & Laptop",5,4],
  ["Nhạc cụ & Phụ kiện",11.78,null],
  ["Sách & Văn phòng phẩm",8,6],
  ["Ngành hàng khác (mặc định)",12.5,8]
];
const reference = (value,cell,currency) => ({value,cell,currency});
export function feeReferences(channel) {
  const index = channel==='tiktok' ? 1 : channel==='shopee' ? 2 : 0;
  const refs = {};
  if(index) {
    const tiktok = index===1;
    const prefix = tiktok ? 'TikTok!' : 'Shopee!';
    refs.transactionRate=reference(tiktok?6:4,prefix+(tiktok?'D13':'D14'));
    refs.fixedFee=reference(3000,prefix+'E15','VND');
    refs.taxRate=reference(1.5,prefix+'D16');
    refs.programRate=reference(5.5,prefix+'D18 (giả định VXP+ / Voucher Extra trong file)');
    refs.programFixed=tiktok ? reference(1620,'TikTok!D17 (nếu tham gia)') : reference(2700,'Shopee!D17 (nếu tham gia)');
    refs.programFixed.currency='VND';
    refs.affiliateRate=reference(10,prefix+(tiktok?'D21':'D20'));
    refs.adRate=reference(10,prefix+(tiktok?'D24':'D22'));
    refs.adTaxRate=reference(tiktok?10:8,prefix+(tiktok?'D25':'D23'));
    refs.lossRate=reference(2,tiktok?'TikTok!D29:D30 (1% + 1%)':'Shopee!D26:D27 (1% + 1%)');
    if(tiktok) {
      refs.combinedAffiliateRate=reference(5,'TikTok!D22');
      refs.adOverheadRate=reference(3,'TikTok!D26');
    }
  } else if(channel==='facebook') {
    refs.codRate=reference(0.8,'Facebook!D15');
    refs.taxRate=reference(1.5,'Facebook!D24');
  }
  return {categories:index?categories.filter(row=>row[index]!==null).map(row=>({label:row[0],rate:row[index]})):[],fields:refs};
}

const sourceNames = {direct:'Đơn tự bán', affiliate:'Tiếp thị liên kết', ads:'Quảng cáo', combined:'Quảng cáo + tiếp thị liên kết', cod:'Facebook / COD', website:'Website'};
const sources = {tiktok:['direct','affiliate','ads','combined'], shopee:['direct','affiliate','ads'], facebook:['cod'], website:['website']};
const sourceFees = {
  direct:[], affiliate:['affiliateRate'], ads:['adRate','adTaxRate'],
  combined:['adRate','adTaxRate','combinedAffiliateRate'], cod:[], website:[]
};
function readFields(channel, raw) {
  const values={}, invalid=new Set();
  for(const field of pricingFields(channel)) {
    const value=raw[field.key];
    if(value==null || typeof value==='string' && !value.trim()) continue;
    if(field.kind==='select') {
      if(field.options.some(([key])=>key===value)) values[field.key]=value;
      else invalid.add(field.key);
      continue;
    }
    const number=typeof value==='number' || typeof value==='string' ? Number(value) : NaN;
    const bounded=field.kind==='percent' && !(field.key==='targetPct' && raw.targetBasis==='cost');
    if(!Number.isFinite(number) || number<0 || number>Number.MAX_SAFE_INTEGER || bounded&&number>100) invalid.add(field.key);
    else values[field.key]=number;
  }
  return {values,invalid};
}
const finite = n => Number.isFinite(n) ? n : null;
const ratio = (a,b) => a!=null && b>0 ? finite(100*a/b) : null;
const label = key => fields[key][0];
function requiredFor(channel, source) {
  const perSource = ['affiliateRate','adRate','adTaxRate','combinedAffiliateRate','adOverheadRate'];
  return [...common,...channelFields[channel].filter(key=>!perSource.includes(key)),...sourceFees[source],
    ...(channel==='tiktok' && ['ads','combined'].includes(source)?['adOverheadRate']:[])];
}

// Chỉ gọi khi các đầu vào của nguồn đơn đã xác nhận. Tiền vận chuyển đầu vào đã nằm trong giá vốn nhập.
function model(channel, source, v) {
  const cod=channel==='facebook', market=channel==='tiktok'||channel==='shopee';
  const success=cod ? 1-v.returnRate/100 : 1;
  const unit=v.purchaseCost+v.inboundShipping;
  const cost=unit*(cod && v.resale==='yes'?success:1);
  const commission=source==='affiliate' ? v.affiliateRate : source==='combined' ? v.combinedAffiliateRate : 0;
  const platformRate=market ? (v.platformRate+v.transactionRate+v.programRate+commission)/100
    : (cod?v.codRate:v.transactionRate)/100;
  const feeFixed=market ? v.fixedFee+v.programFixed : cod?0:v.fixedFee;
  const adCampaign=source==='ads'||source==='combined';
  const adShare=adCampaign ? v.adRate/100*(1+(v.adTaxRate+(channel==='tiktok'?v.adOverheadRate:0))/100) : 0;
  const adFixed=market?0:v.cpa;
  const taxShare=v.taxRate/100;
  const lossShare=market?v.lossRate/100:0;
  const shipping=v.outbound+(cod?v.returnRate/100*v.returnShipping:0);
  const ops=v.packaging+v.allocatedFixed+v.other+(cod?success*v.gift:0);
  const fixedTotal=cost+feeFixed+adFixed+shipping+ops;
  const shareTotal=platformRate+adShare+taxShare+lossShare;
  const priceShare=1-v.discountRate/100;
  function forward(price) {
    const productRevenue=(price*priceShare-v.voucher)*success;
    const netRevenue=productRevenue+v.customerShipping*success;
    const platformFees=feeFixed+platformRate*netRevenue;
    const advertising=adFixed+adShare*netRevenue;
    const operating=ops+shipping+lossShare*netRevenue;
    const tax=taxShare*netRevenue;
    const components=[
      {label:'Giá vốn tiêu hao',value:cost}, {label:'Phí kênh và hoa hồng',value:platformFees},
      {label:'Quảng cáo (gồm thuế quảng cáo nếu có)',value:advertising}, {label:'Đóng gói, vận hành và chi khác',value:ops},
      {label:'Vận chuyển giao và hoàn',value:shipping}, {label:'Dự phòng hoàn hủy và tồn kho',value:lossShare*netRevenue},
      {label:'Thuế trên doanh thu',value:tax}
    ];
    const profit=netRevenue-components.reduce((sum,item)=>sum+item.value,0);
    return {productRevenue,netRevenue,costOfGoods:cost,grossProfit:productRevenue-cost,platformFees,advertising,operating,tax,
      profit,marginPct:ratio(profit,netRevenue),returnOnCostPct:ratio(profit,cost),components};
  }
  return {forward,success,cost,priceShare,fixedTotal,shareTotal};
}

function scenario(channel, source, values, invalid, currency) {
  const v=values, keys=requiredFor(channel,source);
  const result={
    id:source,label:sourceNames[source],missing:[],netRevenue:null,productRevenue:null,costOfGoods:null,grossProfit:null,
    platformFees:null,advertising:null,operating:null,tax:null,profit:null,marginPct:null,returnOnCostPct:null,
    breakEvenCPA:null,targetCPA:null,suggestedPrice:null,verifiedProfit:null,priceNote:'',monthlyOrders:null,monthlyNote:'',components:[]
  };
  result.missing=keys.filter(key=>v[key]===undefined || invalid.has(key)).map(label);
  const cod=channel==='facebook';
  const success=cod ? v.returnRate===undefined?null:1-v.returnRate/100 : 1;
  const sale=v.salePrice*(1-v.discountRate/100)-v.voucher;
  const unit=v.purchaseCost+v.inboundShipping;
  if(success!==null && sale>=0) {
    result.productRevenue=sale*success;
    result.netRevenue=finite(result.productRevenue+v.customerShipping*success);
  }
  if(Number.isFinite(unit) && (!cod||v.resale==='no'||v.resale==='yes'&&success!==null)) result.costOfGoods=unit*(cod&&v.resale==='yes'?success:1);
  if(result.productRevenue!==null && result.costOfGoods!==null) result.grossProfit=result.productRevenue-result.costOfGoods;
  // Ngân sách tối đa cho quảng cáo không phụ thuộc CPA thực tế.
  // Tính riêng trước quảng cáo để người dùng vẫn thấy trần CPA khi chưa nhập số đo này.
  if(cod && sale>=0 && keys.every(key=>key==='cpa'||v[key]!==undefined && !invalid.has(key))) {
    const beforeAds=model(channel,source,{...v,cpa:0}).forward(v.salePrice);
    if(beforeAds.profit>=0) result.breakEvenCPA=beforeAds.profit;
    const basis=v.targetBasis==='cost'?beforeAds.costOfGoods:v.targetBasis==='revenue'?beforeAds.netRevenue:null;
    if(basis>0 && v.targetPct!==undefined) {
      const max=beforeAds.profit-basis*v.targetPct/100;
      if(max>=0) result.targetCPA=max;
    }
  }
  // Có thể giải giá mục tiêu trước khi nhập giá bán niêm yết.
  if(keys.some(key=>key!=='salePrice' && (v[key]===undefined||invalid.has(key)))) {
    result.priceNote='Cần bổ sung các chi phí và giả định của nguồn đơn.';
    result.monthlyNote='Chưa đủ dữ liệu để tính lãi đóng góp trên mỗi đơn.';
    return result;
  }
  const m=model(channel,source,v);
  const usablePrice=sale>=0 && !invalid.has('salePrice');
  if(usablePrice) Object.assign(result,m.forward(v.salePrice));
  const hasTarget=v.targetPct!==undefined && v.targetBasis!==undefined;
  const basisAvailable=v.targetBasis!=='cost'||m.cost>0;
  const targetShare=v.targetPct/100;
  if(!hasTarget) result.priceNote='Chưa nhập đủ mục tiêu lợi nhuận.';
  else if(!basisAvailable) result.priceNote='Giá vốn tiêu hao bằng 0, không thể tính mục tiêu theo giá vốn.';
  else {
    const retained=1-m.shareTotal-(v.targetBasis==='revenue'?targetShare:0);
    if(m.success<=0 || m.priceShare<=0 || retained<=0) result.priceNote='Không có giá đề xuất hợp lệ với mức giảm giá, tỷ lệ giao, phí và mục tiêu này.';
    else {
      const targetCost=v.targetBasis==='cost'?m.cost*targetShare:0;
      const requiredReceipts=(m.fixedTotal+targetCost)/retained;
      const minimumPrice=v.voucher/m.priceShare;
      let price=Math.max(minimumPrice,(requiredReceipts/m.success-v.customerShipping+v.voucher)/m.priceShare);
      if(currency) {
        // Làm tròn lên đến đơn vị thanh toán trước khi tính xuôi kiểm tra mục tiêu.
        const digits=new Intl.NumberFormat('vi-VN',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;
        const factor=10**digits;
        price=Math.ceil(price*factor)/factor;
      }
      const check=m.forward(price);
      const goal=targetShare*(v.targetBasis==='cost'?m.cost:check.netRevenue);
      if(price>0 && Number.isFinite(price) && check.netRevenue>0 && check.profit+1e-8*Math.max(1,Math.abs(goal),check.netRevenue)>=goal) {
        result.suggestedPrice=price;result.verifiedProfit=check.profit;
      } else result.priceNote='Không xác định được mức giá dương đạt mục tiêu.';
    }
  }
  if(result.profit===null) {
    result.monthlyNote='Chưa có lợi nhuận hợp lệ trên mỗi đơn.';
    return result;
  }
  if(v.monthlyFixed===undefined) result.monthlyNote='Chưa nhập tổng định phí tháng.';
  else if(v.monthlyFixed===0 && v.allocatedFixed>0) result.monthlyNote='Tổng định phí tháng bằng 0 nhưng vẫn có định phí phân bổ trên đơn. Kiểm tra lại.';
  else {
    const contribution=result.profit+v.allocatedFixed;
    if(contribution>0) {
      const orders=Math.ceil(v.monthlyFixed/contribution);
      if(Number.isSafeInteger(orders)) result.monthlyOrders=orders;
      else result.monthlyNote='Số đơn hòa vốn vượt phạm vi tính.';
    } else result.monthlyNote='Đơn hàng không tạo lãi đóng góp dương để bù định phí tháng.';
  }
  return result;
}
export function calculatePricing(channel, raw={}, currency) {
  if(!Object.hasOwn(sources,channel)) return {errors:['Kênh bán không hợp lệ.'],scenarios:[]};
  const {values,invalid}=readFields(channel,raw);
  const errors=Array.from(invalid,key=>label(key)+' không hợp lệ.');
  if(values.voucher>values.salePrice*(1-values.discountRate/100)) errors.push('Voucher vượt số tiền sản phẩm sau giảm giá.');
  return {errors,scenarios:sources[channel].map(source=>scenario(channel,source,values,invalid,currency))};
}
