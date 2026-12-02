import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openStore, id } from './store.js';
import { setupAuth } from './auth.js';
import { validateProduct, textField } from './catalog.js';
import { isOpen } from './bot.js';
import { messenger, validSignature } from './messenger.js';
import { tick } from './scheduler.js';
import { removeDemoData } from './seed.js';
import { marketResearch, researchStatus, validateBrief } from './research.js';
import { initSync, extensionSyncRouter, adminSyncRouter, ownerId } from './shop-sync.js';
import {pricingFields} from '../public/pricing.js';
import { healthRouter } from './shop-health.js';

export function createApp(store = openStore(), env = process.env, fetcher = fetch) {
  initSync(store);
  removeDemoData(store);
  const app = express(), clients = new Set();
  const notify = () => { for(const client of clients) client.write('data: refresh\n\n'); };
  const transport = messenger(store,env,fetcher,notify);
  app.use((req,res,next)=>{res.on('finish',()=>{if(!['/api/research','/api/workspace/market'].includes(req.path) && ['POST','DELETE'].includes(req.method)&&res.statusCode<400) notify();});next();});
  app.disable('x-powered-by');
  if (env.TRUST_PROXY === '1') app.set('trust proxy',1);
  app.use(helmet({ contentSecurityPolicy:{ directives:{ 'img-src':["'self'",'data:','https:'], 'upgrade-insecure-requests':env.NODE_ENV==='production'?[]:null } }, hsts:env.NODE_ENV==='production'?undefined:false }));
  app.use('/api/shop-sync/extension',extensionSyncRouter(store,env));
  app.get('/health',(_req,res)=>res.json({ok:true,app:'2121'}));
  app.get('/webhook',(req,res)=> {
    if (env.FACEBOOK_VERIFY_TOKEN && req.query['hub.mode']==='subscribe' && req.query['hub.verify_token']===env.FACEBOOK_VERIFY_TOKEN && /^\d{1,40}$/.test(req.query['hub.challenge'] || '')) {
      store.run("INSERT OR REPLACE INTO settings VALUES('webhook_verified',?)",String(Date.now()));
      return res.type('text').send(req.query['hub.challenge']);
    }
    res.sendStatus(403);
  });
  app.post('/webhook',express.raw({type:'application/json',limit:'1mb'}),(req,res)=>{
    if (!Buffer.isBuffer(req.body) || !validSignature(req.body,req.headers['x-hub-signature-256'],env.FACEBOOK_APP_SECRET)) return res.sendStatus(403);
    let body;
    try { body=JSON.parse(req.body.toString()); } catch { return res.sendStatus(400); }
    if(!body || body.object!=='page' || !Array.isArray(body.entry)) return res.sendStatus(400);
    transport.enqueue(body);
    res.sendStatus(200);
    setImmediate(()=>transport.work().then(notify).catch(()=>console.warn('[2121] WORKER_FAILED')));
  });
  app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.use('/api',express.json({limit:'6mb'}));
  app.use('/api',(req,res,next)=>{
    if (['POST','PUT','PATCH'].includes(req.method) && (!req.body || typeof req.body!=='object' || Array.isArray(req.body))) {
      return res.status(400).json({error:'Dữ liệu gửi lên phải là một biểu mẫu hợp lệ.'});
    }
    next();
  });
  app.use('/api',(req,res,next)=>{
    if (req.headers.origin && req.headers.origin !== (env.APP_URL || 'http://localhost:2121')) return res.status(403).json({error:'Nguồn truy cập chưa được cho phép. Kiểm tra APP_URL.'});
    next();
  });
  const limiter = (limit,windowMs) => rateLimit({windowMs,limit,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Bạn thao tác quá nhanh, vui lòng chờ rồi thử lại.'}});
  app.use('/api/login',limiter(8,15*60000));
  app.use('/api',limiter(240,60000));
  setupAuth(app,store,env);
  app.use('/api/shop-health',healthRouter(store,env,fetcher));
  app.use('/api/shop-sync',adminSyncRouter(store,env));
  const workspace=()=>JSON.parse(store.get('SELECT data FROM market_workspace WHERE owner_id=?',ownerId(env))?.data||'{}');
  const saveWorkspace=data=>store.run('INSERT OR REPLACE INTO market_workspace VALUES(?,?)',ownerId(env),JSON.stringify(data));
  app.get('/api/workspace/market',(_req,res)=>res.json(workspace()));
  app.post('/api/workspace/market',(req,res)=>{
    const body=req.body,plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
    const only=(value,keys)=>plain(value)&&Object.keys(value).every(key=>keys.includes(key));
    const short=value=>typeof value==='string'&&value.length<=2000;
    const fieldKeys=[...new Set(['shopee','tiktok','facebook','website'].flatMap(channel=>pricingFields(channel).map(field=>field.key)))];
    const valid=only(body,['brief','pricing','reviewed'])&&only(body.brief,['name','region','customMarket','channel','currency','url','category','subcategory','budget'])&&Object.values(body.brief).every(short)&&typeof body.reviewed==='boolean'&&Array.isArray(body.pricing)&&body.pricing.length<=100&&body.pricing.every(row=>
      Array.isArray(row)&&row.length===2&&short(row[0])&&only(row[1],['values','checked','source','referenceCategory','rates','confirmed','openGroups','productName'])&&
      only(row[1].values,fieldKeys)&&Object.values(row[1].values).every(short)&&only(row[1].checked,fieldKeys)&&Object.values(row[1].checked).every(short)&&
      ['source','referenceCategory','rates','productName'].every(key=>row[1][key]===undefined||short(row[1][key]))&&typeof row[1].confirmed==='boolean'&&Array.isArray(row[1].openGroups)&&row[1].openGroups.length<=10&&row[1].openGroups.every(short));
    if(!valid||Buffer.byteLength(JSON.stringify(body))>60000)return res.status(400).json({error:'Bản nháp chưa hợp lệ hoặc vượt giới hạn lưu 60 KB.'});
    const saved=workspace();saveWorkspace({...saved,...body});res.json({ok:true});
  });
  app.get('/api/research/status', (_req, res) => res.json(researchStatus(env)));
  let researchBusy = false;
  app.post('/api/research', limiter(6, 60000), async (req, res) => {
    const brief = validateBrief(req.body);
    if (researchBusy) return res.status(409).json({error:'Một lượt nghiên cứu đang chạy. Vui lòng chờ kết quả.'});
    researchBusy = true;
    try {const report=await marketResearch(brief, env, fetcher);if(report.status==='available')saveWorkspace({...workspace(),report,reportBrief:{...brief,channel:({'Facebook':'facebook','TikTok Shop':'tiktok','Shopee':'shopee','Website':'website'})[brief.channel]},reviewed:false});res.json(report);}
    finally { researchBusy = false; }
  });
  app.get('/api/events',(req,res)=>{
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
    res.flushHeaders();res.write('data: refresh\n\n');clients.add(res);
    const heartbeat=setInterval(()=>{
      if(req.adminSession.expires<Date.now()) return res.end();
      res.write(': ping\n\n');
    },30000);
    heartbeat.unref();req.on('close',()=>{clearInterval(heartbeat);clients.delete(res);});
  });
  app.get('/api/state',(_req,res)=>{
    const cards=store.cards();
    res.json({cards,settings:store.settings(),open:isOpen(store.settings()),products:store.products(),faqs:store.faqs(),aiConfigured:!!env.OPENAI_API_KEY,facebookConfigured:!!env.FACEBOOK_PAGE_ACCESS_TOKEN,sendEnabled:env.MESSENGER_SEND_ENABLED==='true',stats:{days:store.all("SELECT strftime('%Y-%m-%d',created/1000,'unixepoch','+7 hours') AS label,count(*) AS value FROM events WHERE kind='customer' AND test=0 GROUP BY label ORDER BY label DESC LIMIT 14"),products:store.all("SELECT e.product_id AS label,count(*) AS value FROM events e WHERE kind='product' AND test=0 GROUP BY product_id ORDER BY value DESC LIMIT 10"),hours:store.all("SELECT strftime('%H',created/1000,'unixepoch','+7 hours') AS label,count(*) AS value FROM events WHERE kind='message' AND test=0 GROUP BY label ORDER BY value DESC")}});
  });
  app.get('/api/conversations',(req,res)=>res.json(store.all(`SELECT c.id,c.name,c.channel,c.last_activity,
    (SELECT text FROM messages WHERE conversation_id=c.id ORDER BY created DESC,rowid DESC LIMIT 1) AS latest
    FROM conversations c WHERE c.channel='messenger' ORDER BY c.last_activity DESC LIMIT 100`)));
  app.get('/api/conversations/:id/open',async(req,res)=>{
    const conversation = store.get('SELECT channel,external_id,name FROM conversations WHERE id=?',req.params.id);
    if (!conversation) return res.status(404).json({error:'Cuộc trò chuyện không còn trong app.'});
    res.json(await transport.conversationLink(conversation));
  });
  app.get('/api/messages/:id',(req,res)=>res.json(store.all('SELECT role,text,created FROM messages WHERE conversation_id=? ORDER BY created DESC,rowid DESC LIMIT 100',req.params.id).reverse()));
  app.post('/api/cards/:id/:action',async(req,res)=>{
    const card=store.get('SELECT * FROM cards WHERE id=?',req.params.id);
    if(!card) return res.status(404).json({error:'Thẻ không còn tồn tại.'});
    const t=Date.now(), action=req.params.action;
    if(action==='claim' && card.status!=='closed') {
      store.run("UPDATE cards SET status='processing',claimed=COALESCE(claimed,?),updated=? WHERE id=?",t,t,card.id);
      store.run('UPDATE conversations SET version=version+1 WHERE id=?',card.conversation_id);
      notify();
      const conversation = store.get('SELECT channel,external_id,name FROM conversations WHERE id=?',card.conversation_id);
      return res.json({ok:true,...await transport.conversationLink(conversation)});
    }
    if(action==='replied' && card.status==='processing') {
      store.run('UPDATE cards SET staff_replied=1,updated=? WHERE id=?',t,card.id);
      return res.json({ok:true});
    }
    if(action==='close') {
      store.run("UPDATE cards SET status='closed',closed=?,updated=? WHERE id=?",t,t,card.id);
      store.run("UPDATE conversations SET memory='{}',staff_replied=0,version=version+1 WHERE id=?",card.conversation_id);
      return res.json({ok:true});
    }
    if(action==='delete' && card.status==='potential') {
      store.run('DELETE FROM conversations WHERE id=?',card.conversation_id);
      return res.json({ok:true});
    }
    res.status(400).json({error:'Thao tác không phù hợp với trạng thái hiện tại.'});
  });
  app.post('/api/products',(req,res)=>{
    const p=validateProduct(req.body), key=textField(req.body.id,80) || id();
    store.run('INSERT OR REPLACE INTO products VALUES(?,?,0)',key,JSON.stringify(p));
    res.json({id:key});
  });
  app.delete('/api/products/:id',(req,res)=>{store.run('DELETE FROM products WHERE id=?',req.params.id);res.json({ok:true});});
  app.post('/api/faqs',(req,res)=>{
    const question=textField(req.body.question,200), answer=textField(req.body.answer,1500);
    const keywords=Array.isArray(req.body.keywords)?req.body.keywords.map(k=>textField(k,60)).filter(Boolean).slice(0,20):[];
    if(!question || !answer || !keywords.length) return res.status(400).json({error:'Nhập câu hỏi, câu trả lời và ít nhất một từ khóa.'});
    const key=textField(req.body.id,80)||id();
    store.run('INSERT OR REPLACE INTO faqs VALUES(?,?,0)',key,JSON.stringify({question,answer,keywords}));
    res.json({id:key});
  });
  app.delete('/api/faqs/:id',(req,res)=>{store.run('DELETE FROM faqs WHERE id=?',req.params.id);res.json({ok:true});});
  app.post('/api/settings',(req,res)=>{
    const {open,close}=req.body,pattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if(typeof open!=='string' || typeof close!=='string' || !pattern.test(open) || !(pattern.test(close)||close==='24:00') || open>=close) return res.status(400).json({error:'Giờ mở/đóng chưa hợp lệ; giờ đóng phải sau giờ mở, tối đa 24:00.'});
    store.run("INSERT OR REPLACE INTO settings VALUES('shop',?)",JSON.stringify({open,close,reminderLimit:3}));
    res.json({ok:true});
  });
  app.get('/api/facebook',async(req,res)=>res.json(await transport.status(req.query.check==='1')));
  app.use('/api',(_req,res)=>res.status(404).json({error:'Không tìm thấy chức năng này.'}));
  app.use(express.static(fileURLToPath(new URL('../public/',import.meta.url)),{dotfiles:'deny',etag:true}));
  app.use((err,_req,res,_next)=>{
    const validation=err.message && !err.code && !err.status && !/SQL|sqlite|constraint|fetch/i.test(err.message);
    const status=err.type==='entity.too.large'?413:err.type==='entity.parse.failed'?400:validation?400:500;
    res.status(status).json({error:status===413?'Dữ liệu quá lớn. Ảnh tối đa 4 MB.':status===400?(validation?err.message:'Dữ liệu gửi lên chưa hợp lệ.'):'Có lỗi hệ thống. Vui lòng thử lại.'});
  });
  return {app,store,transport,notify,closeEvents:()=>{for(const client of clients) client.end();}};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  if(process.env.NODE_ENV==='production') {
    const url=process.env.APP_URL;
    let valid=false;
    try { const parsed=new URL(url); valid=parsed.protocol==='https:' && parsed.origin===url && !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname); } catch {}
    if(!valid || (process.env.ADMIN_USERNAME?.length||0)<6 || (process.env.ADMIN_PASSWORD?.length||0)<12 || (process.env.SESSION_SECRET?.length||0)<32 || !process.env.DATABASE_PATH || process.env.DATABASE_PATH===':memory:') {
      console.error('[2121] Production requires a public HTTPS APP_URL, admin credentials (password >=12), SESSION_SECRET >=32 and persistent DATABASE_PATH.');
      process.exit(1);
    }
  }
  const {app,store,transport,notify,closeEvents}=createApp();
  transport.recover();
  const port=Number(process.env.PORT)||2121;
  const server=app.listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`2121 đang chạy: http://localhost:${port} — Ctrl+C để dừng.`));
  let ticking=false;
  const timer=setInterval(async()=>{
    if(ticking) return;
    ticking=true;
    try {await transport.work();await tick(store,transport);notify();} catch {console.warn('[2121] SCHEDULER_FAILED');} finally {ticking=false;}
  },60000);
  timer.unref();
  transport.work().catch(()=>console.warn('[2121] WORKER_FAILED'));
  const stop=()=>{clearInterval(timer);closeEvents();server.close(()=>{store.db.close();process.exit(0);});setTimeout(()=>process.exit(0),2000).unref();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  server.on('error',()=>{console.error('Không mở được cổng máy chủ. Kiểm tra PORT hoặc ứng dụng đang chiếm cổng.');clearInterval(timer);store.db.close();process.exitCode=1;});
}
