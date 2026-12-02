import {Router} from 'express';
import {rateLimit} from 'express-rate-limit';
import {ownerId,iso} from './shop-sync.js';
import {createHealthAi} from './health-ai.js';

const dayMs=86400000,offset=7*3600000;
const categories=['valid','cancelled','returned','partial_return','pending'];
const costNames=['packaging','advertising','shipping','other'];
const error=message=>{throw Object.assign(new Error(message),{httpStatus:400});};
const own=(value,key)=>Object.hasOwn(value,key);
const finite=Number.isFinite;
const dateKey=time=>new Date(time+offset).toISOString().slice(0,10);
function dayStart(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))error('Ngày cần theo dạng YYYY-MM-DD.');
  const stamp=Date.parse(value+'T00:00:00+07:00');
  if(!finite(stamp)||dateKey(stamp)!==value)error('Ngày không hợp lệ.');
  return stamp;
}
export function healthPeriods(query={},now=Date.now()){
  const today=dayStart(dateKey(now)),range=query.range||'7d';
  let start,end;
  if(range==='custom'){start=dayStart(query.from);end=dayStart(query.to)+dayMs;}
  else{
    if(!['today','7d','30d'].includes(range))error('Khoảng thời gian chưa được hỗ trợ.');
    end=today+dayMs;start=end-({today:1,'7d':7,'30d':30}[range])*dayMs;
  }
  const days=(end-start)/dayMs;
  if(days<1||days>366||end>today+dayMs)error('Chọn khoảng 1–366 ngày, tối đa đến hôm nay.');
  const effectiveEnd=Math.min(end,now);
  const build=(a,b,through)=>({from:dateKey(a),to:dateKey(b-1),start:new Date(a).toISOString(),endExclusive:new Date(b).toISOString(),effectiveEnd:new Date(through).toISOString(),timeZone:'Asia/Ho_Chi_Minh',days});
  return {current:build(start,end,effectiveEnd),previous:build(start-days*dayMs,start,effectiveEnd-days*dayMs)};
}
function shape(value,allowed){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))error('Dữ liệu có trường không hợp lệ.');
}
function id(value){
  if(typeof value!=='string'||!value.trim()||value.length>160||/[\u0000-\u001f]/.test(value))error('Mã không hợp lệ.');
  return value.trim();
}
function currency(value){
  if(!Intl.supportedValuesOf('currency').includes(value))error('Đơn vị tiền tệ không hợp lệ.');
  return value;
}
function amount(value,unit){
  if(value===null)return null;
  if(!finite(value)||value<0||value>Number.MAX_SAFE_INTEGER||unit==='VND'&&!Number.isSafeInteger(value))error('Chi phí cần là số không âm, tiền VND là số nguyên.');
  return value;
}
export function initHealth(store){
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS health_settings(
      owner_id TEXT,platform TEXT,shop_id TEXT,data TEXT NOT NULL,
      PRIMARY KEY(owner_id,platform,shop_id),
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS health_sku_costs(
      owner_id TEXT,platform TEXT,shop_id TEXT,sku_id TEXT,effective_from TEXT,currency TEXT,data TEXT NOT NULL,
      PRIMARY KEY(owner_id,platform,shop_id,sku_id,effective_from,currency),
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS health_period_costs(
      owner_id TEXT,platform TEXT,shop_id TEXT,period_from TEXT,period_to TEXT,currency TEXT,data TEXT NOT NULL,
      PRIMARY KEY(owner_id,platform,shop_id,period_from,period_to,currency),
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
  `);
}
export function saveSettings(store,scope,input){
  shape(input,['statusMap','grossDefinition','settlementDefinition','feeDefinition','itemAmountDefinition','profitBasis','lowStockThreshold','staleHours','settledStatuses','expectedSettlementStatuses']);
  const old=store.get('SELECT data FROM health_settings WHERE owner_id=? AND platform=? AND shop_id=?',...scope);
  const result={...(old?JSON.parse(old.data):{}),...input};
  if(input.statusMap!==undefined){
    shape(input.statusMap,Object.keys(input.statusMap||{}));
    if(Object.keys(input.statusMap).length>80||Object.entries(input.statusMap).some(([key,value])=>!key||key.length>100||!categories.includes(value)))error('Ánh xạ trạng thái đơn không hợp lệ.');
  }
  for(const [key,allowed] of Object.entries({
    grossDefinition:['before_deductions_after_discounts'],
    settlementDefinition:['net_after_fees_refunds'],
    feeDefinition:['all_platform_deductions'],
    itemAmountDefinition:['line_total_before_refunds'],
    profitBasis:['settlement','revenue']
  }))if(input[key]!==undefined&&!allowed.includes(input[key]))error('Định nghĩa số liệu chưa được hỗ trợ.');
  for(const key of ['settledStatuses','expectedSettlementStatuses']){
    if(input[key]!==undefined&&(!Array.isArray(input[key])||input[key].length>30||input[key].some(value=>typeof value!=='string'||!value||value.length>100)))error('Danh sách trạng thái quyết toán không hợp lệ.');
  }
  if((result.settledStatuses||[]).some(value=>(result.expectedSettlementStatuses||[]).includes(value)))error('Trạng thái quyết toán thực tế và dự kiến phải tách riêng.');
  for(const [key,min,max] of [['lowStockThreshold',0,1000000],['staleHours',1,720]]){
    if(input[key]!==undefined&&(!Number.isSafeInteger(input[key])||input[key]<min||input[key]>max))error('Ngưỡng cấu hình không hợp lệ.');
  }
  result.updatedAt=new Date().toISOString();
  store.run('INSERT OR REPLACE INTO health_settings VALUES(?,?,?,?)',...scope,JSON.stringify(result));
  return result;
}
export function saveSkuCost(store,scope,input){
  shape(input,['skuId','effectiveFrom','currency','purchaseCost','inboundShipping','estimated']);
  const unit=currency(input.currency),sku=id(input.skuId),from=iso(input.effectiveFrom);
  if(!from||typeof input.estimated!=='boolean'||!own(input,'purchaseCost')||!own(input,'inboundShipping'))error('Cần ngày áp dụng, giá nhập, phí nhập và đánh dấu giá vốn dự kiến hay thực tế.');
  const data={purchaseCost:amount(input.purchaseCost,unit),inboundShipping:amount(input.inboundShipping,unit),estimated:input.estimated,updatedAt:new Date().toISOString()};
  store.run('INSERT OR REPLACE INTO health_sku_costs VALUES(?,?,?,?,?,?,?)',...scope,sku,from,unit,JSON.stringify(data));
  return {skuId:sku,effectiveFrom:from,currency:unit,...data};
}
export function savePeriodCost(store,scope,input){
  shape(input,['from','to','currency','asOf',...costNames]);
  const start=dayStart(input.from),end=dayStart(input.to),unit=currency(input.currency),asOf=iso(input.asOf);
  if(end<start||end-start>365*dayMs||!asOf||Date.parse(asOf)>Date.now())error('Kỳ hoặc thời điểm chi phí chưa hợp lệ.');
  const data={asOf,updatedAt:new Date().toISOString()};
  for(const key of costNames){
    const row=input[key];
    if(row===undefined||row===null){data[key]=null;continue;}
    shape(row,['amount','includedInSettlement','estimated']);
    if(!own(row,'amount')||typeof row.includedInSettlement!=='boolean'||typeof row.estimated!=='boolean')error('Mỗi khoản cần số tiền, đánh dấu đã khấu trừ và dự kiến hay thực tế.');
    data[key]={...row,amount:amount(row.amount,unit)};
  }
  store.run('INSERT OR REPLACE INTO health_period_costs VALUES(?,?,?,?,?,?,?)',...scope,input.from,input.to,unit,JSON.stringify(data));
  return data;
}
export function readCosts(store,scope,query){
  shape(query,['from','to','currency']);
  const from=dayStart(query.from),to=dayStart(query.to),unit=currency(query.currency);
  if(to<from||to-from>365*dayMs)error('Kỳ chi phí chưa hợp lệ.');
  const period=store.get('SELECT data FROM health_period_costs WHERE owner_id=? AND platform=? AND shop_id=? AND period_from=? AND period_to=? AND currency=?',...scope,query.from,query.to,unit);
  const settings=store.get('SELECT data FROM health_settings WHERE owner_id=? AND platform=? AND shop_id=?',...scope);
  return {from:query.from,to:query.to,currency:unit,periodCosts:period?JSON.parse(period.data):null,settings:settings?JSON.parse(settings.data):{},
    skuCosts:store.all('SELECT sku_id,effective_from,data FROM health_sku_costs WHERE owner_id=? AND platform=? AND shop_id=? AND currency=? ORDER BY effective_from DESC,sku_id LIMIT 1000',...scope,unit).map(row=>({skuId:row.sku_id,effectiveFrom:row.effective_from,...JSON.parse(row.data)}))};
}
const sum=(rows,get)=>{
  if(rows.some(row=>!finite(get(row))))return null;
  const total=rows.reduce((value,row)=>value+get(row),0);
  return finite(total)&&Math.abs(total)<=Number.MAX_SAFE_INTEGER?total:null;
};
const inPeriod=(value,period)=>typeof value==='string'&&value>=period.start&&value<period.effectiveEnd;
function loadRows(store,scope,dataset){
  return store.all('SELECT data FROM sync_records WHERE owner_id=? AND platform=? AND shop_id=? AND dataset=?',...scope,dataset).map(row=>JSON.parse(row.data));
}
function coverage(state,period,rows){
  if(!state)return 'unverified';
  if(state.status==='error'||state.error_code)return 'error';
  if(state.completeness==='unverified'||rows.some(row=>row.verification!=='verified'))return 'unverified';
  if(state.completeness==='full'&&state.coverage_from<=period.start&&state.coverage_to>=period.effectiveEnd)return 'full';
  return 'partial';
}
function calculatePeriod(store,scope,period,settings,all,states,unit,topBy){
  const missingDates=all.orders.some(order=>!order.createdAt);
  const orders=all.orders.filter(order=>inPeriod(order.createdAt,period));
  const orderIds=new Set(orders.map(order=>order.orderId));
  const items=all.orderItems.filter(item=>orderIds.has(item.orderId));
  const settlements=all.settlements.filter(row=>row.orderId&&orderIds.has(row.orderId));
  const group=order=>settings.statusMap&&own(settings.statusMap,order.status)?settings.statusMap[order.status]:null;
  const statusKnown=orders.every(order=>group(order));
  const soldOrders=orders.filter(order=>['valid','returned','partial_return'].includes(group(order)));
  const soldIds=new Set(soldOrders.map(order=>order.orderId));
  const soldItems=items.filter(item=>soldIds.has(item.orderId));
  const quality=dataset=>coverage(states[dataset],period,all[dataset]);
  const assumptions=['Định nghĩa chỉ số và ánh xạ trạng thái theo cấu hình của chủ shop.'];
  if(Object.values(all).flat().some(row=>row.verification!=='verified'))assumptions.push('Nguồn đồng bộ chưa được xác minh với sàn, kết quả tính trên các bản ghi đang có.');
  const metric=(value,measurement,definition,datasets=['orders'],extra={})=>{
    let completeness=datasets.map(quality).find(value=>value==='error')||datasets.map(quality).find(value=>value==='unverified')
      ||(datasets.every(dataset=>quality(dataset)==='full')&&!missingDates?'full':'partial');
    const hasRecords=datasets.every(dataset=>all[dataset].length||quality(dataset)==='full');
    if(!hasRecords)value=null;
    if(typeof value==='number'&&(!finite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER))value=null;
    const sources=datasets.map(dataset=>({dataset,sources:[...new Set(all[dataset].map(row=>row.source).filter(Boolean))],updatedAt:states[dataset]?.last_success_at||null,completeness:quality(dataset)}));
    const updated=sources.map(row=>row.updatedAt).filter(Boolean).sort().at(-1)||null;
    return {value,unit:measurement,period,source:sources,updatedAt:updated,completeness,
      definition,type:value===null?'unavailable':completeness==='full'?'actual':'estimated',...extra};
  };
  const money=(rows,key,allowEmpty=false)=>unit&&(rows.length||allowEmpty)&&rows.every(row=>row.currency===unit)?sum(rows,row=>row[key]):null;
  const countAvailable=orders.length>0||quality('orders')==='full';
  const count=predicate=>countAvailable&&statusKnown?orders.filter(predicate).length:null;
  const gross=money(orders,'grossAmount',quality('orders')==='full'),refund=money(orders,'refundAmount',quality('orders')==='full');
  const revenue=settings.grossDefinition==='before_deductions_after_discounts'&&gross!==null&&refund!==null&&orders.every(order=>order.refundAmount<=order.grossAmount)?gross-refund:null;
  const actualRows=settlements.filter(row=>settings.settledStatuses?.includes(row.settlementStatus));
  const expectedRows=settlements.filter(row=>settings.expectedSettlementStatuses?.includes(row.settlementStatus));
  const settlementKnown=Array.isArray(settings.settledStatuses)&&Array.isArray(settings.expectedSettlementStatuses)
    &&settlements.every(row=>[...settings.settledStatuses,...settings.expectedSettlementStatuses].includes(row.settlementStatus));
  const settlementsComplete=countAvailable&&orders.every(order=>order.settlementsComplete===true)
    &&orders.every(order=>settlements.some(row=>row.orderId===order.orderId));
  const actual=settlementKnown?money(actualRows,'settlementAmount',settlementsComplete):null;
  const expected=settlementKnown?money(expectedRows,'settlementAmount',settlementsComplete):null;
  const fees=settlementKnown?money(actualRows,'fees',settlementsComplete):null;
  const adjustments=settlementKnown?money(actualRows,'adjustments',settlementsComplete):null;
  const completeItems=orders.every(order=>order.itemsComplete===true);
  const quantities=statusKnown&&completeItems&&soldOrders.every(order=>soldItems.some(item=>item.orderId===order.orderId))?sum(soldItems,item=>item.quantity):null;
  const soldGroup=new Map(soldOrders.map(order=>[order.orderId,group(order)]));
  const netQuantities=quantities!==null?sum(soldItems,item=>{
    const hasReturn=['returned','partial_return'].includes(soldGroup.get(item.orderId));
    if(hasReturn&&(!finite(item.returnedQuantity)||item.returnedQuantity>item.quantity))return null;
    return item.quantity-(hasReturn?item.returnedQuantity:0);
  }):null;
  const metrics={
    orders:metric(countAvailable?orders.length:null,'order','Số mã đơn duy nhất, chọn theo thời gian tạo đơn.'),
    validOrders:metric(count(order=>['valid','returned','partial_return'].includes(group(order))),'order','Đơn thuộc nhóm hợp lệ hoặc đã giao có hoàn, theo ánh xạ trạng thái.'),
    cancelledOrders:metric(count(order=>group(order)==='cancelled'),'order','Đơn hủy theo ánh xạ trạng thái.'),
    returnedOrders:metric(count(order=>['returned','partial_return'].includes(group(order))),'order','Đơn có trả hàng toàn phần hoặc một phần, theo ánh xạ trạng thái.'),
    fullReturnedOrders:metric(count(order=>group(order)==='returned'),'order','Đơn trả hàng toàn bộ.'),
    partialReturnedOrders:metric(count(order=>group(order)==='partial_return'),'order','Đơn trả hàng một phần.'),
    grossSales:metric(gross,unit,'Tổng grossAmount của đơn tạo trong kỳ, theo giá trị nguồn; gồm đơn hủy nếu nguồn có ghi nhận.'),
    adjustedRevenue:metric(revenue,unit,'Doanh thu trước khấu trừ, sau giảm giá và trừ refundAmount; cần định nghĩa nguồn phù hợp.'),
    actualSettlement:metric(actual,unit,'Tổng quyết toán thực tế gắn với đơn tạo trong kỳ, không lọc theo ngày tiền về.',['orders','settlements']),
    expectedSettlement:metric(expected,unit,'Tổng quyết toán dự kiến gắn với đơn tạo trong kỳ, tách riêng tiền thực tế.',['orders','settlements']),
    soldQuantity:metric(quantities,'item','Số lượng đã giao trước trả hàng, chỉ tính dòng của nhóm đơn hợp lệ/hoàn.',['orders','orderItems']),
    netSoldQuantity:metric(netQuantities,'item','Số lượng đã giao trừ số lượng trả hàng thực tế, cần đủ returnedQuantity cho các dòng có trả hàng.',['orders','orderItems']),
    fees:metric(fees,unit,'Tổng phí từ quyết toán thực tế gắn với tập đơn. Nguồn hiện chỉ có tổng phí, chưa phân loại khoản phí.',['orders','settlements']),
    adjustments:metric(adjustments,unit,'Điều chỉnh quyết toán theo dấu do nguồn cung cấp.',['orders','settlements'])
  };
  const validRefunds=orders.every(order=>finite(order.refundAmount)&&finite(order.grossAmount)&&order.refundAmount<=order.grossAmount);
  metrics.partiallyRefundedOrders=metric(countAvailable&&validRefunds?orders.filter(order=>order.refundAmount>0&&order.refundAmount<order.grossAmount).length:null,'order','Số đơn hoàn tiền một phần, phân biệt với trả hàng vật lý.');
  metrics.fullyRefundedOrders=metric(countAvailable&&validRefunds?orders.filter(order=>order.grossAmount>0&&order.refundAmount===order.grossAmount).length:null,'order','Số đơn hoàn tiền bằng toàn bộ grossAmount.');
  metrics.feeDetails=metric(settlements.length?settlements.map(row=>({settlementId:row.settlementId,orderId:row.orderId,fees:row.fees,adjustments:row.adjustments,settlementStatus:row.settlementStatus,type:settings.settledStatuses?.includes(row.settlementStatus)?'actual':settings.expectedSettlementStatuses?.includes(row.settlementStatus)?'estimated':'unavailable'})):null,
    unit,'Chi tiết tổng phí và điều chỉnh theo từng giao dịch, giữ riêng trạng thái thực tế/dự kiến.',['orders','settlements']);
  for(const [name,numerator] of [['cancellationRate','cancelledOrders'],['returnRate','returnedOrders']]){
    const denominator=metrics.orders.value;
    metrics[name]=metric(denominator>0&&metrics[numerator].value!==null?metrics[numerator].value/denominator*100:null,'percent','Số đơn tương ứng chia số đơn tạo trong cùng kỳ, mỗi mã đơn tính một lần.');
  }
  const grouped=new Map();
  let topComplete=quantities!==null;
  for(const item of soldItems){
    if(!item.productId||!finite(item.quantity)||(topBy==='revenue'&&(!finite(item.amount)||item.currency!==unit||settings.itemAmountDefinition!=='line_total_before_refunds'))){topComplete=false;continue;}
    const row=grouped.get(item.productId)||{productId:item.productId,productName:item.productName,quantity:0,revenue:topBy==='revenue'?0:null};
    row.quantity+=item.quantity;if(topBy==='revenue')row.revenue+=item.amount;grouped.set(item.productId,row);
  }
  metrics.topProducts=metric(topComplete?[...grouped.values()].sort((a,b)=>b[topBy]-a[topBy]||a.productId.localeCompare(b.productId)).slice(0,5):null,topBy==='revenue'?unit:'item',
    'Top 5 sản phẩm theo '+(topBy==='revenue'?'tổng tiền dòng trước hoàn tiền.':'số lượng trước trả hàng.'),['orders','orderItems']);
  const series=[];
  for(let cursor=Date.parse(period.start);cursor<Date.parse(period.effectiveEnd);cursor+=dayMs){
    const rows=orders.filter(order=>dateKey(Date.parse(order.createdAt))===dateKey(cursor));
    const total=money(rows,'grossAmount',quality('orders')==='full'),back=money(rows,'refundAmount',quality('orders')==='full');
    const dailyPeriod={...period,from:dateKey(cursor),to:dateKey(cursor),start:new Date(cursor).toISOString(),endExclusive:new Date(cursor+dayMs).toISOString(),effectiveEnd:new Date(Math.min(cursor+dayMs,Date.parse(period.effectiveEnd))).toISOString(),days:1};
    const dailyMetric=(value,measurement,definition)=>metric(value,measurement,definition,['orders'],{period:dailyPeriod});
    series.push({date:dateKey(cursor),orders:dailyMetric(rows.length||quality('orders')==='full'?rows.length:null,'order','Số mã đơn tạo trong ngày tại Việt Nam.'),
      grossSales:dailyMetric(total,unit,'Tổng grossAmount của đơn tạo trong ngày.'),
      adjustedRevenue:dailyMetric(settings.grossDefinition==='before_deductions_after_discounts'&&rows.every(order=>order.refundAmount<=order.grossAmount)&&total!==null&&back!==null?total-back:null,unit,'Doanh thu ngày sau hoàn tiền, trước khấu trừ.')});
  }
  metrics.dailySeries=metric(series,'daily','Chuỗi theo ngày tạo đơn tại Việt Nam, ngày thiếu độ bao phủ giữ null.');
  const issues=[];
  if(missingDates)issues.push('Có đơn thiếu thời gian tạo, chưa xác định được kỳ.');
  const profit=calculateProfit(store,scope,period,settings,orders,items,settlements,group,unit,revenue,actual,expected,fees,adjustments,issues);
  metrics.costOfGoods=metric(profit.costOfGoods??null,unit,'Giá vốn tiêu hao của đúng tập đơn, theo SKU/ngày áp dụng và tình trạng hoàn kho.',['orders','orderItems']);
  metrics.outsideCosts=metric(profit.outsideCosts??null,unit,'Chi phí đúng kỳ chưa khấu trừ trong quyết toán hoặc phí nguồn.',['orders']);
  if(profit.goodsEstimated&&metrics.costOfGoods.value!==null)metrics.costOfGoods.type='estimated';
  if(profit.outsideEstimated&&metrics.outsideCosts.value!==null)metrics.outsideCosts.type='estimated';
  metrics.profit=metric(profit.value,unit,profit.definition,['orders','orderItems','settlements'],{message:profit.value===null?'Chưa đủ dữ liệu tính lợi nhuận':null,assumptions:profit.assumptions,missing:issues});
  if(profit.asOf)for(const key of ['costOfGoods','outsideCosts','profit']){metrics[key].period={...period,effectiveEnd:profit.asOf,asOf:profit.asOf};if(metrics[key].value!==null)metrics[key].type='estimated';}
  if(profit.estimated&&metrics.profit.value!==null)metrics.profit.type='estimated';
  return {metrics,assumptions,issues,orders};
}

function calculateProfit(store,scope,period,settings,orders,items,settlements,group,unit,revenue,actual,expected,fees,adjustments,issues){
  const assumptions=[],result={value:null,definition:'Lợi nhuận theo cơ sở '+(settings.profitBasis||'chưa chọn')+', cùng tập đơn tạo trong kỳ.',assumptions,estimated:false};
  if(!orders.length||!unit||!settings.profitBasis){issues.push('Thiếu tập đơn, tiền tệ hoặc cơ sở tính lợi nhuận.');return result;}
  const costs=store.all('SELECT sku_id,effective_from,data FROM health_sku_costs WHERE owner_id=? AND platform=? AND shop_id=? AND currency=? ORDER BY effective_from DESC',...scope,unit);
  let goodsCost=0;
  const beforeCostIssues=issues.length;
  for(const order of orders){
    const lines=items.filter(item=>item.orderId===order.orderId);
    if(!group(order)||group(order)==='pending'||order.itemsComplete!==true||!lines.length){issues.push('Thiếu trạng thái hoàn tất hoặc đủ dòng hàng của đơn '+order.orderId);continue;}
    for(const item of lines){
      const entry=costs.find(row=>row.sku_id===item.skuId&&row.effective_from<=order.createdAt);
      const cost=entry?JSON.parse(entry.data):null;
      if(!cost||!finite(cost.purchaseCost)||!finite(cost.inboundShipping)||!finite(item.quantity)){issues.push('Thiếu giá vốn/phí nhập hoặc số lượng SKU '+(item.skuId||'chưa rõ'));continue;}
      let consumed=item.quantity;
      if(['returned','partial_return','cancelled'].includes(group(order))||order.refundAmount>0){
        if(finite(item.consumedQuantity)&&item.consumedQuantity<=item.quantity)consumed=item.consumedQuantity;
        else if(group(order)!=='cancelled'&&finite(item.returnedQuantity)&&finite(item.restockedQuantity)&&item.restockedQuantity<=item.returnedQuantity&&item.returnedQuantity<=item.quantity)consumed=item.quantity-item.restockedQuantity;
        else{issues.push('Thiếu tình trạng tiêu hao/hoàn kho SKU '+item.skuId);continue;}
      }
      // Cùng biểu diễn với pricing.js: giá nhập cộng vận chuyển nhập trên một sản phẩm.
      goodsCost+=(cost.purchaseCost+cost.inboundShipping)*consumed;
      if(!finite(goodsCost)||Math.abs(goodsCost)>Number.MAX_SAFE_INTEGER)issues.push('Tổng giá vốn vượt phạm vi số tiền tính chính xác.');
      if(cost.estimated){result.estimated=true;result.goodsEstimated=true;}
    }
  }
  if(issues.length===beforeCostIssues)result.costOfGoods=goodsCost;
  const stored=store.get('SELECT data FROM health_period_costs WHERE owner_id=? AND platform=? AND shop_id=? AND period_from=? AND period_to=? AND currency=?',...scope,period.from,period.to,unit);
  const extra=stored?JSON.parse(stored.data):null;
  // Kỳ đang chạy: chỉ dùng mốc chi phí nếu toàn bộ dữ liệu tài chính đã có ở mốc đó.
  // Có bản ghi cập nhật sau mốc này thì vẫn báo thiếu, không ghép tiền cũ với đơn mới.
  let coverageEnd=period.effectiveEnd;
  if(extra?.asOf>=period.start&&extra.asOf<coverageEnd&&coverageEnd<period.endExclusive&&
    [...orders,...items,...settlements].every(row=>row.updatedAt&&row.updatedAt<=extra.asOf&&(!row.createdAt||row.createdAt<extra.asOf))){
    coverageEnd=extra.asOf;result.asOf=coverageEnd;result.estimated=true;
    assumptions.push('Lợi nhuận tạm tính đến '+coverageEnd+'; dữ liệu đơn và quyết toán chưa thay đổi sau mốc chi phí này.');
  }
  let outside=0;
  if(!extra||extra.asOf<coverageEnd)issues.push('Thiếu chi phí bổ sung đúng kỳ và đủ thời điểm bao phủ.');
  for(const key of costNames){
    const row=extra?.[key];
    if(!row||!finite(row.amount)){issues.push('Thiếu xác nhận chi phí '+key);continue;}
    if(!row.includedInSettlement)outside+=row.amount;
    if(row.estimated){result.estimated=true;result.outsideEstimated=true;}
  }
  if(extra&&extra.asOf>=coverageEnd&&costNames.every(key=>finite(extra[key]?.amount)))result.outsideCosts=outside;
  let base=null;
  const mapped=new Set(settlements.map(row=>row.orderId));
  if(orders.some(order=>order.settlementsComplete!==true))issues.push('Chưa xác nhận đủ các giao dịch quyết toán/phí cho từng đơn.');
  if(settings.profitBasis==='settlement'){
    if(settings.settlementDefinition!=='net_after_fees_refunds'||orders.some(order=>!mapped.has(order.orderId))||expected!==0||actual===null||settlements.some(row=>!settings.settledStatuses?.includes(row.settlementStatus)))issues.push('Chưa đủ quyết toán ròng thực tế cho đúng tập đơn.');
    else base=actual;
  }else{
    if(settings.grossDefinition!=='before_deductions_after_discounts'||settings.feeDefinition!=='all_platform_deductions'||revenue===null||fees===null||adjustments===null||expected!==0||settlements.some(row=>!settings.settledStatuses?.includes(row.settlementStatus))||orders.some(order=>!mapped.has(order.orderId)))issues.push('Thiếu định nghĩa hoặc doanh thu, hoàn tiền, phí và điều chỉnh đầy đủ.');
    else base=revenue-fees+adjustments;
  }
  if(result.estimated)assumptions.push('Có giá vốn hoặc chi phí do người dùng đánh dấu là dự kiến.');
  if(!issues.length&&base!==null)result.value=base-goodsCost-outside;
  return result;
}

export function shopHealth(store,owner,query={},now=Date.now()){
  const allowed=['platform','shopId','range','from','to','currency','topBy'];
  if(Object.keys(query).some(key=>!allowed.includes(key)||typeof query[key]!=='string'))error('Bộ lọc không hợp lệ.');
  if(query.platform&&!['shopee','tiktok'].includes(query.platform)||query.shopId&&!query.platform)error('Chọn sàn khi lọc shop.');
  if(query.topBy&&!['quantity','revenue'].includes(query.topBy))error('Chọn top theo quantity hoặc revenue.');
  if(query.currency)currency(query.currency);
  const periods=healthPeriods(query,now),shops=store.all('SELECT * FROM sync_shops WHERE owner_id=?',owner)
    .filter(shop=>(!query.platform||shop.platform===query.platform)&&(!query.shopId||shop.shop_id===query.shopId));
  if(query.shopId&&!shops.length)throw Object.assign(new Error('Không tìm thấy shop của tài khoản.'),{httpStatus:404});
  const results=shops.map(shop=>{
    const scope=[owner,shop.platform,shop.shop_id];
    const settings=JSON.parse(store.get('SELECT data FROM health_settings WHERE owner_id=? AND platform=? AND shop_id=?',...scope)?.data||'{}');
    const all=Object.fromEntries(['orders','orderItems','inventory','settlements'].map(dataset=>[dataset,loadRows(store,scope,dataset)]));
    const states=Object.fromEntries(store.all('SELECT * FROM sync_states WHERE owner_id=? AND platform=? AND shop_id=?',...scope).map(row=>[row.dataset,row]));
    const relevantOrders=all.orders.filter(row=>inPeriod(row.createdAt,periods.current)||inPeriod(row.createdAt,periods.previous));
    const relevantIds=new Set(relevantOrders.map(row=>row.orderId));
    const currencies=[...new Set([...relevantOrders,...all.settlements.filter(row=>relevantIds.has(row.orderId))].map(row=>row.currency).filter(Boolean))];
    const unit=query.currency||(currencies.length===1?currencies[0]:null);
    const current=calculatePeriod(store,scope,periods.current,settings,all,states,unit,query.topBy||'quantity');
    const previous=calculatePeriod(store,scope,periods.previous,settings,all,states,unit,query.topBy||'quantity');
    const changes={};
    for(const name of ['orders','grossSales','adjustedRevenue','cancellationRate','returnRate']){
      const a=current.metrics[name],b=previous.metrics[name];
      const comparable=a.type==='actual'&&b.type==='actual'&&a.completeness==='full'&&b.completeness==='full'&&finite(a.value)&&finite(b.value)&&b.value>0;
      changes[name]={value:comparable?(a.value-b.value)/b.value*100:null,unit:'percent',period:periods.current,source:a.source,updatedAt:a.updatedAt,
        completeness:comparable?'full':'unverified',definition:'Thay đổi tương đối so với khoảng liền trước, cùng số ngày và thời gian đã trôi qua.',type:comparable?'actual':'unavailable'};
    }
    const threshold=settings.lowStockThreshold??5;
    const low=all.inventory.filter(row=>finite(row.availableStock)&&row.availableStock<threshold);
    let inventoryQuality=coverage(states.inventory,periods.current,all.inventory);
    if(inventoryQuality==='full'&&all.inventory.some(row=>!finite(row.availableStock)))inventoryQuality='partial';
    const inventoryAvailable=all.inventory.some(row=>finite(row.availableStock));
    current.metrics.lowStock={value:inventoryAvailable?low.map(row=>({skuId:row.skuId,availableStock:row.availableStock,observedAt:row.observedAt})):null,
      unit:'SKU',period:{asOf:new Date(now).toISOString(),timeZone:'Asia/Ho_Chi_Minh'},source:[...new Set(all.inventory.map(row=>row.source).filter(Boolean))],
      updatedAt:states.inventory?.last_success_at||null,completeness:inventoryQuality,definition:'Tồn kho snapshot gần nhất nhỏ hơn '+threshold+', độc lập kỳ tạo đơn.',type:inventoryAvailable?(inventoryQuality==='full'?'actual':'estimated'):'unavailable'};
    const alerts=[];
    for(const row of low){
      alerts.push({code:'low_stock',skuId:row.skuId,value:row.availableStock,threshold});
      const units=sum(all.orderItems.filter(item=>item.skuId===row.skuId&&current.orders.some(order=>order.orderId===item.orderId&&settings.statusMap?.[order.status]==='valid')),item=>item.quantity);
      const elapsed=(Date.parse(periods.current.effectiveEnd)-Date.parse(periods.current.start))/dayMs;
      if(units>0&&elapsed>0&&row.availableStock/(units/elapsed)<7)alerts.push({code:'fast_selling_low_stock',skuId:row.skuId,daysOfStock:row.availableStock/(units/elapsed),type:'estimated',definition:'Số ngày tồn dự kiến theo lượng đã giao trung bình trong kỳ quan sát, ngưỡng dưới 7 ngày.'});
    }
    for(const name of ['cancellationRate','returnRate'])if(changes[name].value>0)alerts.push({code:name+'_increased',value:changes[name].value,unit:'percent'});
    if(current.metrics.profit.missing.some(value=>value.includes('giá vốn')))alerts.push({code:'missing_cost',message:'Thiếu giá vốn theo SKU/ngày áp dụng.'});
    if(current.orders.length&&current.metrics.fees.value===null)alerts.push({code:'missing_financial_data',message:'Thiếu phí hoặc định nghĩa/trạng thái quyết toán.'});
    if(all.inventory.some(row=>!finite(row.availableStock)))alerts.push({code:'missing_inventory',message:'Có SKU chưa biết tồn kho.'});
    const staleMs=(settings.staleHours??24)*3600000;
    for(const dataset of Object.keys(all))if(!states[dataset]?.last_success_at||now-Date.parse(states[dataset].last_success_at)>staleMs)alerts.push({code:'stale_data',dataset});
    if(all.orders.some(order=>finite(order.grossAmount)&&finite(order.refundAmount)&&order.refundAmount>order.grossAmount))alerts.push({code:'refund_exceeds_gross'});
    if(settings.grossDefinition&&settings.feeDefinition&&settings.settlementDefinition&&current.metrics.adjustedRevenue.value!==null&&current.metrics.fees.value!==null&&current.metrics.adjustments.value!==null&&current.metrics.actualSettlement.value!==null&&current.metrics.expectedSettlement.value===0
      &&current.orders.every(order=>all.settlements.some(row=>row.orderId===order.orderId))){
      const difference=current.metrics.actualSettlement.value-(current.metrics.adjustedRevenue.value-current.metrics.fees.value+current.metrics.adjustments.value);
      if(Math.abs(difference)>(unit==='VND'?0:.000001))alerts.push({code:'settlement_mismatch',value:difference,unit});
    }
    return {platform:shop.platform,shopId:shop.shop_id,shopName:shop.shop_name,currency:unit,metrics:current.metrics,previous:previous.metrics,changes,alerts,assumptions:current.assumptions,issues:current.issues,
      definitions:{gross:settings.grossDefinition||null,settlement:settings.settlementDefinition||null,fees:settings.feeDefinition||null,itemAmount:settings.itemAmountDefinition||null}};
  });
  const sameDefinition=key=>results.length>0&&results.every(shop=>shop.definitions[key]&&shop.definitions[key]===results[0].definitions[key]);
  return {...periods,shops:results,crossShopComparisonAvailable:results.length>1&&results.every(shop=>shop.currency&&shop.currency===results[0].currency&&['orders','grossSales','adjustedRevenue','actualSettlement','expectedSettlement','fees'].every(name=>shop.metrics[name].type==='actual'))&&sameDefinition('gross')&&sameDefinition('settlement')&&sameDefinition('fees')};
}

export function healthRouter(store,env,fetcher=fetch){
  const router=Router();initHealth(store);
  const analysis=createHealthAi(store,env,(owner,query)=>shopHealth(store,owner,query),fetcher);
  router.use(rateLimit({windowMs:60000,limit:60,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Quá nhiều yêu cầu thống kê.'}}));
  router.get('/stats',(req,res)=>{
    const owner=ownerId(env),report=shopHealth(store,owner,req.query);
    res.json({...report,analysis:analysis.context(owner,req.query,report)});
  });
  router.get('/orders',(req,res)=>{
    const {search='',status='',page='1',pageSize='20',...filters}=req.query;
    if(typeof search!=='string'||search.length>160||typeof status!=='string'||status.length>100||typeof page!=='string'||typeof pageSize!=='string'||!/^\d+$/.test(page)||!/^\d+$/.test(pageSize)
      ||Number(page)<1||Number(page)>1000000||Number(pageSize)<1||Number(pageSize)>50)error('Bộ lọc danh sách đơn chưa hợp lệ.');
    const owner=ownerId(env),report=shopHealth(store,owner,filters);
    let rows=[];
    const states=new Set();
    for(const shop of report.shops){
      const data=loadRows(store,[owner,shop.platform,shop.shopId],'orders').filter(row=>inPeriod(row.createdAt,report.current));
      for(const row of data){
        if(row.status)states.add(row.status);
        if(search&&!row.orderId.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')))continue;
        if(status&&row.status!==status)continue;
        rows.push({platform:shop.platform,shopId:shop.shopId,shopName:shop.shopName,
          orderId:row.orderId,createdAt:row.createdAt,updatedAt:row.updatedAt,status:row.status,
          grossAmount:row.grossAmount,refundAmount:row.refundAmount,currency:row.currency,
          source:row.source,verification:row.verification,completeness:shop.metrics.orders.completeness});
      }
    }
    rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.platform.localeCompare(b.platform)||a.shopId.localeCompare(b.shopId)||a.orderId.localeCompare(b.orderId));
    const total=rows.length,offset=(Number(page)-1)*Number(pageSize);
    res.json({rows:rows.slice(offset,offset+Number(pageSize)),total,page:Number(page),pageSize:Number(pageSize),statuses:[...states].sort(),period:report.current,
      definition:'Đơn duy nhất đã lưu, lọc theo ngày tạo đơn tại Việt Nam; kết quả có thể là một phần khi nguồn chưa đủ.'});
  });
  router.post('/analysis',rateLimit({windowMs:60000,limit:4,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Vui lòng chờ trước lần phân tích tiếp theo.'}}),async(req,res)=>{
    shape(req.body,['filters','expectedVersion']);
    if(req.body.expectedVersion!==undefined&&!/^[a-f0-9]{64}$/.test(req.body.expectedVersion))error('Phiên bản dữ liệu không hợp lệ.');
    shape(req.body.filters,['platform','shopId','range','from','to','currency','topBy']);
    res.json(await analysis.analyze(ownerId(env),req.body.filters,req.body.expectedVersion));
  });
  router.use('/:platform/:shopId',(req,res,next)=>{
    if(!store.get('SELECT 1 FROM sync_shops WHERE owner_id=? AND platform=? AND shop_id=?',ownerId(env),req.params.platform,req.params.shopId))return res.status(404).json({error:'Không tìm thấy shop của tài khoản.'});
    req.healthScope=[ownerId(env),req.params.platform,req.params.shopId];next();
  });
  router.post('/:platform/:shopId/settings',(req,res)=>res.json(saveSettings(store,req.healthScope,req.body)));
  router.get('/:platform/:shopId/costs',(req,res)=>res.json(readCosts(store,req.healthScope,req.query)));
  router.post('/:platform/:shopId/sku-costs',(req,res)=>res.json(saveSkuCost(store,req.healthScope,req.body)));
  router.post('/:platform/:shopId/period-costs',(req,res)=>res.json(savePeriodCost(store,req.healthScope,req.body)));
  router.use((error,_req,res,_next)=>res.status(error.httpStatus||500).json({error:error.httpStatus?error.message:'Chưa tính được số liệu cửa hàng.'}));
  return router;
}
