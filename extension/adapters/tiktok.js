export const tiktok = {
  platform: 'tiktok',
  automatic: false,
  requiresTab: false,
  minIntervalMinutes: 5,
  reportFormats: [],
  async read() {
    return {status:'unsupported', message:'TikTok Shop chưa hỗ trợ đọc tự động. Cần kết nối đối tác chính thức hoặc mẫu báo cáo đã xác minh.'};
  }
};
