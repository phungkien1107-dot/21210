# 2121 — Trợ lý của shop

App mới từ thư mục trống: Node.js 24 + Express, SQLite (cơ sở dữ liệu lưu bằng tệp) trên ổ đĩa, giao diện web/PWA (web app có thể thêm ra màn hình) hồng trầm và nâu ấm. Webhook là địa chỉ backend nhận tin Facebook; SSE là kết nối đẩy thông tin mới về giao diện. Không dùng Gemini, Telegram, Zalo hay các chức năng đã bỏ.

## Chạy trên máy tính

Mở terminal tại thư mục dự án, chạy lần đầu:

```powershell
npm.cmd install
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Mở `.env`, tự đặt `ADMIN_USERNAME`, `ADMIN_PASSWORD` mỗi mục ít nhất 6 ký tự, dán chuỗi vừa tạo vào `SESSION_SECRET`. Không có mật khẩu mặc định. Không gửi `.env` cho người khác.

```powershell
npm.cmd start
```

Mở **http://localhost:2121** và đăng nhập. `Ctrl+C` dừng app. Không có server tự chạy khi bật máy hay tác vụ theo dõi thư mục. App không cần biên dịch frontend và không chạy bộ theo dõi file để tiết kiệm CPU.

Nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` như các lệnh trên. Muốn đổi cổng, sửa cả `PORT` và `APP_URL` trong `.env`. Sau khi sửa `.env` phải khởi động lại app.

## OpenAI

1. Tạo khóa tại [OpenAI API Keys](https://platform.openai.com/api-keys), dán vào `OPENAI_API_KEY` trong `.env`.
2. Model mặc định `gpt-4.1-mini` hỗ trợ ảnh; có thể đổi `OPENAI_MODEL` sang model hỗ trợ cả ảnh và Structured Outputs.
3. Khởi động lại app để áp dụng cấu hình.

OpenAI API có tính phí, không nằm trong lời hứa miễn phí của app. Tự kiểm tra ngân sách tại [bảng giá OpenAI](https://openai.com/api/pricing/) và trang quản lý tài khoản trước khi bật. Nếu chưa có khóa, vẫn dùng được phần quản trị; luồng thật thiếu AI sẽ tạo thẻ nhân viên. Không có khóa giả hay phản hồi giả làm kết nối thành công.

AI chỉ phân loại ý định, chọn mã FAQ/sản phẩm và đối chiếu ảnh. Câu trả lời được ghép từ dữ liệu shop bằng code; AI không quyết định giá, tồn kho, khuyến mãi hoặc tính size. Giữ tối đa 6 tin gần nhất, 16 sản phẩm cho chữ/8 cho ảnh, mỗi mẫu một ảnh tham chiếu khi dùng ảnh. Chỉ chọn tối đa 2 ứng viên và hỏi xác nhận trước khi cung cấp giá/ảnh. Danh mục rất lớn hoặc ảnh không rõ có thể không tìm đúng mẫu; bot không khẳng định đã nhận diện chắc chắn.

## Facebook Messenger

Mặc định `MESSENGER_SEND_ENABLED=false`: **khóa gửi thật**. Tin webhook vẫn được lưu và tạo thẻ để nhân viên xử lý; không gọi AI tạo câu trả lời để giả là đã gửi. Test nội bộ luôn đi đường riêng, kể cả sau khi bật gửi thật.

1. Vào [Meta for Developers](https://developers.facebook.com/apps/), tạo/chọn ứng dụng có Messenger và liên kết Page.
2. Lấy App ID và App Secret trong phần cài đặt cơ bản → `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`.
3. Chọn Page trong cài đặt Messenger, cấp quyền phù hợp và tạo **Page Access Token** → `FACEBOOK_PAGE_ACCESS_TOKEN`; lấy ID chính Page đó → `FACEBOOK_PAGE_ID`.
4. Điền phiên bản Graph API được Meta hỗ trợ cho app vào `FACEBOOK_GRAPH_VERSION` (dạng `vXX.0`, xem Dashboard). App cố ý không đoán phiên bản đang được cấp quyền.
5. Tự tạo chuỗi ngẫu nhiên vào `FACEBOOK_VERIFY_TOKEN`; dùng cùng chuỗi này ở Meta.
6. Cung cấp địa chỉ HTTPS công khai cho backend. Callback URL: `https://dia-chi-cua-ban/webhook`. Đăng ký app với Page, bật trường `messages` và `message_echoes` theo Dashboard. Echo giúp nhận biết nhân viên đã trả lời trong Messenger.
7. Khởi động lại để backend dùng cấu hình mới. Tin webhook của Page sẽ xuất hiện trong **Tin nhắn khách**.
8. Kiểm tra webhook bằng tài khoản thử nghiệm được cấp quyền. **Chỉ khi bạn chủ động cho phép gửi thật**, đổi `MESSENGER_SEND_ENABLED=true` rồi khởi động lại.

Để phục vụ khách không có vai trò tester/admin, Meta yêu cầu quyền và App Review/Advanced Access phù hợp, bao gồm `pages_messaging`; việc đăng ký webhook trên Page cần quyền quản lý tương ứng. Đọc tên khách còn phụ thuộc **Business Asset User Profile Access**; thiếu quyền thì app hiện mã khách rút gọn, không bịa tên. Không lấy ảnh đại diện, giới tính hoặc thông tin không cần thiết.

Bot chỉ gửi trong 24 giờ từ tin nhắn đến mới nhất được ghi nhận; đây là giới hạn chủ động bảo thủ, không dùng ngoại lệ quảng cáo/tag để nhắn ngoài cửa sổ. Không gửi lại tự động nếu Facebook timeout hoặc kết quả gửi không rõ; thẻ sẽ yêu cầu kiểm tra hộp thư để tránh gửi trùng.

Ở mục **Tin nhắn khách**, bấm vào tin để mở Messenger. **Chat ngay** chuyển thẻ sang Đang xử lý và khóa bot trước khi tìm liên kết. App dùng mã khách theo Trang để tìm cuộc chat. Nếu Meta cung cấp liên kết trực tiếp và thông tin người tham gia khớp, app mở liên kết đó. Khi thiếu dữ liệu hoặc quyền truy cập, app mở hộp thư Trang và hiển thị tên khách để bạn đối chiếu. **Lịch sử** hiển thị các tin app đã lưu.

Khi đã trả lời khách mà app chưa nhận được sự kiện từ Messenger, bấm **Đã gửi tin**. Thẻ vẫn được nhắc trong lúc chờ trả lời.

## Nghiên cứu & Tính giá

Mở mục **Nghiên cứu & Tính giá** sau khi đăng nhập. Chọn thị trường, tiền tệ và kênh bán rồi nhập chi phí. Điền 0 cho khoản thực sự không phát sinh. Khi chọn Việt Nam và VND, bạn có thể đối chiếu mức phí trong Excel và xác nhận mức áp dụng cho shop mình. Bản tính giữ trong thẻ trình duyệt đang mở và được xóa khi tải lại trang hoặc đăng xuất.

Phần tính giá hoạt động ngay cả khi tắt tìm web. Để tìm nguồn qua OpenAI, điền `OPENAI_API_KEY` và đặt `MARKET_WEB_SEARCH_ENABLED=true` trong `.env`, sau đó khởi động lại app. Có thể chọn model hỗ trợ tìm web qua `MARKET_RESEARCH_MODEL`. Mỗi lần chủ động bấm **Nghiên cứu bằng OpenAI** gửi một yêu cầu có thể tính phí, giới hạn 3 lượt gọi công cụ và 2.400 token đầu ra. Chi phí thực tế còn phụ thuộc model, lượng dữ liệu và lượt tìm web. Kết quả chỉ xuất hiện trong bản nghiên cứu đang mở.

## Kiểm tra trên máy

Chạy `npm.cmd test` trong thư mục dự án. Các bài kiểm tra dùng dữ liệu riêng và giả lập dịch vụ bên ngoài.


Nhắc chờ: báo ban đầu, nhắc lại tối đa **3 lần** ở các mốc 5 phút tiếp theo rồi giữ chấm đỏ; chỉ một lời xin lỗi cho mỗi lượt chờ và không gửi khi bot đang bị tiếp quản. Ngoài giờ không phát báo động. Nếu máy chủ tắt, không có tác vụ chạy; khi mở lại app chỉ xử lý trạng thái hiện có, không gửi bù liên tiếp các mốc bị lỡ. Chu kỳ kiểm tra là một phút, nên lời nhắc có thể muộn đến khoảng một phút.

Thông báo cần bạn cấp quyền; âm thanh cần bấm nút bật mỗi lần mở app. App dùng kết nối đẩy SSE thay vì liên tục quét dữ liệu. Máy chủ cần chạy và trang quản trị cần mở để nhận thông báo; chưa có Web Push khi đóng hẳn app. PWA dùng manifest và service worker, không lưu cache API/tin nhắn; chưa kiểm tra cài đặt hoặc quyền thông báo trên iPhone.

## Dữ liệu và sao lưu

- SQLite thật tại `DATABASE_PATH`, mặc định `data/2121.sqlite`, dùng WAL; không nạp database vào RAM rồi quên lưu. Chạy một instance Node cho mỗi file SQLite.
- Chạy `npm.cmd run backup` tạo bản sao nhất quán trong `BACKUP_DIR`, kể cả khi dùng WAL. Sao chép bản backup sang ổ khác; bản backup có dữ liệu khách, cần giữ kín.
- Khôi phục: dừng app, chuyển `DATABASE_PATH` sang bản sao `.sqlite` cần khôi phục rồi mở lại. Không chép đè file database đang mở hoặc chỉ sao chép file chính khi WAL chưa được chốt.
- Thẻ đóng quá 3 ngày được dọn cùng tin nhắn cũ trong app; không xóa lịch sử Messenger. Thẻ đang xử lý không có hoạt động 48 giờ thành Tiềm năng, giữ đến khi xóa thủ công. Tin mới sẽ cập nhật lượt chờ trên chính thẻ đang hỗ trợ, không tạo thẻ trùng.
- Hội thoại không có thẻ: dọn sau 30 ngày không hoạt động. Job chống trùng giữ 7 ngày, payload được xóa sau xử lý; thống kê không chứa nội dung tin nhắn, giữ một năm. Các cuộc hỗ trợ đang hoạt động không tự xóa.
- Không commit `.env`, `data/`, `backups/`. Token chỉ ở server; session dùng mã ngẫu nhiên, database lưu hash, cookie HttpOnly/SameSite, có CSRF và giới hạn đăng nhập. Không lưu khóa vào browser hay log.

## Triển khai miễn phí và giới hạn

**Thử webhook miễn phí trên máy bạn:** cài [cloudflared](https://developers.cloudflare.com/tunnel/downloads/), giữ app đang chạy rồi mở terminal thứ hai:

```powershell
cloudflared tunnel --url http://localhost:2121
```

Dùng URL HTTPS được in ra để đăng ký `/webhook`; quản trị vẫn mở **localhost**. [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) không bảo đảm uptime, URL đổi mỗi lần mở, giới hạn 200 request đang chờ và không hỗ trợ SSE; chỉ phù hợp kiểm thử, không gọi là máy chủ sản xuất luôn bật. Máy ngủ/tắt hay ngắt mạng thì bot ngừng phục vụ. Không bật lớp xác thực email cho webhook vì Meta không đăng nhập trình duyệt được.

**Chạy lâu dài:** có thể tự triển khai trên VM [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) khi tài khoản/khu vực còn tài nguyên miễn phí. Cài Node 24, chép source và `package-lock.json`, chạy `npm ci --omit=dev`, cấu hình `.env`, đặt `DATABASE_PATH` trên ổ đĩa bền; chạy `npm start` bằng dịch vụ hệ điều hành. Đặt sau reverse proxy HTTPS có chứng chỉ hợp lệ, `NODE_ENV=production`, `TRUST_PROXY=1` chỉ khi đúng một proxy đáng tin, `APP_URL` khớp địa chỉ truy cập. Proxy phải cho phép SSE, không buffer `/api/events`. Không công khai cổng Node trực tiếp.

Oracle có thể thiếu dung lượng hoặc thu hồi máy ít hoạt động; không cam kết miễn phí luôn bật. Chỉ chọn tài nguyên ghi Always Free, không tự nâng cấp trả phí. DNS/HTTPS ổn định còn phụ thuộc địa chỉ/tên miền bạn có. Chưa tạo tài khoản, cấp máy chủ, cấu hình tên miền hay triển khai thay bạn. Không đưa SQLite lên ổ tạm của dịch vụ web miễn phí rồi hứa dữ liệu được giữ; không đổi kiến trúc cơ sở dữ liệu ngoài yêu cầu.

## Kết quả kiểm tra và phần cần bạn cung cấp

Đã chạy trên máy: `npm.cmd test` kiểm tra SQLite khởi động lại/backup, dữ liệu sản phẩm, size, bộ nhớ, ảnh giả lập A/B, khiếu nại/lạc đề, hẹn ngoài giờ, nhắc chờ/vòng đời thẻ, đăng nhập/CSRF, chữ ký/chống trùng webhook, khóa gửi và tranh chấp nhân viên–bot. Bài test HTTP dùng localhost và giả lập phản hồi OpenAI/Facebook; không liên hệ khách thật. Đã chạy thêm lệnh `npm.cmd run backup` và tạo được tệp sao lưu.

Đã kiểm tra đăng nhập trên localhost và thao tác cả tám tab bằng giao diện mô phỏng với cơ sở dữ liệu riêng. Khi chỉ mở tin, trạng thái thẻ được giữ. Khi nhận thẻ bằng **Chat ngay**, bot tạm dừng kể cả khi trình duyệt chặn cửa sổ mới. Liên kết trực tiếp và hộp thư dự phòng được kiểm tra bằng phản hồi Meta giả lập. Đã kiểm tra mã hóa UTF-8 và các ký tự có dấu trong phông Segoe UI trên Windows.

Chưa kiểm tra: giao diện/console bằng trình duyệt (môi trường chưa có trình duyệt kết nối), âm thanh/thông báo/PWA trên thiết bị thật, hiểu ngôn ngữ/ảnh bằng OpenAI thật, quyền/App Review/webhook/gửi tin Facebook thật, máy chủ cloud và độ bền trong môi trường triển khai. Không coi các mục này là đã kết nối thành công.

Bạn cần tự điền tài khoản quản trị, OpenAI API key và thông tin Facebook trong `.env`, nhập sản phẩm/chính sách thật; quyết định nơi đặt máy chủ trước khi dùng thường xuyên. Quy tắc nhắc lại 3 lần đã được bạn xác nhận.

Tài liệu đối chiếu: [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [ảnh và model](https://developers.openai.com/api/docs/models/gpt-4.1-mini), [Meta webhook](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks), [chữ ký SHA-256](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/), [gửi tin và giới hạn](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages), [đọc tên khách](https://developers.facebook.com/documentation/business-messaging/messenger-platform/identity/user-profile), [ví dụ API chính thức của Meta](https://github.com/fbsamples/messenger-platform-samples/blob/main/postman/messenger-platform-api.postman_collection.json).
