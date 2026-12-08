import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { isPureNumericPsid } from "@/lib/facebookUrlHelper";
import { validateFacebookProfileUrl } from "@/lib/securityUtils";

// Giai ma profile Facebook cua khach (link truc tiep + UID toan cuc).
// GĐ2: doc/ghi tu Neon (Prisma), khong doc file store nua.
// Duong chinh: Extension da giai ma (directProfileUrl) -> luu vinh vien.
// Duong cookie truc tiep da bo (cookie Facebook KHONG dua len DB/cloud
// theo thiet ke GD2) — truong hop chua co thi tra link tim kiem.
export async function POST(req: Request) {
  try {
    const {
      customerId,
      pageId: inputPageId,
      threadId: inputThreadId,
      customerPsid,
      customerName,
      directProfileUrl,
      globalUid: inputGlobalUid,
      avatarUrl: inputAvatarUrl,
    } = await req.json();

    const searchUrl = `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName || "Khách Hàng Facebook")}`;
    const prisma = getPrisma();
    const cfg = await getFbWebhookConfig();

    const inputAvatarStr =
      typeof inputAvatarUrl === "string"
        ? inputAvatarUrl
        : inputAvatarUrl && typeof (inputAvatarUrl as any).uri === "string"
          ? (inputAvatarUrl as any).uri
          : null;
    const realAvatar =
      typeof inputAvatarStr === "string" &&
      inputAvatarStr.startsWith("https://") &&
      inputAvatarStr.includes("fbcdn.net") &&
      !inputAvatarStr.includes("graph.facebook.com") &&
      !inputAvatarStr.includes("84628273_176159830277856")
        ? inputAvatarStr
        : null;

    // 0. Neu Client da giai ma duoc qua Extension va gui len de luu vinh vien.
    // Chi nhan avatarUrl neu la URL anh that tu fbcdn; loai URL graph va anh mac dinh.
    const validDirectProfileUrl = directProfileUrl
      ? validateFacebookProfileUrl(directProfileUrl)
      : null;
    if (directProfileUrl && !validDirectProfileUrl) {
      return NextResponse.json({ ok: false, error: "Link Facebook không hợp lệ" }, { status: 400 });
    }
    if (validDirectProfileUrl && customerId) {
      const patch: any = { fbProfileUrl: validDirectProfileUrl };
      if (inputGlobalUid) patch.fbGlobalUid = inputGlobalUid;
      if (realAvatar) patch.avatar = realAvatar;
      await prisma.customer.updateMany({ where: { id: customerId }, data: patch });
      return NextResponse.json({
        ok: true,
        profileUrl: validDirectProfileUrl,
        globalUid: inputGlobalUid || null,
        avatarUrl: realAvatar,
        source: "saved_from_extension",
      });
    }

    const existingCustomer = customerId
      ? await prisma.customer.findUnique({ where: { id: customerId } })
      : null;

    // 1. Neu khach da co link truc tiep hop le (khong phai link tim kiem va khong phai day so PSID loi)
    if (
      existingCustomer?.fbProfileUrl &&
      !existingCustomer.fbProfileUrl.includes("search/people") &&
      !isPureNumericPsid(existingCustomer.fbProfileUrl)
    ) {
      return NextResponse.json({
        ok: true,
        profileUrl: existingCustomer.fbProfileUrl,
        globalUid: existingCustomer.fbGlobalUid || null,
        source: "cached",
      });
    }

    // 2. Khong co link truc tiep + khong giai ma truc tuyen duoc (cookie
    // khong dua len cloud) -> tra link tim kiem theo ten.
    void inputPageId;
    void inputThreadId;
    void customerPsid;
    return NextResponse.json({
      ok: true,
      profileUrl: searchUrl,
      source: "search_fallback",
      message: "Chưa có link Facebook trực tiếp của khách — mở app trong Edge để Extension tự giải mã.",
    });
  } catch (error: any) {
    console.error("resolve-profile error:", error);
    return NextResponse.json(
      { ok: false, error: error.message || "Lỗi giải mã profile" },
      { status: 500 }
    );
  }
}
