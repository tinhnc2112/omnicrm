/**
 * Dinh danh nguoi gui trong nhom Zalo.
 *
 * Hoi thoai nhom dung mot khach dai dien (zalo_group_cust_<threadId>) chi
 * de hien thi nhom. SDT/dia chi/don cua mot thanh vien phai gan vao khach
 * ca nhan cua chinh thanh vien do (zalo_cust_<senderId>), khong bao gio
 * gan vao khach dai dien nhom — neu khong, thanh vien sau se ke thua SDT
 * cua thanh vien truoc va don bi tao sai nguoi.
 */
export function zaloGroupSenderCustomerId(
  threadType: string,
  senderId: string | null | undefined,
  isSelf: boolean
): string | null {
  if (threadType !== "group" || isSelf) return null;
  const id = String(senderId || "").trim();
  // senderId rong/"0" la khong biet nguoi gui: khong gan du lieu cho ai ca.
  if (!id || id === "0") return null;
  return `zalo_cust_${id}`;
}

export function isZaloGroupConversationId(conversationId: string): boolean {
  return conversationId.startsWith("zalo_group_");
}

export function isZaloGroupCustomerId(customerId: string): boolean {
  return customerId.startsWith("zalo_group_cust_");
}
