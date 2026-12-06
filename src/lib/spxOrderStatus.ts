// Map trang thai cuoi cua SPX sang trang thai don trong app.
//
// SPX tra ve trong tracking_info (xem spxCookieTrackOrder):
// - delivered_time: moc giao thanh cong
// - returned_time: moc hoan ve kho/nguoi gui
// - canceled_time: moc huy van don tren SPX
// - reason_code: ma ly do (khong dung de map trang thai)
//
// Quy tac:
// - delivered_time co -> DELIVERED (Da nhan)
// - returned_time co -> RETURNED (Don hoan) — uu tien truoc delivered_time:
//   don giao xong roi bi tra lai co ca 2 moc; moc tra ve la ket cuc moi nhat.
// - canceled_time: MO — van don bi huy tren SPX khong dong nghia don hang bi
//   huy (vd van don trung do anh tu huy tay). Khong doi trang thai don, chi
//   cap nhat chu hanh trinh.
// - Giao khong thanh cong (1 lan thu that bai): SPX khong co moc rieng trong
//   tracking_info; don van o trang thai dang van chuyen cho den khi tra ve
//   (returned_time) hoac giao duoc (delivered_time).
//
// Chi ap dung khi don con dang van chuyen (WAITING_SHIPPER / SHIPPED) —
// khong bao gio keo lui trang thai don da o trang thai cuoi (vd don da
// RETURNED khong bi dua ve DELIVERED neu ca 2 moc deu co).
export type SpxTerminalStatus = "DELIVERED" | "RETURNED";

export function resolveSpxTerminalStatus(
  info: { deliveredTime?: number; returnedTime?: number },
  currentStatus: string
): SpxTerminalStatus | null {
  if (currentStatus !== "WAITING_SHIPPER" && currentStatus !== "SHIPPED") {
    return null;
  }
  if (info.returnedTime) return "RETURNED";
  if (info.deliveredTime) return "DELIVERED";
  return null;
}
