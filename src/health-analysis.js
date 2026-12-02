import {createHash} from 'node:crypto';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stableId=(kind,value)=>kind+'-'+digest(value).slice(0,24);
// Ngưỡng nội bộ để sàng lọc, không phải chuẩn chung của ngành.
export const analysisThresholds=Object.freeze({
  minimumOrders:30,minimumSkuUnits:10,rateIncreasePoints:5,revenueChangePct:20,stockCoverDays:7,
  slowStockDays:60,slowStockUnits:20,costSharePct:30,maxFacts:100,maxFindings:16
});
const levels={high:0,watch:1,opportunity:2,missing:3};
const labels={
  orders:'Số đơn',adjustedRevenue:'Doanh thu sau điều chỉnh',grossSales:'Doanh số đặt hàng',
  profit:'Lợi nhuận',actualSettlement:'Quyết toán thực tế',expectedSettlement:'Quyết toán dự kiến',
  cancellationRate:'Tỷ lệ hủy',returnRate:'Tỷ lệ trả hàng',cancelledOrders:'Đơn hủy',returnedOrders:'Đơn trả hàng',
  partiallyRefundedOrders:'Đơn hoàn tiền một phần',fullyRefundedOrders:'Đơn hoàn tiền toàn bộ',
  soldQuantity:'Số lượng đã giao',netSoldQuantity:'Số lượng sau trả hàng',fees:'Phí sàn',
  costOfGoods:'Giá vốn tiêu hao',outsideCosts:'Chi phí ngoài quyết toán'
};
const within=(value,period)=>value&&value>=period.start&&value<period.effectiveEnd;
const finite=Number.isFinite;
const safeSources=metric=>(metric?.source||[]).flatMap(source=>typeof source==='string'?[source]:(source.sources||[])).map(source=>source==='normalized-v1'?source:'other');

export function buildAnalysis(store,owner,query,report){
  const facts=[],findings=[],versions=[];
  const add=(target,code,label,value,unit,metric,period=report.current)=>{
    if(metric?.type==='unavailable')value=null;
    const fact={id:stableId('fact',[target,code]),code,label,value:value??null,unit:unit||'unknown',target,
      source:[...new Set(safeSources(metric))],period,updatedAt:metric?.updatedAt||null,
      completeness:metric?.completeness||'unverified',type:value==null?'unavailable':metric?.type||'estimated',
      definition:metric?.definition||label};
    facts.push(fact);return fact;
  };
  const finding=(target,code,title,evidence,priority,section,action)=>{
    const value={id:stableId('finding',[target,code]),code,title,evidenceIds:evidence.map(fact=>fact.id),
      priority,target:{...target,section,...(target.skuId?{query:target.skuId}:{})},action};
    findings.push(value);return value;
  };
  for(const shop of report.shops){
    const target={platform:shop.platform,shopId:shop.shopId},scope=[owner,shop.platform,shop.shopId],map={};
    for(const [code,label] of Object.entries(labels))map[code]=add(target,code,label,shop.metrics[code]?.value,shop.metrics[code]?.unit,shop.metrics[code]);
    const m=shop.metrics,previous=shop.previous;
    const full=code=>m[code]?.type==='actual'&&m[code]?.completeness==='full';
    const enoughOrders=m.orders?.value>=analysisThresholds.minimumOrders&&previous.orders?.value>=analysisThresholds.minimumOrders;
    const average=full('orders')&&full('adjustedRevenue')&&m.orders.value>0?m.adjustedRevenue.value/m.orders.value:null;
    add(target,'average_order_value','Doanh thu trung bình mỗi đơn tạo trong kỳ',average,shop.currency,m.adjustedRevenue);
    for(const code of ['orders','adjustedRevenue','profit','cancellationRate','returnRate']){
      const change=code==='profit'?{...m.profit,unit:'percent',
        value:full('profit')&&previous.profit?.type==='actual'&&previous.profit?.completeness==='full'&&previous.profit.value>0?(m.profit.value-previous.profit.value)/previous.profit.value*100:null}:shop.changes[code];
      const prior=add(target,'previous_'+code,'Kỳ trước · '+(labels[code]||code),previous[code]?.value,previous[code]?.unit,previous[code],report.previous);
      const movement=add(target,'change_'+code,'Biến động · '+(labels[code]||code),change?.value,'percent',change);
      if(code==='adjustedRevenue'&&finite(change?.value)&&enoughOrders&&Math.abs(change.value)>=analysisThresholds.revenueChangePct){
        finding(target,change.value<0?'revenue_decline':'revenue_growth',change.value<0?'Doanh thu giảm cần đối chiếu':'Doanh thu có tín hiệu tăng',
          [map[code],prior,movement,map.orders],change.value<0?'watch':'opportunity','finance','Đối chiếu sản phẩm đóng góp và các đơn hoàn trong hai kỳ trước khi thay đổi kế hoạch bán.');
      }
      if(['cancellationRate','returnRate'].includes(code)&&finite(change?.value)&&enoughOrders&&full(code)&&previous[code]?.type==='actual'){
        const delta=m[code].value-previous[code].value;
        if(delta>=analysisThresholds.rateIncreasePoints){
          const points=add(target,'points_'+code,'Mức tăng tỷ lệ theo điểm phần trăm',delta,'percentage_point',m[code]);
          finding(target,code+'_increased',code==='returnRate'?'Tỷ lệ trả hàng tăng':'Tỷ lệ hủy tăng',
            [map[code],prior,points,map.orders],delta>=2*analysisThresholds.rateIncreasePoints?'high':'watch','orders','Lọc các đơn liên quan để kiểm tra lý do ghi nhận, thời gian và sản phẩm, chưa kết luận nguyên nhân.');
        }
      }
    }
    if(finite(m.profit?.value)&&m.profit.value>0&&full('profit'))finding(target,'positive_profit','Lợi nhuận đang dương',[map.profit,map.adjustedRevenue],'opportunity','finance','Đối chiếu đủ phí và giá vốn trước khi tăng ngân sách.');
    const currentProfit=m.profit,priorProfit=previous.profit,revenueChange=shop.changes.adjustedRevenue;
    if(enoughOrders&&finite(revenueChange?.value)&&currentProfit?.type==='actual'&&priorProfit?.type==='actual'&&finite(currentProfit.value)&&finite(priorProfit.value)
      &&revenueChange.value*(currentProfit.value-priorProfit.value)<0){
      finding(target,'profit_revenue_diverge','Doanh thu và lợi nhuận biến động khác chiều',
        [map.adjustedRevenue,map.profit,facts.find(f=>f.id===stableId('fact',[target,'previous_profit']))],'watch','finance','Kiểm tra giá vốn, phí và chi phí ngoài quyết toán của cùng hai kỳ.');
    }
    for(const code of ['fees','outsideCosts']){
      const value=full(code)&&full('adjustedRevenue')&&m.adjustedRevenue.value>0?m[code].value/m.adjustedRevenue.value*100:null;
      const share=add(target,code+'_share','Tỷ trọng '+labels[code],value,'percent',m[code]);
      if(value>=analysisThresholds.costSharePct)finding(target,code+'_share_high','Khoản chi cần đối chiếu',[map[code],map.adjustedRevenue,share],'watch','finance','Mở chi tiết khoản chi để kiểm tra cơ sở tính và khoản đã được khấu trừ.');
    }
    for(const code of ['profit','fees','costOfGoods'])if(map[code].value===null){
      finding(target,'missing_'+code,'Thiếu '+labels[code].toLowerCase(),[map[code]],'missing','finance',
        code==='costOfGoods'?'Bổ sung giá nhập và vận chuyển nhập theo SKU, ngày áp dụng.':'Bổ sung định nghĩa nguồn và các khoản chi phí của đúng kỳ.');
    }
    add(target,'conversion_rate','Tỷ lệ chuyển đổi',null,'percent',null);
    const records=store.all('SELECT dataset,record_id,updated_at,data FROM sync_records WHERE owner_id=? AND platform=? AND shop_id=? ORDER BY dataset,record_id',...scope);
    const rows=dataset=>records.filter(row=>row.dataset===dataset).map(row=>JSON.parse(row.data));
    const settings=JSON.parse(store.get('SELECT data FROM health_settings WHERE owner_id=? AND platform=? AND shop_id=?',...scope)?.data||'{}');
    const orders=rows('orders').filter(order=>within(order.createdAt,report.current));
    const validIds=new Set(orders.filter(order=>Object.hasOwn(settings.statusMap||{},order.status)&&settings.statusMap[order.status]==='valid').map(order=>order.orderId));
    const items=rows('orderItems').filter(item=>validIds.has(item.orderId));
    const inventory=rows('inventory');
    const sales=new Map();
    for(const item of items){
      if(!item.skuId)continue;
      const old=sales.get(item.skuId)||{quantity:0,complete:true};
      old.complete &&= finite(item.quantity);if(finite(item.quantity))old.quantity+=item.quantity;
      sales.set(item.skuId,old);
    }
    const observed=Date.parse(m.orders?.updatedAt);
    const through=Math.min(Date.parse(report.current.effectiveEnd),observed);
    const days=(through-Date.parse(report.current.start))/86400000;
    const inventoryState=store.get("SELECT * FROM sync_states WHERE owner_id=? AND platform=? AND shop_id=? AND dataset='inventory'",...scope);
    const inventoryMetric={...m.lowStock,source:m.lowStock?.source||[],updatedAt:inventoryState?.last_success_at||null};
    const knownInventory=inventory.filter(row=>finite(row.availableStock));
    const candidates=[...new Map([
      ...[...knownInventory].sort((a,b)=>a.availableStock-b.availableStock).slice(0,8),
      ...[...knownInventory].sort((a,b)=>(sales.get(b.skuId)?.quantity||0)-(sales.get(a.skuId)?.quantity||0)).slice(0,7),
      ...[...knownInventory].sort((a,b)=>b.availableStock-a.availableStock).slice(0,5)
    ].map(row=>[row.skuId,row])).values()];
    for(const row of candidates){
      const skuTarget={...target,skuId:row.skuId},sale=sales.get(row.skuId)||{quantity:0,complete:true};
      const stockMetric={...inventoryMetric,updatedAt:row.observedAt};
      const stockPeriod={asOf:row.observedAt,timeZone:'Asia/Ho_Chi_Minh'};
      const stock=add(skuTarget,'stock','Tồn kho khả dụng',row.availableStock,'item',stockMetric,stockPeriod);
      const validSpeed=full('orders')&&m.soldQuantity?.type==='actual'&&m.lowStock?.type==='actual'&&orders.every(order=>order.itemsComplete===true)
        &&sale?.complete&&days>0;
      const speed=add(skuTarget,'daily_units','Số lượng giao trung bình mỗi ngày trong phạm vi đã cập nhật',validSpeed?sale.quantity/days:null,'item/day',m.soldQuantity);
      const snapshotFits=row.observedAt>=report.current.start&&row.observedAt<=report.current.effectiveEnd;
      const cover=add(skuTarget,'stock_days','Số ngày tồn kho dự kiến',snapshotFits&&speed.value>0?row.availableStock/speed.value:null,'day',{...stockMetric,type:'estimated'},stockPeriod);
      const stale=(shop.alerts||[]).some(alert=>alert.code==='stale_data'&&['orders','orderItems','inventory'].includes(alert.dataset));
      if(row.availableStock<(settings.lowStockThreshold??5)){
        finding(skuTarget,'low_stock','SKU có tồn kho thấp',[stock,cover],
          stock.type==='actual'&&!stale&&days>=1&&sale?.quantity>=analysisThresholds.minimumSkuUnits&&cover.value!==null&&cover.value<analysisThresholds.stockCoverDays?'high':'watch','products','Kiểm tra tồn thực tế và lịch nhập hàng trước khi tiếp tục đẩy bán SKU.');
      }
      if(cover.value!==null&&cover.value<analysisThresholds.stockCoverDays)finding(skuTarget,'stock_shortfall','Tốc độ bán có thể vượt lượng tồn',[stock,speed,cover],
        stale||days<1||sale?.quantity<analysisThresholds.minimumSkuUnits?'watch':'high','products','Đối chiếu đơn giao gần nhất và lịch hàng về để điều chỉnh số lượng bán.');
      if(cover.value!==null&&cover.value>analysisThresholds.slowStockDays)finding(skuTarget,'slow_stock','Lượng tồn cao so với tốc độ bán',[stock,speed,cover],'watch','products','Kiểm tra biến thể bán chậm và lịch nhập trước khi bổ sung hàng.');
      if(speed.value===0&&days>=analysisThresholds.stockCoverDays&&row.availableStock>=analysisThresholds.slowStockUnits)finding(skuTarget,'no_sales_stock','Chưa ghi nhận giao SKU trong kỳ có tồn hàng',[stock,speed],'watch','products','Kiểm tra tình trạng hiển thị, biến thể và dữ liệu đơn của SKU trước khi nhập thêm hàng.');
    }
    for(const kind of ['quantity','revenue']){
      const lines=items.filter(item=>kind==='quantity'?finite(item.quantity):finite(item.amount)&&item.currency===shop.currency);
      const grouped=new Map();
      for(const item of lines){
        if(!item.productId)continue;
        const entity=stableId('product',[target,item.productId]);
        grouped.set(entity,(grouped.get(entity)||0)+(kind==='quantity'?item.quantity:item.amount));
      }
      add(target,'top_'+kind,'Top sản phẩm theo '+(kind==='quantity'?'số lượng':'tổng tiền dòng trước hoàn'),
        !orders.every(order=>order.itemsComplete===true)||lines.length!==items.length||lines.some(item=>!item.productId)||kind==='revenue'&&settings.itemAmountDefinition!=='line_total_before_refunds'?null:[...grouped.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([subjectId,value])=>({subjectId,value})),
        kind==='quantity'?'item':shop.currency,m.soldQuantity);
    }
    const extra=store.get('SELECT data FROM health_period_costs WHERE owner_id=? AND platform=? AND shop_id=? AND period_from=? AND period_to=? AND currency=?',...scope,report.current.from,report.current.to,shop.currency||'');
    const costs=extra?JSON.parse(extra.data):{};
    for(const kind of ['advertising','packaging','shipping','other']){
      const cost=costs[kind],fact=add(target,'cost_'+kind,'Chi phí '+({advertising:'quảng cáo',packaging:'đóng gói',shipping:'vận chuyển',other:'khác'}[kind]),
        cost?.amount,shop.currency,{...m.outsideCosts,type:cost?.estimated?'estimated':m.outsideCosts?.type,updatedAt:costs.updatedAt||null});
      fact.includedInSettlement=cost?.includedInSettlement??null;
    }
    for(const alert of shop.alerts||[]){
      if(alert.code==='settlement_mismatch')finding(target,'settlement_mismatch','Quyết toán cần đối chiếu',
        [map.adjustedRevenue,map.actualSettlement,map.fees],'watch','finance','Đối chiếu phí, điều chỉnh và danh sách giao dịch của cùng tập đơn.');
      if(alert.code==='stale_data'){
        const fact=add(target,'stale_'+alert.dataset,'Dữ liệu cần cập nhật',null,'status',null);
        finding(target,'stale_'+alert.dataset,'Dữ liệu chưa cập nhật',[fact],'missing',alert.dataset==='inventory'?'products':'finance','Cập nhật nguồn trong Extension hoặc bổ sung dữ liệu đã được xác minh.');
      }
    }
    const configRows=['health_settings','health_sku_costs','health_period_costs'].map(table=>store.all('SELECT * FROM '+table+' WHERE owner_id=? AND platform=? AND shop_id=? ORDER BY data',...scope));
    versions.push([target,records,configRows,store.all('SELECT * FROM sync_states WHERE owner_id=? AND platform=? AND shop_id=? ORDER BY dataset',...scope)]);
  }
  if(report.crossShopComparisonAvailable){
    const grouped=new Map();
    for(const shop of report.shops){
      const row=grouped.get(shop.platform)||{platform:shop.platform,revenue:0,orders:0,profit:0,cancelled:0,returned:0,profitKnown:true,ratesKnown:true};
      row.revenue+=shop.metrics.adjustedRevenue.value;row.orders+=shop.metrics.orders.value;
      row.profitKnown &&= shop.metrics.profit?.type==='actual'&&finite(shop.metrics.profit.value);
      if(row.profitKnown)row.profit+=shop.metrics.profit.value;
      row.ratesKnown &&= shop.metrics.cancelledOrders?.type==='actual'&&finite(shop.metrics.cancelledOrders.value)&&shop.metrics.returnedOrders?.type==='actual'&&finite(shop.metrics.returnedOrders.value);
      if(row.ratesKnown){row.cancelled+=shop.metrics.cancelledOrders.value;row.returned+=shop.metrics.returnedOrders.value;}
      grouped.set(shop.platform,row);
    }
    if(grouped.size>1){
      const target={platform:'combined',shopId:'all'},values=[...grouped.values()].map(row=>({
        platform:row.platform,revenue:row.revenue,orders:row.orders,profit:row.profitKnown?row.profit:null,
        cancellationRate:row.ratesKnown&&row.orders>0?row.cancelled/row.orders*100:null,
        returnRate:row.ratesKnown&&row.orders>0?row.returned/row.orders*100:null
      }));
      const metric={type:'actual',completeness:'full',source:report.shops.flatMap(shop=>shop.metrics.adjustedRevenue.source),updatedAt:report.shops.map(shop=>shop.metrics.adjustedRevenue.updatedAt).filter(Boolean).sort().at(-1)};
      const fact=add(target,'channel_comparison','So sánh kênh cùng định nghĩa và kỳ',values,report.shops[0].currency,metric);
      if(values.every(row=>row.orders>=analysisThresholds.minimumOrders))finding(target,'channel_review','Có cơ sở đối chiếu các kênh',[fact],'opportunity','finance','Đối chiếu lợi nhuận, phí và tỷ lệ hoàn trước khi phân bổ nguồn lực; doanh thu thấp hơn chưa đủ căn cứ dừng kênh.');
    }
  }
  const available=facts.some(fact=>fact.code==='orders'&&fact.value>0||fact.code==='stock'&&finite(fact.value));
  const ranked=findings.sort((a,b)=>levels[a.priority]-levels[b.priority]||a.id.localeCompare(b.id)).slice(0,analysisThresholds.maxFindings);
  const evidence=new Set(ranked.flatMap(finding=>finding.evidenceIds));
  const selected=[...facts.filter(fact=>evidence.has(fact.id)),...facts.filter(fact=>!evidence.has(fact.id))].slice(0,analysisThresholds.maxFacts);
  const ids=new Set(selected.map(fact=>fact.id));
  const finalFindings=ranked.filter(finding=>finding.evidenceIds.every(id=>ids.has(id)));
  const scopeKey=digest({shops:report.shops.map(shop=>[shop.platform,shop.shopId]).sort(),platform:query.platform||null,shopId:query.shopId||null,currency:query.currency||null,from:report.current.from,to:report.current.to});
  return {scopeKey,dataVersion:digest([versions,analysisThresholds,finalFindings.map(finding=>[finding.id,finding.priority])]),
    period:report.current,previousPeriod:report.previous,facts:selected,findings:finalFindings,eligible:available,
    thresholds:analysisThresholds,crossShopComparisonAvailable:report.crossShopComparisonAvailable};
}
