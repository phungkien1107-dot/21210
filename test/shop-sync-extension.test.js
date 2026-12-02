import test from 'node:test';
import assert from 'node:assert/strict';
import {shopee} from '../extension/adapters/shopee.js';

test('Service worker khóa đồng bộ, cooldown, backoff, dừng nguồn và khôi phục alarm',async t=>{
  const originalChrome=globalThis.chrome,originalFetch=globalThis.fetch;
  const originalRead=shopee.read,originalAutomatic=shopee.automatic;
  t.after(()=>{globalThis.chrome=originalChrome;globalThis.fetch=originalFetch;shopee.read=originalRead;shopee.automatic=originalAutomatic;});
  const stored={},alarms=new Map(),listeners={};
  const event=name=>({addListener:listener=>{listeners[name]=listener;}});
  let permission=true,mode='okay',gate=null,calls=0;
  const shop={platform:'shopee',shopId:'shop-a',shopName:'Shop A'},key=JSON.stringify(['http://localhost:2121','owner-a','shopee','shop-a']),name='connection:'+key;
  let accountId='owner-a';
  globalThis.chrome={
    runtime:{id:'a'.repeat(32),getURL:path=>'chrome-extension://'+'a'.repeat(32)+'/'+path,
      onMessage:event('message'),onStartup:event('startup'),onInstalled:event('installed')},
    permissions:{contains:async()=>permission,onRemoved:event('removed')},
    storage:{local:{
      get:async key=>structuredClone(key===null?stored:{[key]:stored[key]}),
      set:async data=>Object.assign(stored,structuredClone(data)),remove:async key=>{delete stored[key];},setAccessLevel:async()=>{}
    }},
    alarms:{create:async(name,options)=>alarms.set(name,options),clear:async name=>alarms.delete(name),onAlarm:event('alarm')}
  };
  globalThis.fetch=async (url,options)=>{
    calls++;
    assert.equal(options.credentials,'omit');
    assert.ok(options.signal);
    if(url.endsWith('/redeem'))return Response.json({token:'secret-2121',accountId,shop,expiresAt:'2026-12-01T00:00:00.000Z',datasets:[]});
    if(gate)await gate.promise;
    if(mode==='network')throw TypeError('Lỗi mạng mô phỏng');
    if(mode==='expired')return Response.json({error:'Hết phiên'},{status:401});
    return Response.json({accountId,shop,datasets:[]});
  };
  await import('../extension/service-worker.js');
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  await settle();
  const message=input=>new Promise(resolve=>listeners.message(input,{id:chrome.runtime.id,url:chrome.runtime.getURL('popup.html')},resolve));
  const paired=await message({action:'pair',base:'http://localhost:2121',code:'fixture'});
  assert.equal(paired.ok,true);assert.equal(stored[name].token,'secret-2121');
  accountId='owner-b';
  assert.equal((await message({action:'pair',base:'http://localhost:2121',code:'other-account'})).ok,true);
  accountId='owner-a';
  assert.equal(Object.keys(stored).filter(name=>name.startsWith('connection:')).length,2);
  assert.ok(stored[name]);
  assert.ok(!JSON.stringify(paired).includes('secret-2121'));
  assert.equal(alarms.size,0);
  let result=await message({action:'update',key});
  assert.equal(result.data.status,'unsupported');assert.equal(alarms.size,0);
  const before=calls;
  result=await message({action:'update',key});
  assert.equal(result.ok,false);assert.equal(calls,before);
  shopee.automatic=true;shopee.read=async()=>({status:'ready',message:'Dữ liệu kiểm thử',batches:[]});
  stored[name].lastAttemptAt=0;stored[name].status='ready';
  gate=Promise.withResolvers();
  const first=message({action:'update',key});await settle();
  const second=await message({action:'update',key});
  assert.equal(second.ok,false);assert.match(second.error,/đang/);
  gate.resolve();gate=null;
  assert.equal((await first).data.status,'ready');assert.equal(alarms.size,1);
  for(const [index,minutes] of [5,15,30,60,60].entries()){
    stored[name].lastAttemptAt=0;stored[name].nextAttemptAt=0;mode='network';
    const started=Date.now();result=await message({action:'update',key});
    assert.equal(result.data.failures,index+1);
    assert.ok(result.data.nextAttemptAt>=started+minutes*60000);
  }
  alarms.clear();listeners.startup();await settle();
  assert.equal(alarms.size,1);
  stored[name].lastAttemptAt=0;stored[name].nextAttemptAt=0;mode='expired';
  result=await message({action:'update',key});
  assert.equal(result.data.status,'session_expired');assert.equal(alarms.size,0);
  mode='okay';permission=false;listeners.removed();await settle();
  assert.equal(stored[name].status,'permission_denied');assert.equal(alarms.size,0);
  permission=true;mode='network';
  result=await message({action:'disconnect',key});
  assert.equal(result.ok,false);assert.equal(stored[name].status,'disconnect_pending');
  mode='okay';result=await message({action:'disconnect',key});
  assert.equal(result.ok,true);assert.equal(stored[name],undefined);
});
