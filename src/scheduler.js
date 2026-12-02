import { isOpen } from './bot.js';
export async function tick(store, transport, time = Date.now(), includeTest = false) {
  const settings = store.settings();
  for (const card of store.cards()) {
    if (card.channel === 'test' && !includeTest) continue;
    if (card.status === 'closed' && time - card.closed > 3*86400000) {
      store.run('DELETE FROM cards WHERE id=?',card.id);
      store.run('DELETE FROM messages WHERE conversation_id=? AND created<=?',card.conversation_id,card.closed);
      store.run('DELETE FROM outbox WHERE conversation_id=?',card.conversation_id);
      store.run("UPDATE conversations SET memory='{}',name='Khách Messenger' WHERE id=? AND last_customer<=?",card.conversation_id,card.closed);
      continue;
    }
    if (card.status === 'processing' && time - card.last_activity >= 48*3600000) {
      store.run("UPDATE cards SET status='potential',updated=? WHERE id=?",time,card.id);
      continue;
    }
    if (!['waiting','processing'].includes(card.status) || card.staff_replied || !isOpen(settings,time)) continue;
    if (time - card.last_alert >= 5*60000 && card.reminder_count < 3) store.run('UPDATE cards SET reminder_count=reminder_count+1,last_alert=? WHERE id=?',time,card.id);
    if (card.status === 'waiting' && !card.apology && time-card.created >= 5*60000) {
      // Đánh dấu trước khi gửi để không lặp lời xin lỗi nếu mạng lỗi hoặc app khởi động lại.
      store.run('UPDATE cards SET apology=1 WHERE id=?',card.id);
      const text = 'Dạ em xin lỗi vì mình đang phải chờ, em đã nhắc nhân viên hỗ trợ ạ.';
      store.message(card.conversation_id,'bot',text);
      if (card.channel !== 'test') await transport.send(card.conversation_id,{ text },'apology:'+card.id);
    }
  }
  if (includeTest) return;
  store.run('DELETE FROM sessions WHERE expires<?',time);
  store.run("DELETE FROM jobs WHERE status!='queued' AND status!='processing' AND updated<?",time-7*86400000);
  store.run('DELETE FROM events WHERE created<?',time-365*86400000);
  // Hội thoại không có thẻ: giữ tối đa 30 ngày; thẻ tiềm năng được giữ đến khi xóa thủ công.
  store.run('DELETE FROM conversations WHERE last_activity<? AND id NOT IN (SELECT conversation_id FROM cards)',time-30*86400000);
}
