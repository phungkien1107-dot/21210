import { Router, json } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash, randomBytes } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {httpStatus: status}); };
const platforms = ['shopee', 'tiktok'];
const datasets = ['orders', 'orderItems', 'inventory', 'settlements'];
const stopped = ['unsupported', 'unverified', 'session_expired', 'wrong_shop', 'permission_denied', 'captcha'];
export const ownerId = env => hash('2121-admin:' + env.ADMIN_USERNAME);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) fail('Dữ liệu sai cấu trúc hoặc chứa trường không được phép.');
}
function text(value, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) fail('Mã hoặc tên chưa hợp lệ.');
  return value.trim();
}
export function iso(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) fail('Thời gian phải theo chuẩn ISO có múi giờ.');
  const day = new Date(value.slice(0,10) + 'T00:00:00Z');
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf()) || !Number.isFinite(day.valueOf()) || day.toISOString().slice(0,10) !== value.slice(0,10)) fail('Ngày giờ không hợp lệ.');
  return date.toISOString();
}
function shopInput(value) {
  keys(value, ['platform','shopId','shopName']);
  if (!platforms.includes(value.platform)) fail('Sàn chưa hỗ trợ.');
  return {platform:value.platform, shopId:text(value.shopId,100), shopName:text(value.shopName)};
}

export function initSync(store) {
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS sync_shops (
      owner_id TEXT NOT NULL, platform TEXT NOT NULL, shop_id TEXT NOT NULL, shop_name TEXT NOT NULL,
      connection_status TEXT NOT NULL, PRIMARY KEY(owner_id,platform,shop_id));
    CREATE TABLE IF NOT EXISTS sync_pair_codes (
      code_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL, platform TEXT NOT NULL, shop_id TEXT NOT NULL,
      extension_id TEXT NOT NULL, expires INTEGER NOT NULL,
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS sync_connections (
      token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL, platform TEXT NOT NULL, shop_id TEXT NOT NULL,
      extension_id TEXT NOT NULL, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS sync_records (
      owner_id TEXT NOT NULL, platform TEXT NOT NULL, shop_id TEXT NOT NULL, dataset TEXT NOT NULL,
      record_id TEXT NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY(owner_id,platform,shop_id,dataset,record_id),
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS sync_states (
      owner_id TEXT NOT NULL, platform TEXT NOT NULL, shop_id TEXT NOT NULL, dataset TEXT NOT NULL,
      status TEXT NOT NULL, last_attempt_at TEXT, last_success_at TEXT, coverage_from TEXT, coverage_to TEXT,
      completeness TEXT NOT NULL, error_code TEXT,
      PRIMARY KEY(owner_id,platform,shop_id,dataset),
      FOREIGN KEY(owner_id,platform,shop_id) REFERENCES sync_shops ON DELETE CASCADE);
  `);
}

const fields = {
  orders: ['orderId','createdAt','updatedAt','status','grossAmount','refundAmount','currency','itemsComplete','settlementsComplete'],
  orderItems: ['orderId','lineItemId','productId','skuId','productName','quantity','amount','currency','updatedAt','returnedQuantity','restockedQuantity','consumedQuantity'],
  inventory: ['skuId','availableStock','observedAt'],
  settlements: ['settlementId','orderId','fees','adjustments','settlementAmount','settlementStatus','settledAt','updatedAt','currency']
};
const moneyFields = ['grossAmount','refundAmount','amount','fees','adjustments','settlementAmount'];
function normalize(dataset, row) {
  keys(row, fields[dataset]);
  const data = {};
  for (const key of fields[dataset]) {
    if (!Object.hasOwn(row,key)) continue;
    const value = row[key];
    if (value === null) { data[key] = null; continue; }
    if (['itemsComplete','settlementsComplete'].includes(key)) {
      if(typeof value!=='boolean')fail('Mức độ đủ dòng đơn cần là true hoặc false.');
      data[key]=value;
    } else if (key.endsWith('At')) data[key] = iso(value);
    else if (moneyFields.includes(key) || ['quantity','availableStock','returnedQuantity','restockedQuantity','consumedQuantity'].includes(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value)>Number.MAX_SAFE_INTEGER) fail('Số tiền hoặc số lượng không hợp lệ.');
      if (!['adjustments','settlementAmount','fees'].includes(key) && value<0) fail('Số tiền hoặc số lượng không được âm.');
      if (['quantity','availableStock','returnedQuantity','restockedQuantity','consumedQuantity'].includes(key) && !Number.isSafeInteger(value)) fail('Số lượng phải là số nguyên.');
      data[key]=value;
    } else data[key]=text(value,key==='productName'?200:100);
  }
  if (data.currency && !Intl.supportedValuesOf('currency').includes(data.currency)) fail('Mã tiền tệ chưa hợp lệ.');
  const identity = dataset==='orders' ? [data.orderId] : dataset==='orderItems' ? [data.orderId,data.lineItemId]
    : dataset==='inventory' ? [data.skuId] : [data.settlementId];
  if (identity.some(value=>!value)) fail('Thiếu mã bản ghi ổn định.');
  const time = data[dataset==='inventory'?'observedAt':'updatedAt'];
  if (!time) fail('Thiếu thời điểm cập nhật của bản ghi.');
  return {recordId:JSON.stringify(identity), time, data};
}

export function ingest(store, connection, input, time = Date.now()) {
  keys(input,['platform','shopId','dataset','records','source','completeness','coverageFrom','coverageTo']);
  if (input.platform!==connection.platform || input.shopId!==connection.shop_id) fail('Dữ liệu thuộc shop khác.',403);
  if (!datasets.includes(input.dataset) || !Array.isArray(input.records) || input.records.length>200 || !input.records.length) fail('Batch cần 1–200 bản ghi của một tập dữ liệu.');
  if (input.source!=='normalized-v1' || !['full','partial','unverified'].includes(input.completeness)) fail('Nguồn hoặc mức độ đầy đủ chưa hợp lệ.');
  const rows=input.records.map(row=>normalize(input.dataset,row));
  const from=input.coverageFrom==null?null:iso(input.coverageFrom), to=input.coverageTo==null?null:iso(input.coverageTo);
  if (from && to && from>to) fail('Khoảng dữ liệu không hợp lệ.');
  const at=new Date(time).toISOString(), scope=[connection.owner_id,connection.platform,connection.shop_id];
  let applied=0;
  store.db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of rows) {
      if (row.time>at) fail('Thời điểm cập nhật nằm trong tương lai.');
      const old=store.get('SELECT data,updated_at FROM sync_records WHERE owner_id=? AND platform=? AND shop_id=? AND dataset=? AND record_id=?',...scope,input.dataset,row.recordId);
      if (old && old.updated_at>=row.time) continue;
      const merged={...Object.fromEntries(fields[input.dataset].map(key=>[key,null])),...(old?JSON.parse(old.data):{}),...row.data};
      const amounts=moneyFields.filter(key=>fields[input.dataset].includes(key) && merged[key]!==null);
      if (amounts.length && !merged.currency) fail('Bản ghi có tiền cần có đơn vị tiền tệ.');
      if (merged.currency==='VND' && amounts.some(key=>!Number.isSafeInteger(merged[key]))) fail('Tiền VND phải là số nguyên.');
      // Chỉ lưu các trường nghiệp vụ được cho phép. Nguồn chuẩn hóa vẫn chưa được sàn xác minh.
      const data={...merged,source:input.source,verification:'unverified',declaredCompleteness:input.completeness};
      store.run('INSERT OR REPLACE INTO sync_records VALUES(?,?,?,?,?,?,?)',...scope,input.dataset,row.recordId,row.time,JSON.stringify(data));
      applied++;
    }
    store.run(`INSERT INTO sync_states VALUES(?,?,?,?,'unverified',?,?,?,?,'unverified',NULL)
      ON CONFLICT(owner_id,platform,shop_id,dataset) DO UPDATE SET status='unverified',last_attempt_at=excluded.last_attempt_at,
      last_success_at=excluded.last_success_at,coverage_from=excluded.coverage_from,coverage_to=excluded.coverage_to,
      completeness='unverified',error_code=NULL`,...scope,input.dataset,at,at,from,to);
    store.db.exec('COMMIT');
  } catch(error) {store.db.exec('ROLLBACK');throw error;}
  return {received:rows.length,applied,completeness:'unverified'};
}

export function syncStatus(store,c) {
  return {
    accountId:c.owner_id,
    shop:{platform:c.platform,shopId:c.shop_id,shopName:store.get('SELECT shop_name FROM sync_shops WHERE owner_id=? AND platform=? AND shop_id=?',c.owner_id,c.platform,c.shop_id)?.shop_name},
    connectionStatus:store.get('SELECT connection_status FROM sync_shops WHERE owner_id=? AND platform=? AND shop_id=?',c.owner_id,c.platform,c.shop_id)?.connection_status,
    datasets:store.all('SELECT dataset,status,last_attempt_at AS lastAttemptAt,last_success_at AS lastSuccessAt,coverage_from AS coverageFrom,coverage_to AS coverageTo,completeness,error_code AS errorCode FROM sync_states WHERE owner_id=? AND platform=? AND shop_id=?',c.owner_id,c.platform,c.shop_id)
  };
}

export function extensionSyncRouter(store,env) {
  const router=Router();
  const ids=()=>String(env.SYNC_EXTENSION_IDS||'').split(',').map(v=>v.trim()).filter(v=>/^[a-p]{32}$/.test(v));
  router.use((req,res,next)=>{
    const extensionId=req.method==='OPTIONS'
      ? /^chrome-extension:\/\/([a-p]{32})$/.exec(req.headers.origin||'')?.[1]
      : req.headers['x-2121-extension-id'];
    const origin=req.headers.origin;
    if (!ids().includes(extensionId) || origin && origin!=='chrome-extension://'+extensionId) return res.status(403).json({error:'Extension chưa được cho phép.'});
    if (env.NODE_ENV==='production' && (!req.secure || !String(env.APP_URL||'').startsWith('https://'))) return res.status(403).json({error:'Kết nối triển khai cần HTTPS.'});
    req.extensionId=extensionId;
    res.set({'Access-Control-Allow-Origin':'chrome-extension://'+extensionId,'Access-Control-Allow-Headers':'Authorization, Content-Type, X-2121-Extension-Id','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'});
    if(req.method==='OPTIONS')return res.sendStatus(204);
    next();
  });
  router.use(rateLimit({windowMs:60000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Quá nhiều yêu cầu đồng bộ.'}}));
  router.use(json({limit:'512kb',strict:true}));
  router.post('/redeem',(req,res)=>{
    keys(req.body,['code']);
    const code=text(req.body.code,64);
    const pair=store.get('SELECT * FROM sync_pair_codes WHERE code_hash=? AND expires>? AND extension_id=?',hash(code),Date.now(),req.extensionId);
    if(!pair)fail('Mã ghép nối sai, hết hạn hoặc đã dùng.',401);
    const token=randomBytes(32).toString('hex'), expires=Date.now()+30*86400000;
    store.db.exec('BEGIN IMMEDIATE');
    try {
      store.run('DELETE FROM sync_pair_codes WHERE code_hash=?',hash(code));
      store.run('UPDATE sync_connections SET revoked=1 WHERE owner_id=? AND platform=? AND shop_id=?',pair.owner_id,pair.platform,pair.shop_id);
      store.run('INSERT INTO sync_connections VALUES(?,?,?,?,?,?,0)',hash(token),pair.owner_id,pair.platform,pair.shop_id,req.extensionId,expires);
      store.run("UPDATE sync_shops SET connection_status='unverified' WHERE owner_id=? AND platform=? AND shop_id=?",pair.owner_id,pair.platform,pair.shop_id);
      store.db.exec('COMMIT');
    }catch(error){store.db.exec('ROLLBACK');throw error;}
    res.json({token,expiresAt:new Date(expires).toISOString(),...syncStatus(store,pair)});
  });
  router.use((req,res,next)=>{
    const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];
    const c=token && store.get('SELECT * FROM sync_connections WHERE token_hash=? AND extension_id=? AND revoked=0 AND expires>?',hash(token),req.extensionId,Date.now());
    if(!c)return res.status(401).json({error:'Kết nối đã hết hạn hoặc bị thu hồi.'});
    req.syncConnection=c;next();
  });
  router.get('/status',(req,res)=>res.json(syncStatus(store,req.syncConnection)));
  router.post('/batch',(req,res,next)=>{
    const c=req.syncConnection;
    try{res.json(ingest(store,c,req.body));}
    catch(error){
      if(req.body?.platform===c.platform && req.body?.shopId===c.shop_id && datasets.includes(req.body?.dataset)){
        store.run(`INSERT INTO sync_states VALUES(?,?,?,?,'error',?,NULL,NULL,NULL,'unverified','invalid_batch')
          ON CONFLICT(owner_id,platform,shop_id,dataset) DO UPDATE SET status='error',last_attempt_at=excluded.last_attempt_at,error_code='invalid_batch'`,
          c.owner_id,c.platform,c.shop_id,req.body.dataset,new Date().toISOString());
      }
      next(error);
    }
  });
  router.post('/state',(req,res)=>{
    keys(req.body,['dataset','status']);
    if(!datasets.includes(req.body.dataset) || ![...stopped,'network_error'].includes(req.body.status)) fail('Trạng thái đồng bộ không hợp lệ.');
    const c=req.syncConnection,at=new Date().toISOString();
    store.run(`INSERT INTO sync_states VALUES(?,?,?,?,?,?,NULL,NULL,NULL,'unverified',?)
      ON CONFLICT(owner_id,platform,shop_id,dataset) DO UPDATE SET status=excluded.status,last_attempt_at=excluded.last_attempt_at,error_code=excluded.error_code`,
      c.owner_id,c.platform,c.shop_id,req.body.dataset,req.body.status,at,req.body.status);
    res.json({ok:true});
  });
  router.post('/disconnect',(req,res)=>{
    const c=req.syncConnection;
    store.run('UPDATE sync_connections SET revoked=1 WHERE token_hash=?',c.token_hash);
    store.run("UPDATE sync_shops SET connection_status='disconnected' WHERE owner_id=? AND platform=? AND shop_id=?",c.owner_id,c.platform,c.shop_id);
    res.json({ok:true});
  });
  router.use((_req,res)=>res.status(404).json({error:'Không tìm thấy chức năng đồng bộ.'}));
  router.use(syncError);
  return router;
}

export function adminSyncRouter(store,env) {
  const router=Router();
  router.use((req,res,next)=>{
    if(env.NODE_ENV==='production' && (!req.secure || !String(env.APP_URL||'').startsWith('https://')))return res.status(403).json({error:'Kết nối triển khai cần HTTPS.'});
    next();
  });
  router.use(rateLimit({windowMs:60000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Quá nhiều yêu cầu kết nối.'}}));
  router.post('/pair',(req,res)=>{
    keys(req.body,['platform','shopId','shopName','extensionId']);
    const {extensionId,...input}=req.body,shop=shopInput(input);
    if(!/^[a-p]{32}$/.test(extensionId||'') || !String(env.SYNC_EXTENSION_IDS||'').split(',').map(v=>v.trim()).includes(extensionId)) fail('Thêm ID Extension này vào SYNC_EXTENSION_IDS rồi khởi động lại.');
    const owner=ownerId(env),code=randomBytes(16).toString('hex'),expires=Date.now()+300000;
    store.db.exec('BEGIN IMMEDIATE');
    try {
      store.run("INSERT INTO sync_shops VALUES(?,?,?,?,'unverified') ON CONFLICT(owner_id,platform,shop_id) DO UPDATE SET shop_name=excluded.shop_name",owner,shop.platform,shop.shopId,shop.shopName);
      store.run('DELETE FROM sync_pair_codes WHERE expires<=? OR (owner_id=? AND platform=? AND shop_id=?)',Date.now(),owner,shop.platform,shop.shopId);
      store.run('INSERT INTO sync_pair_codes VALUES(?,?,?,?,?,?)',hash(code),owner,shop.platform,shop.shopId,extensionId,expires);
      store.db.exec('COMMIT');
    }catch(error){store.db.exec('ROLLBACK');throw error;}
    res.json({code,expiresAt:new Date(expires).toISOString()});
  });
  router.get('/shops',(_req,res)=>res.json(store.all('SELECT platform,shop_id AS shopId,shop_name AS shopName,connection_status AS connectionStatus FROM sync_shops WHERE owner_id=?',ownerId(env))));
  router.get('/:platform/:shopId/status',(req,res)=>{
    const c={owner_id:ownerId(env),platform:req.params.platform,shop_id:req.params.shopId};
    if(!store.get('SELECT 1 FROM sync_shops WHERE owner_id=? AND platform=? AND shop_id=?',c.owner_id,c.platform,c.shop_id))fail('Không tìm thấy shop của tài khoản này.',404);
    res.json(syncStatus(store,c));
  });
  router.post('/:platform/:shopId/revoke',(req,res)=>{
    const scope=[ownerId(env),req.params.platform,req.params.shopId];
    store.run('UPDATE sync_connections SET revoked=1 WHERE owner_id=? AND platform=? AND shop_id=?',...scope);
    store.run('DELETE FROM sync_pair_codes WHERE owner_id=? AND platform=? AND shop_id=?',...scope);
    store.run("UPDATE sync_shops SET connection_status='disconnected' WHERE owner_id=? AND platform=? AND shop_id=?",...scope);
    res.json({ok:true});
  });
  router.delete('/:platform/:shopId',(req,res)=>{
    store.run('DELETE FROM sync_shops WHERE owner_id=? AND platform=? AND shop_id=?',ownerId(env),req.params.platform,req.params.shopId);
    res.json({ok:true});
  });
  router.post('/import',(_req,res)=>res.status(422).json({error:'Chưa xác minh định dạng báo cáo chính thức. Chưa hỗ trợ nhập tệp.'}));
  router.use(syncError);
  return router;
}
function syncError(error,_req,res,_next) {
  const status=error.httpStatus || (error.type==='entity.too.large'?413:400);
  res.status(status).json({error:error.httpStatus?error.message:status===413?'Batch vượt giới hạn 512 KB.':'Dữ liệu đồng bộ chưa hợp lệ.'});
}
