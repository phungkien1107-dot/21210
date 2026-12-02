// Chỉ xóa dữ liệu có cờ mẫu/kiểm thử; giữ nguyên dữ liệu thật.
export function removeDemoData(store) {
  store.db.exec('BEGIN IMMEDIATE');
  try {
    store.run('DELETE FROM products WHERE sample=1');
    store.run('DELETE FROM faqs WHERE sample=1');
    store.run("DELETE FROM conversations WHERE channel='test'");
    store.run('DELETE FROM events WHERE test=1');
    store.db.exec('COMMIT');
  } catch(error) {store.db.exec('ROLLBACK');throw error;}
}
