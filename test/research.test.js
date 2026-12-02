import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { marketResearch, researchStatus, validateBrief } from '../src/research.js';
import { createApp } from '../src/server.js';
import { openStore } from '../src/store.js';
import { observationGroups } from '../public/market.js';

const env = {MARKET_WEB_SEARCH_ENABLED:'true', OPENAI_API_KEY:'fixture-only'};
const url = 'https://example.com/product';
const brief = validateBrief({name:'Sản phẩm mẫu kiểm thử', market:'Mỹ', channel:'tiktok', currency:'USD', url});

test('Chỉ so sánh giá cùng tiền tệ, thị trường, kỳ, phương pháp và quy cách', () => {
  const row = {kind:'price',label:'Shop A',source:{url},value:20,unit:'USD',market:'Mỹ',spec:'500 ml',period:'2026-11',method:'Giá niêm yết'};
  const pair = [row, {...row,label:'Shop B',value:0}];
  for (const change of [{unit:'VND'},{spec:'1 lít'},{period:'2026-10'},{market:'Việt Nam'},{method:'Giá sau giảm'},{value:-1},{value:null},{source:{}}]) {
    assert.deepEqual(observationGroups([...pair, {...row,label:'Shop C',...change}]),[pair]);
  }
  assert.deepEqual(observationGroups([row,{...row,label:' shop A '}]),[]);
});

test('Biểu đồ xu hướng xếp đúng ngày, nhận số âm và tách các kỳ hoặc phương pháp khác nhau', () => {
  const row = {kind:'trend',label:'Thay đổi giá',source:{url},value:-5,unit:'%',market:'Mỹ',spec:'500 ml',period:'2026-02-01',method:'So với tháng trước'};
  const later = {...row,period:'2026-04-01',value:2};
  assert.deepEqual(observationGroups([later,row,{...row,period:'2026-02-30'}]), [[row,later]]);
  for (const change of [{period:'2026-02'}, {period:row.period}, {method:'So với tuần trước'}]) {
    assert.deepEqual(observationGroups([row,{...later,...change}]),[]);
  }
});

// Chỉ mô phỏng định dạng do công cụ trả về, không truy cập OpenAI hoặc trang nguồn.
function searchResult(rows, consulted = [url]) {
  let text = '';
  const annotations = [];
  for (const [row, href] of rows) {
    text += JSON.stringify(row);
    if (href) {
      const mark = ' [Nguồn mẫu]';
      annotations.push({type:'url_citation', start_index:text.length, end_index:text.length + mark.length, title:'Nguồn mẫu', url:href});
      text += mark;
    }
    text += '\n';
  }
  return {status:'completed', output:[
    {type:'web_search_call', status:'completed', action:{type:'search', sources:consulted.map(url => ({type:'url',url}))}},
    {type:'message', role:'assistant', content:[{type:'output_text', text, annotations}]}
  ]};
}

const fakeResponse = data => async () => Response.json(data);

test('Nghiên cứu tắt hoặc thiếu key không gửi yêu cầu', async () => {
  for (const config of [{}, {OPENAI_API_KEY:'test'}, {MARKET_WEB_SEARCH_ENABLED:'true'}]) {
    let count = 0;
    const result = await marketResearch(brief,config,()=>{ count++; });
    assert.equal(count,0);
    assert.equal(researchStatus(config).enabled,false);
    assert.equal(result.status,'unavailable');
    assert.deepEqual(result.observations,[]);
    assert.match(result.referenceNotice,/Chưa kiểm tra/);
    if (config.OPENAI_API_KEY) assert.doesNotMatch(result.notice,/điền OPENAI_API_KEY/);
  }
});

test('Đầu vào nghiên cứu từ chối dữ liệu thiếu, kênh lạ và URL nội bộ', () => {
  for (const changes of [{name:''}, {market:''}, {channel:'Khác'}, {currency:'ABCD'}, {url:'https://127.0.0.1'}]) {
    assert.throws(()=>validateBrief({...brief, ...changes}));
  }
  assert.equal(brief.channel,'TikTok Shop');
});

test('Gắn nguồn đúng từng dòng và chỉ cấp số đo đủ dữ liệu cho biểu đồ', async () => {
  const price = {kind:'price', text:'Giá mẫu là 10 USD một chiếc.', label:'Người bán mẫu', value:10, unit:'USD',
    spec:'Một chiếc', period:'2025-01-03', method:'Giá niêm yết chưa gồm giao hàng', market:'Mỹ', publishedAt:'2025-01-03'};
  const result = searchResult([
    [price,url+'?utm_source=openai#details'],
    [{kind:'competitor', text:'Nhận định thiếu nguồn'}],
    [{kind:'feedback', text:'Có nguồn không do công cụ truy xuất'},'https://example.org/fake'],
    [{...price, kind:'trend', text:'Thiếu thời gian đúng định dạng', period:'2025-02-31'},url],
    [{kind:'idea',text:'Kiểm tra phí vận chuyển?'}],
    [{kind:'idea',text:'Chắc chắn bán được.'}]
  ]);
  let calls = 0;
  const report = await marketResearch(brief,env,async (target, options) => {
    calls++;
    assert.equal(target,'https://api.openai.com/v1/responses');
    const payload = JSON.parse(options.body);
    assert.equal(payload.store,false);
    assert.equal(payload.max_tool_calls,3);
    assert.equal(payload.max_output_tokens,2400);
    assert.equal(payload.tools[0].type,'web_search');
    assert.deepEqual(JSON.parse(payload.input).product,brief);
    return Response.json(result);
  });
  assert.equal(calls,1);
  assert.equal(report.status,'available');
  assert.equal(report.findings.length,2);
  assert.deepEqual(report.ideas,['Kiểm tra phí vận chuyển?']);
  assert.equal(report.observations.length,1);
  assert.equal(report.observations[0].value,10);
  assert.equal(report.observations[0].source.url,url);
  assert.equal(report.observations[0].source.publishedAt,'2025-01-03');
  assert.equal(report.findings[0].sources[0].checkedAt,report.checkedAt);
  assert.match(report.referenceNotice,/trích dẫn đúng liên kết/);
});

test('Không có nguồn hợp lệ hoặc tìm kiếm dở dang thì không kết luận', async () => {
  const data = searchResult([[{kind:'market',text:'Chỉ có liên kết viết tay https://example.com'},url],
    [{kind:'idea',text:'Kiểm tra thêm?'}]]);
  const none = await marketResearch(brief,env,fakeResponse(data));
  assert.equal(none.status,'no_evidence');
  assert.deepEqual(none.ideas,[]);
  assert.match(none.referenceNotice,/Chưa kiểm tra/);
  for (const partial of [{...data,status:'incomplete'}, {...data,output:data.output.slice(1)}]) {
    assert.equal((await marketResearch(brief,env,fakeResponse(partial))).status,'unavailable');
  }
  let calls = 0;
  const quota = await marketResearch(brief,env,async()=>{ calls++; return new Response(null,{status:429}); });
  assert.match(quota.notice,/hạn mức/);
  assert.equal(calls,1);
});

test('HTTP localhost bảo vệ API và chặn hai lượt nghiên cứu đồng thời', async t => {
  const store = openStore(':memory:');
  const credentials = {username:'user12',password:'secret12'};
  const config = {...env, ADMIN_USERNAME:credentials.username, ADMIN_PASSWORD:credentials.password, SESSION_SECRET:randomBytes(32).toString('hex')};
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const {app} = createApp(store,config,async()=>{started.resolve(); await finish.promise; return Response.json(searchResult([]));});
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{finish.resolve(); await new Promise(resolve => server.close(resolve)); store.db.close();});
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base+'/api/research/status')).status,401);
  const login = await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});
  const {csrf} = await login.json(), cookie = login.headers.get('set-cookie').split(';')[0];
  const post = (data,token) => fetch(base+'/api/research',{method:'POST',
    headers:{'Content-Type':'application/json', cookie, 'X-CSRF-Token':token}, body:JSON.stringify(data)});
  const status = await (await fetch(base+'/api/research/status',{headers:{cookie}})).json();
  assert.equal(status.enabled,true);
  assert.doesNotMatch(JSON.stringify(status),/fixture-only/);
  assert.equal((await post(brief,'wrong')).status,403);
  assert.equal((await post({},csrf)).status,400);
  const first = post(brief,csrf);
  await started.promise;
  try { assert.equal((await post(brief,csrf)).status,409); }
  finally { finish.resolve(); }
  assert.equal((await (await first).json()).status,'no_evidence');
  assert.equal(store.products().length,0);
});
