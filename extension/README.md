# Đồng bộ cửa hàng 2121

1. Mở `chrome://extensions` hoặc `edge://extensions`, bật chế độ nhà phát triển và chọn **Load unpacked / Tải tiện ích đã giải nén** trỏ vào thư mục `extension`.
2. Sao chép ID Extension, thêm vào `SYNC_EXTENSION_IDS` trong file `.env` của 2121, rồi khởi động lại backend.
3. Mở popup, chọn **Mở 2121 để tạo mã**. Đăng nhập app 2121 trên cùng địa chỉ, tải lại trang kết nối, nhập sàn/mã/tên shop rồi tạo mã. Mã dùng một lần, hết hạn sau 5 phút.
4. Dán mã vào popup và bấm **Kết nối 2121**, đồng ý quyền truy cập đúng địa chỉ backend khi trình duyệt hỏi.
5. Chọn shop để xem trạng thái hoặc cập nhật. **Ngắt kết nối** thu hồi token trên backend, giữ dữ liệu. Trang kết nối có thao tác thu hồi và xóa dữ liệu shop riêng.

Shopee và TikTok hiện trả **chưa hỗ trợ**. Chưa xác minh cách đọc Seller Center hoặc định dạng báo cáo thực tế, nên Extension dừng lịch tự động cho hai nguồn này. Chưa có chức năng nhập tệp báo cáo. Route nhập báo cáo trả lỗi rõ ràng. Batch chuẩn hóa `normalized-v1` được lưu dưới trạng thái chưa xác minh, kể cả khi bên gửi khai báo đầy đủ.

Quyền hiện tại gồm alarms, storage và quyền backend tùy chọn cho localhost:2121 hoặc 127.0.0.1:2121. Khi triển khai HTTPS, thêm chính xác origin đã xác minh vào `optional_host_permissions` rồi nạp lại Extension và dùng origin đó trong popup. Backend production yêu cầu HTTPS, `APP_URL` chính xác và proxy tin cậy được cấu hình theo README dự án.

Token 2121 giới hạn cho một tài khoản/shop, lưu trong storage local của Extension, hết hạn sau 30 ngày, backend chỉ lưu hash. Extension không lưu thông tin khách, khóa OpenAI hoặc thông tin đăng nhập sàn. App hiện có một tài khoản quản trị, ownerId được suy ra từ ADMIN_USERNAME. Đổi tên đăng nhập sẽ đổi ownerId và cần xử lý chuyển quyền dữ liệu riêng.

Với adapter tự động được xác minh sau này, service worker dùng alarms với mốc mặc định 5 phút, tối thiểu theo adapter, khóa một tác vụ mỗi shop và khoảng cách bấm 30 giây. Lỗi mạng thử lại sau 5, 15, 30 rồi 60 phút. Các trạng thái hết phiên, sai shop, từ chối quyền, CAPTCHA và nguồn chưa hỗ trợ sẽ dừng lịch. Khi khởi động lại trình duyệt, lịch được khôi phục, không chạy bù nhiều lượt.

API quản trị dưới `/api/shop-sync` dùng đăng nhập và CSRF hiện có. API Extension dưới `/api/shop-sync/extension` dùng ID được cấu hình và bearer token, riêng redeem dùng mã ghép nối. Token chỉ có quyền gửi batch, gửi trạng thái, xem trạng thái của chính shop và tự ngắt kết nối. Xóa dữ liệu cần phiên quản trị.

## Giao thức batch chuẩn hóa

`POST /api/shop-sync/extension/batch` nhận một object gồm `platform`, `shopId`, `dataset`, `records`, `source="normalized-v1"`, `completeness` và hai trường tùy chọn `coverageFrom`, `coverageTo`. Giới hạn 200 bản ghi và 512 KB mỗi yêu cầu. Giá trị completeness nhận full, partial hoặc unverified, backend luôn ghi mức xác minh là unverified cho nguồn này. Đây là giao thức nội bộ của 2121, chưa xác nhận tương ứng với tệp xuất của sàn.

Mỗi yêu cầu Extension cần header `X-2121-Extension-Id` và `Authorization: Bearer …`. CORS chỉ phản hồi origin Extension được cấu hình, xác thực dữ liệu vẫn dựa vào token và shop đã ghép nối.

| dataset | Trường được nhận |
| --- | --- |
| orders | orderId, createdAt, updatedAt, status, grossAmount, refundAmount, currency |
| orderItems | orderId, lineItemId, productId, skuId, productName, quantity, amount, currency, updatedAt |
| inventory | skuId, availableStock, observedAt |
| settlements | settlementId, orderId, fees, adjustments, settlementAmount, settlementStatus, settledAt, updatedAt, currency |

Khóa định danh và updatedAt (hoặc observedAt cho tồn kho) là bắt buộc. Dùng ISO có múi giờ. Bản ghi có số tiền cần mã currency, VND dùng số nguyên. Phí/điều chỉnh/quyết toán là tổng số tiền của bản ghi. Trường thiếu ở bản ghi mới được lưu null, trường bỏ qua ở bản cập nhật giữ giá trị đã có. Null gửi rõ ràng sẽ ghi nhận thiếu dữ liệu. Bản cũ hoặc cùng thời điểm không ghi đè bản đã lưu. Không xóa các đơn/dòng chỉ vì không có trong batch.

Kiểm tra riêng lớp đồng bộ bằng `node --test test/shop-sync.test.js test/shop-sync-extension.test.js`. Bài kiểm tra dùng SQLite riêng, HTTP localhost và mô phỏng API Chrome, không truy cập tài khoản sàn.
