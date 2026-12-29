import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import { getPrisma } from "@/lib/prisma";
import { isRealFbcdnAvatar } from "@/lib/facebookProfileMatch";

// Dự phòng avatar khách Messenger mới khi Extension chưa trả ảnh
// (chưa reload, khóa quét kẹt, hàng đợi bình luận chiếm luồng):
// hồ sơ công khai facebook.com/<uid> có og:image là ảnh fbcdn thật.
// Chỉ chạy cho khách đã có global UID và đang thiếu avatar thật.
async function fetchOgAvatar(uid: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.facebook.com/${uid}`, {
      headers: { "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m =
      html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i) ||
      html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:image"/i);
    if (!m) return null;
    const url = m[1].replace(/&amp;/g, "&");
    return isRealFbcdnAvatar(url) ? url : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value || "";
  if (!(await verifySession(token))) {
    return NextResponse.json({ success: false, error: "Cần đăng nhập nhân viên." }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const customerIds: string[] = Array.isArray(body.customerIds)
    ? body.customerIds.map(String).slice(0, 20)
    : [];
  if (!customerIds.length) {
    return NextResponse.json({ success: true, resolvedAvatars: [] });
  }
  const prisma = getPrisma();
  const customers = await prisma.customer.findMany({
    where: { id: { in: customerIds } },
    select: { id: true, avatar: true, fbGlobalUid: true },
  });
  const resolvedAvatars: { customerId: string; avatarUrl: string }[] = [];
  for (const c of customers) {
    if (isRealFbcdnAvatar(c.avatar)) continue;
    const uid = String(c.fbGlobalUid || "").trim();
    if (!/^\d{5,}$/.test(uid)) continue;
    const avatarUrl = await fetchOgAvatar(uid);
    if (!avatarUrl) continue;
    await prisma.customer.update({ where: { id: c.id }, data: { avatar: avatarUrl } });
    resolvedAvatars.push({ customerId: c.id, avatarUrl });
  }
  return NextResponse.json({ success: true, resolvedAvatars });
}
