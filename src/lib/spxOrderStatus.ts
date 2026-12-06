// Map trang thai cua SPX sang trang thai don trong app.
//
// SPX tra ve trong tracking_info (xem spxCookieTrackOrder):
// - pickup_time: moc shipper lay hang tu shop (da xac minh live 06/12/2026:
//   don 0001, ma SPXVN06978142632C, pickup_time = 1796375777, SPX bao
//   "In Transit"; don chua lay hang thi pickup_time null)
// - delivered_time: moc giao thanh cong
// - returned_time: moc hoan ve kho/nguoi gui
// - canceled_time: moc huy van don tren SPX
// - reason_code: ma ly do (khong dung de map trang thai)
//
// Quy tac:
// - pickup_time co -> SHIPPED (Da gui hang), chi khi don dang WAITING_SHIPPER.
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

export type SpxOrderStatus = "SHIPPED" | "DELIVERED" | "RETURNED";

// Map day du trang thai don theo SPX (gom ca trang thai giua SHIPPED):
// uu tien trang thai cuoi (RETURNED > DELIVERED, nhu
// resolveSpxTerminalStatus), roi den pickup_time -> SHIPPED. Chi tien 1
// buoc: WAITING_SHIPPER -> SHIPPED; don da SHIPPED thi khong doi lai
// SHIPPED (tra null de caller biet la khong co thay doi).
export function resolveSpxOrderStatus(
  info: { pickupTime?: number; deliveredTime?: number; returnedTime?: number },
  currentStatus: string
): SpxOrderStatus | null {
  const terminal = resolveSpxTerminalStatus(info, currentStatus);
  if (terminal) return terminal;
  if (currentStatus === "WAITING_SHIPPER" && info.pickupTime) return "SHIPPED";
  return null;
}
