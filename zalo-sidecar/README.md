# Zalo cá nhân — sidecar cho OmniCRM

Sidecar giữ 1 phiên Zalo Web (thư viện không chính thức `zca-js`) và nối vào
OmniCRM chạy trên cùng máy. Tin nhắn khách gửi tới số Zalo đã nối sẽ chảy
vào hộp thư app; trả lời, chat nhanh, tạo đơn trong app đều dùng được như
với tin Facebook.

**Số Zalo nối (anh chốt 28/11): 0702287597** — khi quét QR phải dùng app Zalo
đang đăng nhập đúng số này. Sau khi đăng nhập, đối chiếu UID qua
`getMultiUsersByPhones` để chắc chắn đúng tài khoản.

## Cách chạy (trên máy anh)

1. Copy cả thư mục này vào `C:\Users\tinhn\Desktop\FB CRM\zalo-sidecar\`.
2. Chạy `start-zalo-sidecar.bat` (lần đầu tự `npm install zca-js`, cần mạng).
3. Trong app OmniCRM: **+ Kết nối → Zalo OA** → hiện mã QR thật → quét bằng
   app Zalo trên điện thoại → bấm xác nhận trên điện thoại.
4. Từ đó sidecar tự chạy nền cùng app. Giữ cửa sổ sidecar mở trong lúc làm việc.

## Vận hành — đọc kỹ

- **Chỉ 1 phiên web / tài khoản.** Khi sidecar đang chạy thì KHÔNG mở Zalo
  Web (`chat.zalo.me`) hay Zalo PC — mở là sidecar bị đá ra ngay, tin ngừng
  chảy về app. App Zalo trên điện thoại dùng bình thường, không ảnh hưởng.
- **Phiên rớt thì quét lại QR.** Phiên lưu ở `data/credentials.json`, lần sau
  tự đăng nhập lại. Hết hạn / bị đá thì app hiện lại mã QR.
- **Tin nhắn lúc máy tắt / sidecar tắt** sẽ được đồng bộ bù 24h khi khởi động
  lại (cần điện thoại online, có thể phải bấm xác nhận trên điện thoại).
- **Tuyệt đối không gửi file `data/credentials.json` và
  `data/sidecar_secret.txt` cho ai** — đó là phiên đăng nhập Zalo và khóa
  xác thực nội bộ. Chỉ nằm trên máy anh.
- Trả lời theo nhịp người thật, không gửi hàng loạt — Zalo có thể hạn chế
  hoặc khóa tài khoản dùng API không chính thức.

## Endpoint (chỉ 127.0.0.1:3839)

| Endpoint | Mô tả |
|---|---|
| `GET /health` | Kiểm tra sống |
| `GET /status` | Trạng thái: needs_qr / qr_waiting / scanned / connected / error; kèm tài khoản, lỗi |
| `GET /qr` | Ảnh PNG mã QR hiện tại (404 nếu chưa có) |
| `GET /qr.json` | Mã QR dạng data URL |
| `POST /login/qr` | Bắt đầu tạo mã QR mới |
| `POST /login/logout` `{confirm:true}` | Đăng xuất + xóa phiên |
| `POST /send` `{threadId, threadType:"user"\|"group", text}` | Gửi tin qua Zalo |
| `POST /sync` | Đồng bộ bù tin 24h qua |

Tin nhắn đến được đẩy về app qua `POST http://127.0.0.1:3000/api/zalo/incoming`
kèm header `x-zalo-sidecar-secret` (khóa trong `data/sidecar_secret.txt`).

## File trong app OmniCRM (đã soạn sẵn ở bản local)

- `src/app/api/zalo/incoming/route.ts` — nhận tin từ sidecar, ghi vào kho
  hội thoại (cùng định dạng với tin Facebook: `zalo_conv_<threadId>`,
  khách `zalo_cust_<threadId>`, bóc SĐT/địa chỉ tự động).
- `src/app/api/zalo/send/route.ts` — app gọi để gửi tin qua sidecar.
- `src/app/api/zalo/status/route.ts`, `src/app/api/zalo/qr/route.ts` — proxy
  trạng thái + mã QR để modal trong app poll (trình duyệt chỉ gọi :3000).
- `stores/useCrmStore.ts` — nhánh gửi: hội thoại `zalo_conv_*` /
  `zalo_group_*` thì gọi `/api/zalo/send` thay vì `/api/facebook/send`.

## Còn lại khi có máy (chưa làm — cần test thật)

1. Cài `zca-js` thật trên máy anh, chạy sidecar, quét QR bằng số Zalo bán hàng.
2. **LƯU Ý KIỂM CHỨNG 28/11:** sidecar đã chạy thử trên máy em — `/health`,
   `/status`, `/send` (trả 503 đúng khi chưa đăng nhập) đều chạy tốt, nhưng
   bước tạo mã QR thật (`loginQR`) bị treo ở máy em: hàm `request()` nội bộ
   của zca-js không trả về sau 15–40s trong khi `fetch` thường tới cùng
   địa chỉ Zalo vẫn chạy — nhiều khả năng do proxy egress của máy em, KHÔNG
   phải lỗi code. Trên máy anh (mạng nhà thường, không proxy) khả năng cao
   chạy bình thường, nhưng **phải kiểm chứng bước này đầu tiên khi có máy**:
   nếu QR vẫn không hiện thì thử `npm i node-fetch@2` rồi truyền
   `polyfill` cho `new Zalo()` hoặc đổi sang fork `@zca-mt/zca`.
3. Ghi log 1 tin nhắn thật để chốt tên trường sender/timestamp/ảnh đính kèm
   trong `mapIncomingMessage` (hiện đã xử lý phòng thủ 2 dạng payload).
4. ~~Thay nút "giả lập" trong `ConnectChannelModal.tsx` (tab ZALO) bằng luồng QR
   thật~~ — **ĐÃ SOẠN SẴN 28/11 khuya (chưa deploy):** tab Zalo trong modal
   giờ hiện mã QR thật từ `/api/zalo/qr`, poll `/api/zalo/status` 2s/lần,
   đếm ngược 100s, nút "Tạo mã QR mới" khi hết hạn, khi nối xong tự tạo
   kênh `zalo-personal` (route `/api/channels` đã nhận `id` cố định +
   chống tạo trùng). Nhãn tab đổi thành "Zalo cá nhân", tiêu đề ghi rõ
   quét bằng Zalo số 0702287597. Kiểm chứng cú pháp OK — chỉ còn test
   thật trên máy anh.
5. Kiểm chứng bằng ảnh: tin Zalo về hộp thư, trả lời từ app tới được Zalo,
   tạo đơn từ hội thoại Zalo, phiên rớt thì hiện lại QR.
