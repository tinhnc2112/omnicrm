# Kiến Trúc Ứng Dụng Omnichannel CRM & POS (Pancake.vn + Poscake)

## 1. Tổng Quan Kiến Trúc
Hệ thống là một nền tảng bán hàng đa kênh hợp nhất kết hợp tính năng hội thoại đa trang (Pancake clone) và quản lý bán hàng / kho / logistics (Poscake clone).

### Các Phân Hệ Cốt Lõi:
1. **Phân hệ Quản lý Hội thoại (Conversations 3-Column UI):**
   - Cột trái (25%): Danh sách hội thoại thời gian thực, bộ lọc thẻ tag, trạng thái SĐT, đơn hàng.
   - Cột giữa (45%): Luồng tin nhắn, smart regex highlight số điện thoại, bóc tách và chuẩn hóa địa chỉ viết tắt (Vietnamese phonetic address parser), thanh thẻ tag nhanh, bật/tắt AI Agent.
   - Cột phải (30%): POS lên đơn nhanh, tự động đồng bộ thông tin khách hàng, chọn kho, thêm sản phẩm & combo, tính cước COD, ghi chú và đẩy đơn trực tiếp.
2. **Phân hệ Quản lý Đơn hàng (Orders Data Grid):**
   - Phân loại đơn theo vòng đời: `Mới`, `Chờ hàng`, `Đã xác nhận`, `Đang đóng hàng`, `Đang giao`, `Đã nhận`, `Đơn hoàn`, `Đã hủy`.
   - Thao tác hàng loạt: In phiếu gửi đồng loạt, đẩy đơn sang ĐVVC (GHN, GHTK, SPX, Viettel Post, J&T).
3. **Phân hệ Báo cáo & Quảng cáo (Dashboard):**
   - Theo dõi doanh thu thời gian thực, số đơn mới, tỷ lệ chốt và tỷ lệ bom hàng.
   - Biểu đồ tăng trưởng doanh số theo ngày.
   - Bảng xếp hạng doanh số Sale và hiệu quả chi phí Facebook / Zalo Ads (ROAS).
4. **Phân hệ Cài đặt & Phân quyền (Settings & RBAC Matrix):**
   - Kết nối Fanpage & Zalo OA với chế độ Gộp Trang (Multi-page Consolidation).
   - Chia số tự động cho Sale (Round-robin xoay vòng / Online only).
   - Ma trận phân quyền 5 vai trò (Admin, Marketing, Sale, Kho, Kế toán).
   - Tích hợp API Token các đơn vị vận chuyển.

---

## 2. Mô Hình Dữ Liệu (Database Schema)
Được định nghĩa chi tiết tại `prisma/schema.prisma` với PostgreSQL:
- `User` & `Role`: Phân quyền RBAC qua ma trận JSON permissions.
- `Channel`: Quản lý Facebook Fanpages và Zalo Official Accounts.
- `Warehouse` & `ProductInventory`: Quản lý kho đa điểm, tồn kho thực tế và tồn có thể bán.
- `Product` & `ProductVariant`: Danh mục gia vị sấy lạnh (Bột hành, Bột tỏi, Combo).
- `Customer`: Hồ sơ khách hàng, nhận diện nhà mạng viễn thông, lịch sử mua hàng và cảnh báo bom hàng/blacklist.
- `Conversation` & `Message`: Lưu trữ hội thoại, trạng thái AI Agent, cờ nhận diện SĐT và bóc tách địa chỉ.
- `Tag` & `ConversationTag`: Phân loại thẻ màu trực quan (`[Kiểm hàng]`, `[Mua hàng]`, `[Đã gửi]`...).
- `Order` & `OrderItem`: Quản lý đơn hàng, thông tin nhận hàng snapshot, tính toán COD và mã vận đơn liên kết ĐVVC.
- `ShippingCarrierConfig`: Cấu hình API Token (GHN, GHTK, SPX, Viettel Post, J&T Express).

---

## 3. Kiến Trúc Xử Lý Webhook & WebSockets (Backend Architecture)
```mermaid
flowchart LR
    A[Facebook Webhook / Zalo OA Event] --> B[API Gateway / Webhook Handler]
    B --> C[(BullMQ Redis Queue)]
    C --> D[Worker: Message Parser & Regex Phone/Address]
    D --> E[(PostgreSQL + Prisma)]
    D --> F[Socket.io Server]
    F --> G[Next.js Client: Zustand Store]
```

---

## 4. Thuật Toán Smart Regex & Bóc Tách Địa Chỉ
Triển khai tại `src/lib/vietnameseAddressParser.ts`:
- **Phone Regex:** `/(?:(?:\+84|0084|0)[3|5|7|8|9])(?:[.\s-]?[0-9]){8}\b/g`
- **Nhà mạng:** Phân tích đầu số 3 chữ số để gắn badge `Viettel`, `Mobifone`, `Vinaphone`.
- **Address Parser:** Chuẩn hóa các từ viết tắt tiếng Việt:
  - `q[0-9]+` -> `Quận $1`
  - `f[0-9]+` -> `Phường $1`
  - `sg`, `hcm`, `tphcm` -> `TP. Hồ Chí Minh`
  - `hn`, `ha noi` -> `TP. Hà Nội`
  - `duong`, `cao lo`, `nha do` -> `đường`, `Cao Lỗ`, `Nhà đỏ`
  - Tự động điền đầy đủ form Tỉnh/Huyện/Xã và Số nhà trên POS.
