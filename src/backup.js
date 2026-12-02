import { backup } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { openStore } from './store.js';
const store = openStore();
try {
  const folder = resolve(process.env.BACKUP_DIR || './backups');
  mkdirSync(folder,{recursive:true});
  const file = resolve(folder,'2121-' + new Date().toISOString().replace(/[:.]/g,'-') + '.sqlite');
  await backup(store.db,file);
  console.log('Đã sao lưu SQLite: ' + file);
} finally { store.db.close(); }
