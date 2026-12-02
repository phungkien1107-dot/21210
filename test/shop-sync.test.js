import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,existsSync,mkdtempSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {openStore} from '../src/store.js';
import {createApp} from '../src/server.js';
import {initSync,ingest,iso} from '../src/shop-sync.js';
import {backendUrl,nextDelay,terminal} from '../extension/sync-policy.js';
import {shopee} from '../extension/adapters/shopee.js';
import {tiktok} from '../extension/adapters/tiktok.js';

const date='2026-01-01T00:00:00.000Z',later='2026-01-02T00:00:00.000Z';
const scope={owner_id:'owner-a',platform:'shopee',shop_id:'shop-a'};
const batch=(records,dataset='orders')=>({platform:'shopee',shopId:'shop-a',dataset,records,source:'normalized-v1',completeness:'partial'});
function fixture(t){
  const s=openStore(':memory:');initSync(s);
  s.run("INSERT INTO sync_shops VALUES('owner-a','shopee','shop-a','Shop A','unverified')");
  t.after(()=>s.db.close());return s;
}
const getRows=(s,dataset)=>s.all('SELECT data FROM sync_records WHERE dataset=?',dataset).map(row=>JSON.parse(row.data));
test('Dữ liệu đồng bộ vẫn còn khi mở lại SQLite',()=>{
  const file=resolve(mkdtempSync(resolve(tmpdir(),'2121-sync-')),'sync.sqlite');
  const first=openStore(file);initSync(first);
  first.run("INSERT INTO sync_shops VALUES('owner-a','shopee','shop-a','Shop A','unverified')");
  ingest(first,scope,batch([{orderId:'persisted',updatedAt:date}]));
  first.db.close();
  const second=openStore(file);
  try{initSync(second);assert.equal(getRows(second,'orders')[0].orderId,'persisted');}
  finally{second.db.close();}
});
test('Upsert theo chủ shop, chống trùng và giữ dữ liệu mới khi nhận bản cũ',t=>{
  const s=fixture(t),row={orderId:'order-1',createdAt:date,updatedAt:date,status:'UNPAID',grossAmount:100000,currency:'VND'};
  assert.equal(ingest(s,scope,batch([row])).applied,1);
  assert.equal(ingest(s,scope,batch([row])).applied,0);
  ingest(s,scope,batch([{orderId:'order-1',updatedAt:later,status:'CANCELLED'}]));
  ingest(s,scope,batch([row]));
  const data=getRows(s,'orders')[0];
  assert.equal(data.status,'CANCELLED');assert.equal(data.grossAmount,100000);
  assert.equal(data.refundAmount,null);assert.equal(data.verification,'unverified');
  assert.equal(getRows(s,'orders').length,1);
  assert.throws(()=>ingest(s,{...scope,shop_id:'other'},batch([row])),/shop khác/);
  s.run("INSERT INTO sync_shops VALUES('owner-b','shopee','shop-a','Shop B','unverified')");
  ingest(s,{...scope,owner_id:'owner-b'},batch([row]));
  assert.equal(getRows(s,'orders').length,2);
});
test('Dòng hàng có khóa ổn định, dữ liệu thiếu giữ null và batch thiếu không xóa dòng',t=>{
  const s=fixture(t);
  const row={orderId:'o1',lineItemId:'l1',skuId:'s1',quantity:2,updatedAt:date};
  ingest(s,scope,batch([row,{...row,lineItemId:'l2'}],'orderItems'));
  ingest(s,scope,batch([{...row,quantity:3,updatedAt:later}],'orderItems'));
  assert.equal(getRows(s,'orderItems').length,2);
  assert.equal(getRows(s,'orderItems').find(r=>r.lineItemId==='l1').quantity,3);
  ingest(s,scope,batch([{skuId:'s1',observedAt:date}],'inventory'));
  assert.equal(getRows(s,'inventory')[0].availableStock,null);
  ingest(s,scope,batch([{settlementId:'p1',updatedAt:date,settlementAmount:0,currency:'VND'}],'settlements'));
  assert.equal(getRows(s,'settlements')[0].settlementAmount,0);
  assert.equal(getRows(s,'settlements')[0].fees,null);
});
test('Giao dịch nguyên vẹn, từ chối PII, sai tiền VND, ngày lỗi và batch quá lớn',t=>{
  const s=fixture(t),valid={orderId:'o',updatedAt:date,grossAmount:100,currency:'VND'};
  for(const invalid of [{...valid,grossAmount:.5},{...valid,customerPhone:'123'},{...valid,updatedAt:'2026-02-30T00:00:00Z'},{...valid,currency:null}]){
    assert.throws(()=>ingest(s,scope,batch([valid,{...invalid,orderId:'bad'}])));
    assert.equal(getRows(s,'orders').length,0);
  }
  assert.throws(()=>ingest(s,scope,batch(Array(201).fill(valid))));
  assert.throws(()=>ingest(s,scope,batch([])));
  assert.equal(iso('2026-01-01T07:00:00+07:00'),date);
});
test('Manifest, adapter chưa hỗ trợ, backoff và địa chỉ backend',async()=>{
  const manifest=JSON.parse(readFileSync('extension/manifest.json','utf8'));
  assert.equal(manifest.manifest_version,3);
  assert.equal(manifest.background.type,'module');
  assert.ok(existsSync(resolve('extension',manifest.background.service_worker)));
  assert.ok(existsSync(resolve('extension',manifest.action.default_popup)));
  assert.deepEqual(manifest.permissions,['alarms','storage']);
  assert.ok(!JSON.stringify(manifest).includes('<all_urls>'));
  for(const adapter of [shopee,tiktok]){
    assert.equal(adapter.automatic,false);assert.equal((await adapter.read()).status,'unsupported');
    assert.deepEqual(adapter.reportFormats,[]);
  }
  assert.deepEqual([1,2,3,4,5].map(n=>nextDelay(n)),[5,15,30,60,60]);
  assert.equal(nextDelay(1,10),10);assert.ok(terminal.includes('captcha'));
  assert.equal(backendUrl('http://localhost:2121'),'http://localhost:2121');
  assert.throws(()=>backendUrl('http://example.com'));assert.throws(()=>backendUrl('https://user:pass@example.com'));
  const page=readFileSync('extension/popup.html','utf8');
  assert.ok(page.includes('popup.js'));
  for(const file of ['extension/service-worker.js','extension/popup.js']){
    const source=readFileSync(file,'utf8');
    for(const match of source.matchAll(/from ['"](\.[^'"]+)['"]/g))assert.ok(existsSync(resolve(dirname(file),match[1])));
  }
});
test('HTTP cục bộ ghép nối, xác thực, giới hạn quyền, trạng thái, thu hồi và xóa shop',async t=>{
  const s=openStore(':memory:'),extensionId='a'.repeat(32),origin='chrome-extension://'+extensionId;
  const env={ADMIN_USERNAME:'admin-test',ADMIN_PASSWORD:'password-test',SESSION_SECRET:randomBytes(32).toString('hex'),SYNC_EXTENSION_IDS:extensionId};
  const service=createApp(s,env),server=service.app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{service.closeEvents();await new Promise(r=>server.close(r));s.db.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:env.ADMIN_USERNAME,password:env.ADMIN_PASSWORD})});
  const {csrf}=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  const admin=(path,method='GET',body,token=csrf)=>fetch(base+'/api/shop-sync'+path,{method,headers:{cookie,'Content-Type':'application/json','X-CSRF-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const extension=(path,body,token,extra={})=>fetch(base+'/api/shop-sync/extension'+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'X-2121-Extension-Id':extensionId,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.equal((await admin('/pair','POST',{},'wrong')).status,403);
  assert.equal((await fetch(base+'/api/shop-sync/shops')).status,401);
  const preflight=await fetch(base+'/api/shop-sync/extension/status',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Headers':'authorization,x-2121-extension-id'}});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.equal((await extension('/status',undefined,null)).status,401);
  const pair=async()=>await(await admin('/pair','POST',{platform:'shopee',shopId:'shop-a',shopName:'Shop A',extensionId})).json();
  const old=await pair();s.run('UPDATE sync_pair_codes SET expires=0');
  assert.equal((await extension('/redeem',{code:old.code})).status,401);
  const p=await pair();
  assert.equal((await extension('/redeem',{code:p.code},null,{Origin:'https://evil.example'})).status,403);
  const redeemed=await extension('/redeem',{code:p.code});assert.equal(redeemed.status,200);
  const {token}=await redeemed.json();assert.ok(token);
  assert.equal((await extension('/redeem',{code:p.code})).status,401);
  const valid=batch([{orderId:'o1',updatedAt:date,grossAmount:10000,currency:'VND'}]);
  assert.equal((await extension('/batch',{...valid,shopId:'wrong'},token)).status,403);
  const sent=await extension('/batch',valid,token);assert.equal(sent.status,200);assert.equal((await sent.json()).applied,1);
  assert.equal((await(await extension('/batch',valid,token)).json()).applied,0);
  let state=await(await extension('/status',undefined,token)).json();
  const success=state.datasets[0].lastSuccessAt;assert.ok(success);
  assert.equal(state.datasets[0].completeness,'unverified');
  assert.equal((await extension('/batch',{...valid,records:[{orderId:'bad',updatedAt:date,customerEmail:'secret'}]},token)).status,400);
  state=await(await extension('/status',undefined,token)).json();
  assert.equal(state.datasets[0].status,'error');assert.equal(state.datasets[0].lastSuccessAt,success);
  assert.equal((await extension('/state',{dataset:'inventory',status:'captcha'},token)).status,200);
  state=await(await extension('/status',undefined,token)).json();
  assert.equal(state.datasets.find(d=>d.dataset==='inventory').lastSuccessAt,null);
  assert.equal((await extension('/batch',{...valid,records:[{orderId:'huge',updatedAt:date,productName:'x'.repeat(530000)}]},token)).status,413);
  assert.equal((await admin('/import','POST',{})).status,422);
  assert.equal((await extension('/pair',{},token)).status,404);
  assert.equal((await extension('/disconnect',{},token)).status,200);
  assert.equal((await extension('/status',undefined,token)).status,401);
  const newer=await pair();const newToken=(await(await extension('/redeem',{code:newer.code})).json()).token;
  assert.equal((await admin('/shopee/shop-a/revoke','POST',{})).status,200);
  assert.equal((await extension('/status',undefined,newToken)).status,401);
  assert.equal((await admin('/shopee/shop-a','DELETE',{})).status,200);
  assert.equal(s.get('SELECT count(*) AS n FROM sync_records').n,0);
  assert.equal(s.get('SELECT count(*) AS n FROM sync_connections').n,0);
  env.NODE_ENV='production';
  assert.equal((await extension('/status',undefined,newToken)).status,403);
  assert.equal((await admin('/shops')).status,403);
  env.NODE_ENV='development';
  let limited=false;
  for(let attempt=0;attempt<35;attempt++){
    if((await extension('/status')).status===429){limited=true;break;}
  }
  assert.equal(limited,true);
});
