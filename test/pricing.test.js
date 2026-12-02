import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePricing, pricingFields, feeReferences } from '../public/pricing.js';
import {pricingDraftKey} from '../public/pricing-view.js';

test('Bản nháp tính giá tách sản phẩm và giữ cùng khóa khi chỉ đổi hoa/thường',()=>{
  const context={name:'Áo A',channel:'shopee',currency:'VND',market:'Việt Nam'};
  assert.notEqual(pricingDraftKey(context),pricingDraftKey({...context,name:'Áo B'}));
  assert.equal(pricingDraftKey(context),pricingDraftKey({...context,name:' áo a '}));
  assert.notEqual(pricingDraftKey(context),pricingDraftKey({...context,currency:'USD'}));
});

// Mỗi khoản không phát sinh trong các ca mẫu dưới đây đều được xác nhận bằng số 0.
function confirmed(channel, data) {
  const fields=pricingFields(channel);
  const zero=Object.fromEntries(fields.filter(f=>f.kind!=='select').map(f=>[f.key,0]));
  return {...zero,resale:'yes',targetBasis:'cost',...data};
}
function close(actual,expected) {
  assert.equal(typeof actual,'number');
  assert.ok(Math.abs(actual-expected)<1e-7*Math.max(1,Math.abs(expected)),`${actual} ≠ ${expected}`);
}
test('Giá đề xuất VND/USD làm tròn lên và đạt mục tiêu qua phép tính độc lập',()=>{
  const input=confirmed('website',{purchaseCost:51,salePrice:100,transactionRate:3,targetBasis:'revenue',targetPct:17});
  for(const [currency,scale] of [['VND',1],['USD',100]]) {
    const row=calculatePricing('website',input,currency).scenarios[0];
    const expected=Math.ceil((51/(1-.03-.17))*scale)/scale;
    close(row.suggestedPrice,expected);
    const profit=row.suggestedPrice*.97-51;
    close(row.verifiedProfit,profit);
    assert.ok(profit/row.suggestedPrice>=.17-1e-12);
  }
});
test('Đối chiếu TikTok E33:H33 và phí ngành hàng B4:C28 của file đính kèm',()=>{
  const data=confirmed('tiktok',{salePrice:99000,purchaseCost:40000,platformRate:12.5,transactionRate:6,fixedFee:3000,taxRate:1.5,programRate:5.5,
    affiliateRate:10,combinedAffiliateRate:5,adRate:10,adTaxRate:10,adOverheadRate:3,allocatedFixed:2000,packaging:700,lossRate:2,targetPct:30});
  const rows=calculatePricing('tiktok',data).scenarios;
  assert.deepEqual(rows.map(r=>Math.round(r.profit)),[26075,16175,14888,9938]);
  for(const r of rows) {
    close(r.verifiedProfit,12000);
    close(r.netRevenue-r.components.reduce((a,b)=>a+b.value,0),r.profit);
  }
  const refs=feeReferences('tiktok');
  assert.equal(refs.categories.length,25);
  assert.equal(refs.categories.find(x=>x.label==='Nhạc cụ & Phụ kiện').rate,11.78);
});
test('Đối chiếu Shopee E30:G30, kể cả nguồn đơn bị lỗ',()=>{
  const data=confirmed('shopee',{salePrice:300000,purchaseCost:200000,platformRate:8,transactionRate:4,fixedFee:3000,taxRate:1.5,programRate:5.5,
    programFixed:2700,affiliateRate:10,adRate:10,adTaxRate:8,allocatedFixed:9000,packaging:744,lossRate:2});
  assert.deepEqual(calculatePricing('shopee',data).scenarios.map(r=>Math.round(r.profit)),[21556,-8444,-10844]);
  assert.equal(feeReferences('shopee').categories.length,21);
});
test('Facebook D26:D34. CPA, mục tiêu theo giá vốn tiêu hao và đơn hòa vốn tháng cùng cơ sở',()=>{
  const data=confirmed('facebook',{salePrice:250000,purchaseCost:80000,returnRate:18,resale:'yes',outbound:16000,returnShipping:16000,
    codRate:.8,cpa:45000,packaging:2000,allocatedFixed:5000,taxRate:1.5,targetPct:20,monthlyFixed:1000000});
  const [r]=calculatePricing('facebook',data).scenarios;
  close(r.netRevenue,205000);close(r.costOfGoods,65600);close(r.profit,63805);
  close(r.breakEvenCPA,108805);close(r.targetCPA,108805-.2*65600);
  close(r.marginPct,100*63805/205000);close(r.returnOnCostPct,100*63805/65600);
  close(r.verifiedProfit,.2*65600);
  assert.equal(r.monthlyOrders,15);
  const spoiled=calculatePricing('facebook',{...data,resale:'no'}).scenarios[0];
  close(spoiled.profit,63805-(80000-65600));
  const noActualCPA=calculatePricing('facebook',{...data,cpa:''}).scenarios[0];
  assert.equal(noActualCPA.profit,null);close(noActualCPA.breakEvenCPA,108805);close(noActualCPA.targetCPA,95685);
});
test('Giải ngược sau giảm %, voucher tiền, phí và mục tiêu trên doanh thu; tính xuôi kiểm lại',()=>{
  const data=confirmed('tiktok',{salePrice:250,purchaseCost:110,inboundShipping:10,discountRate:20,voucher:15,customerShipping:5,
    platformRate:10,transactionRate:2,affiliateRate:5,combinedAffiliateRate:4,adRate:8,adTaxRate:9,adOverheadRate:5,
    fixedFee:4,outbound:8,packaging:3,allocatedFixed:2,other:1,targetPct:13,targetBasis:'revenue'});
  for(const result of calculatePricing('tiktok',data).scenarios) {
    const forward=calculatePricing('tiktok',{...data,salePrice:result.suggestedPrice}).scenarios.find(r=>r.id===result.id);
    close(forward.marginPct,13);
    close(result.verifiedProfit,forward.profit);
  }
});
test('Ô trống khác số 0 và nguồn đơn không dùng phí affiliate/ads vẫn tính được',()=>{
  const data=confirmed('tiktok',{salePrice:'100',purchaseCost:'75',adTaxRate:'',affiliateRate:null});
  const [direct,affiliate,ads]=calculatePricing('tiktok',data).scenarios;
  close(direct.profit,25);assert.equal(affiliate.profit,null);assert.equal(ads.profit,null);
  const partial=calculatePricing('tiktok',{...data,packaging:' '}).scenarios[0];
  assert.equal(partial.profit,null);close(partial.grossProfit,25);assert.ok(partial.missing.length);
});
test('Doanh thu bằng 0, hoàn toàn bộ, % phí rất cao, mục tiêu không có nghiệm',()=>{
  const zero=calculatePricing('website',confirmed('website',{salePrice:0,purchaseCost:15})).scenarios[0];
  close(zero.profit,-15);assert.equal(zero.marginPct,null);
  const full=calculatePricing('facebook',confirmed('facebook',{salePrice:100,purchaseCost:30,returnRate:100,cpa:5,returnShipping:8})).scenarios[0];
  close(full.grossProfit,0);close(full.profit,-13);assert.equal(full.suggestedPrice,null);assert.equal(full.breakEvenCPA,null);
  const high=calculatePricing('shopee',confirmed('shopee',{salePrice:100,purchaseCost:1,platformRate:70,transactionRate:40})).scenarios[0];
  assert.ok(high.profit<0);assert.equal(high.suggestedPrice,null);assert.ok(high.priceNote);
});
test('Giá âm, tỷ lệ sai, không thể bán âm sau voucher, định phí không nhất quán',()=>{
  for(const values of [{salePrice:-1},{returnRate:101},{returnRate:-1},{discountRate:120},{voucher:101},{salePrice:'Infinity'}]) {
    const r=calculatePricing('facebook',confirmed('facebook',{salePrice:100,...values}));
    assert.ok(r.errors.length);assert.equal(r.scenarios[0].profit,null);
  }
  const inconsistent=calculatePricing('facebook',confirmed('facebook',{salePrice:100,allocatedFixed:10,monthlyFixed:0})).scenarios[0];
  assert.equal(inconsistent.monthlyOrders,null);assert.match(inconsistent.monthlyNote,/định phí phân bổ/);
});
test('ROI trên vốn có thể trên 100%, sàn không có thêm loại đơn ads+affiliate ngoài TikTok',()=>{
  const data=confirmed('website',{salePrice:50,purchaseCost:10,targetPct:130});
  close(calculatePricing('website',data).scenarios[0].suggestedPrice,23);
  assert.equal(calculatePricing('shopee',{}).scenarios.some(s=>s.id==='combined'),false);
  const month=calculatePricing('website',confirmed('website',{salePrice:60,purchaseCost:50,allocatedFixed:20,monthlyFixed:100})).scenarios[0];
  close(month.profit,-10);assert.equal(month.monthlyOrders,10);
});
