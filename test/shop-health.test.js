import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openStore} from '../src/store.js';
import {initSync,ingest,ownerId} from '../src/shop-sync.js';
import {initHealth,healthPeriods,shopHealth,saveSettings,saveSkuCost,savePeriodCost,readCosts} from '../src/shop-health.js';
import {createApp} from '../src/server.js';

const now=Date.parse('2026-11-25T05:00:00Z');
const scope=['owner','shopee','shop'];
const period={range:'custom',from:'2026-11-24',to:'2026-11-24'};
const definitions={
  statusMap:{DONE:'valid',CANCEL:'cancelled',RETURN:'returned',PARTIAL:'partial_return',WAIT:'pending'},
  grossDefinition:'before_deductions_after_discounts',settlementDefinition:'net_after_fees_refunds',
  feeDefinition:'all_platform_deductions',itemAmountDefinition:'line_total_before_refunds',
  settledStatuses:['PAID'],expectedSettlementStatuses:['PENDING'],profitBasis:'settlement'
};
function fixture(t){
  const store=openStore(':memory:');initSync(store);initHealth(store);
  store.run("INSERT INTO sync_shops VALUES('owner','shopee','shop','Shop','unverified')");
  saveSettings(store,scope,definitions);t.after(()=>store.db.close());return store;
}
function put(store,dataset,records){
  const c={owner_id:scope[0],platform:scope[1],shop_id:scope[2]};
  ingest(store,c,{platform:'shopee',shopId:'shop',source:'normalized-v1',completeness:'full',dataset,records,
    coverageFrom:'2026-10-01T17:00:00Z',coverageTo:'2026-11-26T17:00:00Z'},Date.parse('2026-11-27T00:00:00Z'));
}
const order=(id,more={})=>({orderId:id,createdAt:'2026-11-24T03:00:00Z',updatedAt:'2026-11-25T00:00:00Z',
  status:'DONE',grossAmount:200000,refundAmount:0,currency:'VND',itemsComplete:true,settlementsComplete:true,...more});
const item=(orderId,skuId,more={})=>({orderId,lineItemId:skuId,productId:skuId,skuId,productName:skuId,quantity:2,amount:200000,currency:'VND',updatedAt:'2026-11-25T00:00:00Z',...more});
const settlement=(id,orderId,more={})=>({settlementId:id,orderId,fees:20000,adjustments:0,settlementAmount:180000,
  settlementStatus:'PAID',settledAt:'2026-11-25T00:00:00Z',updatedAt:'2026-11-25T00:00:00Z',currency:'VND',...more});
function costs(store){
  saveSkuCost(store,scope,{skuId:'sku',effectiveFrom:'2026-01-01T00:00:00Z',currency:'VND',purchaseCost:40000,inboundShipping:10000,estimated:false});
  savePeriodCost(store,scope,{from:period.from,to:period.to,currency:'VND',asOf:'2026-11-25T00:00:00Z',
    packaging:{amount:10000,includedInSettlement:false,estimated:false},
    advertising:{amount:10000,includedInSettlement:true,estimated:false},
    shipping:{amount:0,includedInSettlement:true,estimated:false},
    other:{amount:0,includedInSettlement:false,estimated:false}});
}
const result=store=>shopHealth(store,'owner',period,now).shops[0];

test('Kỳ đang chạy tính đến mốc chi phí và từ chối ghép bản ghi cập nhật sau mốc',t=>{
  const s=fixture(t),asOf='2026-11-25T04:59:59.000Z';
  put(s,'orders',[order('a',{createdAt:'2026-11-25T03:00:00Z',updatedAt:'2026-11-25T04:00:00Z'})]);
  put(s,'orderItems',[item('a','sku',{updatedAt:'2026-11-25T04:00:00Z'})]);
  put(s,'settlements',[settlement('pay','a',{updatedAt:'2026-11-25T04:00:00Z',settledAt:'2026-11-25T04:00:00Z'})]);costs(s);
  savePeriodCost(s,scope,{from:'2026-11-25',to:'2026-11-25',currency:'VND',asOf,
    packaging:{amount:10000,includedInSettlement:false,estimated:false},advertising:{amount:10000,includedInSettlement:true,estimated:false},shipping:{amount:0,includedInSettlement:true,estimated:false},other:{amount:0,includedInSettlement:false,estimated:false}});
  const r=shopHealth(s,'owner',{range:'today'},now).shops[0];
  assert.equal(r.metrics.profit.value,70000);assert.equal(r.metrics.profit.period.asOf,asOf);assert.equal(r.metrics.profit.type,'estimated');
  put(s,'orders',[order('a',{createdAt:'2026-11-25T03:00:00Z',updatedAt:'2026-11-25T05:00:00Z'})]);
  assert.equal(shopHealth(s,'owner',{range:'today'},now).shops[0].metrics.profit.value,null);
});

test('Đọc chi phí đúng shop, kỳ, tiền tệ và giữ giá trị thiếu là null',t=>{
  const s=fixture(t);costs(s);
  const query={from:period.from,to:period.to,currency:'VND'},saved=readCosts(s,scope,query);
  assert.equal(saved.skuCosts[0].purchaseCost,40000);assert.equal(saved.periodCosts.packaging.amount,10000);
  assert.equal(saved.periodCosts.advertising.includedInSettlement,true);
  const other=readCosts(s,['other','shopee','shop'],query);assert.deepEqual(other.skuCosts,[]);assert.equal(other.periodCosts,null);
  assert.equal(readCosts(s,scope,{...query,currency:'USD'}).periodCosts,null);
  assert.throws(()=>readCosts(s,scope,{...query,from:'2026-02-30'}));
});
test('Ngày lịch Việt Nam, 7/30 ngày gồm hôm nay và kỳ trước cùng thời lượng đã trôi qua',()=>{
  const today=healthPeriods({range:'today'},now);
  assert.equal(today.current.start,'2026-11-24T17:00:00.000Z');
  assert.equal(today.current.to,'2026-11-25');
  assert.equal(today.previous.effectiveEnd,'2026-11-24T05:00:00.000Z');
  for(const n of [7,30]){
    const p=healthPeriods({range:n+'d'},now);
    assert.equal(Date.parse(p.current.endExclusive)-Date.parse(p.current.start),n*86400000);
    assert.equal(Date.parse(p.current.effectiveEnd)-Date.parse(p.current.start),Date.parse(p.previous.effectiveEnd)-Date.parse(p.previous.start));
  }
  assert.throws(()=>healthPeriods({range:'custom',from:'2026-02-30',to:'2026-03-01'},now));
  assert.throws(()=>healthPeriods({range:'custom',from:'2026-12-01',to:'2026-12-02'},now));
});
test('Chống trùng đơn nhiều SKU, phân biệt hủy, hoàn hàng và hoàn tiền một phần',t=>{
  const s=fixture(t);
  const rows=[order('a'),order('b',{status:'CANCEL'}),order('c',{status:'RETURN',refundAmount:200000}),order('d',{status:'PARTIAL',refundAmount:50000})];
  put(s,'orders',rows);put(s,'orders',rows);
  put(s,'orderItems',[item('a','sku'),item('a','sku2',{quantity:1,amount:50000}),item('c','sku'),item('d','sku')]);
  const r=result(s),m=r.metrics;
  assert.equal(m.orders.value,4);assert.equal(m.cancelledOrders.value,1);assert.equal(m.validOrders.value,3);
  assert.equal(m.returnedOrders.value,2);assert.equal(m.partialReturnedOrders.value,1);assert.equal(m.fullReturnedOrders.value,1);
  assert.equal(m.partiallyRefundedOrders.value,1);assert.equal(m.fullyRefundedOrders.value,1);
  assert.equal(m.grossSales.value,800000);assert.equal(m.adjustedRevenue.value,550000);
  assert.equal(m.soldQuantity.value,7);assert.equal(m.cancellationRate.value,25);
  assert.equal(m.topProducts.value[0].quantity,6);
  for(const metric of Object.values(m))for(const key of ['value','unit','period','source','updatedAt','completeness','definition','type'])assert.ok(Object.hasOwn(metric,key));
  assert.equal(m.orders.type,'estimated');assert.equal(r.changes.orders.value,null);
});
test('Quyết toán đúng tập đơn, không trừ phí/chi phí đã khấu trừ lần hai',t=>{
  const s=fixture(t);put(s,'orders',[order('a')]);put(s,'orderItems',[item('a','sku')]);
  put(s,'settlements',[settlement('pay','a'),settlement('outside','outside',{settlementAmount:999999})]);costs(s);
  const r=result(s);
  assert.equal(r.metrics.actualSettlement.value,180000);
  assert.equal(r.metrics.expectedSettlement.value,0);
  assert.equal(r.metrics.profit.value,70000); // 180000 - 2*(40000+10000) - 10000.
  saveSettings(s,scope,{profitBasis:'revenue'});
  assert.equal(result(s).metrics.profit.value,70000); // 200000 - 20000 - 100000 - 10000.
  assert.equal(result(s).metrics.fees.value,20000);
  assert.equal(result(s).alerts.some(a=>a.code==='settlement_mismatch'),false);
});
test('Hoàn một phần phản ánh hoàn kho, hàng tổn thất vẫn tiêu hao giá vốn',t=>{
  const s=fixture(t);put(s,'orders',[order('a',{status:'PARTIAL',refundAmount:100000})]);
  put(s,'orderItems',[item('a','sku',{returnedQuantity:1,restockedQuantity:1})]);
  put(s,'settlements',[settlement('pay','a',{settlementAmount:80000})]);costs(s);
  assert.equal(result(s).metrics.profit.value,20000);
  assert.equal(result(s).metrics.netSoldQuantity.value,1);
  put(s,'orderItems',[item('a','sku',{returnedQuantity:1,restockedQuantity:0,updatedAt:'2026-11-26T00:00:00Z'})]);
  assert.equal(result(s).metrics.profit.value,-30000);
});
test('Thiếu phí, giá vốn hoặc tình trạng hoàn kho thì lợi nhuận null',t=>{
  const s=fixture(t);put(s,'orders',[order('a',{status:'PARTIAL',refundAmount:50000})]);put(s,'orderItems',[item('a','sku')]);
  put(s,'settlements',[settlement('pay','a',{fees:null})]);
  let r=result(s);assert.equal(r.metrics.profit.value,null);assert.match(r.metrics.profit.message,/Chưa đủ dữ liệu/);
  costs(s);assert.equal(result(s).metrics.profit.value,null);
  saveSettings(s,scope,{profitBasis:'revenue'});
  assert.equal(result(s).metrics.profit.value,null);
  assert.equal(result(s).metrics.fees.value,null);
});
test('Quyết toán dự kiến tách riêng, thiếu giao dịch không mặc định 0, ngày trống giữ null',t=>{
  const s=fixture(t);put(s,'orders',[order('a')]);put(s,'orderItems',[item('a','sku')]);costs(s);
  assert.equal(result(s).metrics.actualSettlement.value,null);
  assert.equal(result(s).metrics.expectedSettlement.value,null);
  put(s,'settlements',[settlement('pending','a',{settlementStatus:'PENDING'})]);
  assert.equal(result(s).metrics.actualSettlement.value,0);assert.equal(result(s).metrics.expectedSettlement.value,180000);
  assert.equal(result(s).metrics.profit.value,null);
  const other=shopHealth(s,'owner',{range:'custom',from:'2026-11-23',to:'2026-11-23'},now).shops[0];
  assert.equal(other.metrics.orders.value,null);assert.equal(other.metrics.grossSales.value,null);
  assert.equal(other.metrics.dailySeries.value[0].orders.value,null);
  assert.equal(other.metrics.partiallyRefundedOrders.value,null);
});
test('Chỉ so sánh khi đủ bao phủ và xác minh, kỳ trước bằng 0 không chia',t=>{
  const s=fixture(t);put(s,'orders',[order('a'),order('b',{createdAt:'2026-11-23T03:00:00Z'})]);
  assert.equal(result(s).changes.orders.value,null);
  // Chỉ fixture riêng mô phỏng nguồn đã được xác minh.
  s.run("UPDATE sync_records SET data=json_set(data,'$.verification','verified')");
  s.run("UPDATE sync_states SET completeness='full',status='ready',error_code=NULL");
  assert.equal(result(s).changes.orders.value,0);
  const emptyPrevious=shopHealth(s,'owner',{range:'custom',from:'2026-11-23',to:'2026-11-23'},now).shops[0];
  assert.equal(emptyPrevious.previous.orders.value,0);assert.equal(emptyPrevious.changes.orders.value,null);
  s.run("UPDATE sync_states SET coverage_from='2026-11-24T00:00:00.000Z'");
  assert.equal(result(s).changes.orders.value,null);
});
test('Giá vốn có ngày áp dụng, chi phí đúng kỳ, định nghĩa thiếu và nhiều tiền tệ',t=>{
  const s=fixture(t);put(s,'orders',[order('a')]);put(s,'orderItems',[item('a','sku')]);
  put(s,'settlements',[settlement('pay','a')]);costs(s);
  saveSkuCost(s,scope,{skuId:'sku',effectiveFrom:'2026-11-25T00:00:00Z',currency:'VND',purchaseCost:90000,inboundShipping:0,estimated:false});
  assert.equal(result(s).metrics.profit.value,70000);
  const top=shopHealth(s,'owner',{...period,topBy:'revenue'},now).shops[0].metrics.topProducts;
  assert.equal(top.value[0].revenue,200000);
  put(s,'orders',[order('usd',{currency:'USD',grossAmount:10,refundAmount:0})]);
  assert.equal(result(s).metrics.grossSales.value,null);
  assert.equal(result(s).metrics.profit.value,null);
  s.run('DELETE FROM health_settings');
  const r=result(s);
  assert.equal(r.metrics.cancelledOrders.value,null);
  assert.equal(r.metrics.adjustedRevenue.value,null);
  assert.equal(r.metrics.profit.value,null);
});
test('Thiếu ngày tạo đơn và thiếu tồn kho không trở thành 0 hoặc lợi nhuận đủ dữ liệu',t=>{
  const s=fixture(t);put(s,'orders',[order('a'),order('unknown',{createdAt:null})]);put(s,'orderItems',[item('a','sku')]);
  put(s,'settlements',[settlement('pay','a')]);costs(s);
  put(s,'inventory',[{skuId:'sku',observedAt:'2026-11-24T00:00:00Z'}]);
  const r=result(s);
  assert.equal(r.metrics.lowStock.value,null);assert.equal(r.metrics.profit.value,null);
  assert.ok(r.issues.some(value=>value.includes('thời gian tạo')));
  assert.ok(r.alerts.some(value=>value.code==='missing_inventory'));
});
test('Tồn thấp, bán nhanh, chênh lệch quyết toán và dữ liệu cũ',t=>{
  const s=fixture(t);put(s,'orders',[order('a')]);put(s,'orderItems',[item('a','sku',{quantity:10})]);
  put(s,'inventory',[{skuId:'sku',availableStock:2,observedAt:'2026-11-24T04:00:00Z'}]);
  put(s,'settlements',[settlement('pay','a',{settlementAmount:170000})]);
  s.run("UPDATE sync_states SET last_success_at='2026-11-20T00:00:00.000Z'");
  const alerts=result(s).alerts;
  for(const code of ['low_stock','fast_selling_low_stock','missing_cost','stale_data','settlement_mismatch'])assert.ok(alerts.some(a=>a.code===code),code);
  saveSettings(s,scope,{lowStockThreshold:2});
  assert.equal(result(s).metrics.lowStock.value.length,0);
});
test('API thống kê và lưu giá vốn dùng đăng nhập/CSRF, cô lập tài khoản',async t=>{
  const s=openStore(':memory:');
  const env={ADMIN_USERNAME:'admin-test',ADMIN_PASSWORD:'password-test',SESSION_SECRET:randomBytes(32).toString('hex')};
  const {app,closeEvents}=createApp(s,env),server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{closeEvents();await new Promise(r=>server.close(r));s.db.close();});
  s.run("INSERT INTO sync_shops VALUES(?, 'shopee','shop','Shop','unverified')",ownerId(env));
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/shop-health/stats')).status,401);
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:env.ADMIN_USERNAME,password:env.ADMIN_PASSWORD})});
  const {csrf}=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  const post=(path,body,token=csrf)=>fetch(base+'/api/shop-health/'+path,{method:'POST',headers:{cookie,'Content-Type':'application/json','X-CSRF-Token':token},body:JSON.stringify(body)});
  assert.equal((await post('shopee/shop/settings',definitions,'wrong')).status,403);
  assert.equal((await post('shopee/other/settings',definitions)).status,404);
  assert.equal((await post('shopee/shop/settings',definitions)).status,200);
  const cost={skuId:'s',effectiveFrom:'2026-01-01T00:00:00Z',currency:'VND',purchaseCost:10000,inboundShipping:0,estimated:false};
  assert.equal((await post('shopee/shop/sku-costs',cost)).status,200);
  const savedCosts=await fetch(base+'/api/shop-health/shopee/shop/costs?from=2026-11-24&to=2026-11-24&currency=VND',{headers:{cookie}});
  assert.equal(savedCosts.status,200);assert.equal((await savedCosts.json()).skuCosts[0].purchaseCost,10000);
  assert.equal((await fetch(base+'/api/shop-health/shopee/other/costs?from=2026-11-24&to=2026-11-24&currency=VND',{headers:{cookie}})).status,404);
  assert.equal((await post('shopee/shop/sku-costs',{...cost,purchaseCost:-1})).status,400);
  assert.equal((await post('shopee/shop/sku-costs',{...cost,purchaseCost:.1})).status,400);
  const response=await fetch(base+'/api/shop-health/stats?platform=shopee&shopId=shop',{headers:{cookie}});
  assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.shops[0].metrics.orders.value,null);
  assert.deepEqual(shopHealth(s,'other',{},now).shops,[]);
  const records=[order('first'),order('second',{status:'CANCEL'}),order('old',{createdAt:'2026-11-23T01:00:00Z'})];
  const input={platform:'shopee',shopId:'shop',dataset:'orders',source:'normalized-v1',completeness:'partial',records};
  const connection={owner_id:ownerId(env),platform:'shopee',shop_id:'shop'};
  ingest(s,connection,input);ingest(s,connection,input);
  const endpoint='/api/shop-health/orders?platform=shopee&shopId=shop&range=custom&from=2026-11-24&to=2026-11-24';
  const getOrders=extra=>fetch(base+endpoint+(extra||''),{headers:{cookie}});
  assert.equal((await fetch(base+endpoint)).status,401);
  let list=await(await getOrders('&pageSize=1')).json();
  assert.equal(list.total,2);assert.equal(list.rows.length,1);assert.equal(list.rows[0].completeness,'unverified');
  const secondPage=await(await getOrders('&pageSize=1&page=2')).json();
  assert.notEqual(list.rows[0].orderId,secondPage.rows[0].orderId);
  list=await(await getOrders('&search=second&status=CANCEL')).json();
  assert.equal(list.total,1);assert.equal(list.rows[0].orderId,'second');
  assert.equal((await getOrders('&page=1&page=2')).status,400);
  assert.equal((await fetch(base+'/api/shop-health/orders?platform=shopee&shopId=other',{headers:{cookie}})).status,404);
});
