export const shopee = {
  platform: 'shopee',
  automatic: false,
  requiresTab: false,
  minIntervalMinutes: 5,
  reportFormats: [],
  async read() {
    return {status:'unsupported', message:'Shopee chưa hỗ trợ đọc tự động. Chưa xác minh quyền đọc Seller Center và định dạng báo cáo của shop.'};
  }
};
