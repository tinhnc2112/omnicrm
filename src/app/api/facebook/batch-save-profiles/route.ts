import { NextResponse } from "next/server";
import fs from "fs";
import os from "os";
import path from "path";
import { getPrisma } from "@/lib/prisma";

// Chi nhan URL anh that tu fbcdn. LOAI URL graph (Meta chi tra bong xam
// mac dinh) va anh dai dien mac dinh cua Facebook (ID 84628273_176159830277856).
function isRealAvatar(url: unknown): url is string {
  return (
    typeof url === "string" &&
    url.startsWith("https://") &&
    url.includes("fbcdn.net") &&
    !url.includes("graph.facebook.com") &&
    !url.includes("84628273_176159830277856")
  );
}

// Boc URL anh ve string: Extension co the gui object {uri} (big_image_src
// trong du lieu GraphQL la object, khong phai string).
function unboxAvatarUrl(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v && typeof (v as any).uri === "string") return (v as any).uri;
  return null;
}

export async function POST(req: Request) {
  try {
    const { updates, backfill, scanned, nextBefore, done, total } = await req.json();
    // BACKFILL 02/12: danh dau hoan tat (khong can updates).
    if (done === true && backfill === true) {
      try {
        const bfPath = path.join(os.tmpdir(), "avatar_backfill.json");
        let prev: any = {};
        try { prev = JSON.parse(fs.readFileSync(bfPath, "utf8")); } catch {}
        const state = { ...prev, lastAt: new Date().toISOString(), done: true, nextBefore: null };
        fs.writeFileSync(bfPath, JSON.stringify(state, null, 2), "utf8");
        return NextResponse.json({ ok: true, done: true });
      } catch {}
    }

    if (!Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json({ ok: false, error: "Empty updates" }, { status: 400 });
    }

    const prisma = getPrisma();
    let updatedCount = 0;
    const savedCustomers = new Set<string>();
    const skippedCustomers = new Set<string>();
    let probeWithAvatar = 0;
    let probeWithSquareImage = 0;
    let probeWithImage = 0;
    let probeWithBigImage = 0;
    let probeWithDbg = 0;
    const probeDbgKeys = new Set<string>();
    const probeDbgActorKeys = new Set<string>();
    const probeSample: any[] = [];

    for (const item of updates) {
      const { threadId, globalId, customerId, avatarUrl, _dbgKeys, _dbgActorKeys, _dbgThreadPic, _dbgActorPic, _dbgSquareImage, _dbgImage, _dbgBigImageSrc } = item;
      if (!globalId) continue;

      const profileUrl = `https://facebook.com/${globalId}`;
      const avatarStr = unboxAvatarUrl(avatarUrl);
      const realAvatar = isRealAvatar(avatarStr) ? (avatarStr as string) : null;
      if (realAvatar) probeWithAvatar++;
      if (Array.isArray(_dbgKeys)) {
        probeWithDbg++;
        _dbgKeys.forEach((k: string) => probeDbgKeys.add(k));
      }
      if (Array.isArray(_dbgActorKeys)) _dbgActorKeys.forEach((k: string) => probeDbgActorKeys.add(k));
      if (_dbgSquareImage) probeWithSquareImage++;
      if (_dbgImage) probeWithImage++;
      if (_dbgBigImageSrc) probeWithBigImage++;
      if (probeSample.length < 8) {
        probeSample.push({ threadId, globalId, avatarUrl: avatarStr || null, _dbgKeys, _dbgActorKeys, _dbgThreadPic, _dbgActorPic, _dbgSquareImage, _dbgImage, _dbgBigImageSrc });
      }

      // Tim hoi thoai khop: theo threadId trong fbThreadUrl hoac theo customerId.
      const convs = await prisma.conversation.findMany({
        where: {
          OR: [
            ...(customerId ? [{ customerId }] : []),
            ...(threadId
              ? [{ customer: { fbThreadUrl: { contains: `/inbox/${threadId}` } } }]
              : []),
          ],
        },
        include: { customer: true },
      });

      for (const conv of convs) {
        updatedCount++;
        const cust = conv.customer;
        if (!cust) continue;
        const patch: any = {};
        if (cust.fbProfileUrl !== profileUrl) patch.fbProfileUrl = profileUrl;
        if (cust.fbGlobalUid !== globalId) patch.fbGlobalUid = globalId;
        if (realAvatar && !isRealAvatar(cust.avatar)) {
          patch.avatar = realAvatar;
          savedCustomers.add(cust.id);
        } else if (realAvatar) {
          skippedCustomers.add(cust.id);
        }
        if (Object.keys(patch).length > 0) {
          await prisma.customer.update({ where: { id: cust.id }, data: patch });
        }
      }
      // Neu khong tim thay hoi thoai nao nhung co customerId thi cap nhat thang khach.
      if (convs.length === 0 && customerId) {
        const cust = await prisma.customer.findUnique({ where: { id: customerId } });
        if (cust) {
          const patch: any = {};
          if (cust.fbProfileUrl !== profileUrl) patch.fbProfileUrl = profileUrl;
          if (cust.fbGlobalUid !== globalId) patch.fbGlobalUid = globalId;
          if (realAvatar && !isRealAvatar(cust.avatar)) {
            patch.avatar = realAvatar;
            savedCustomers.add(cust.id);
          } else if (realAvatar) {
            skippedCustomers.add(cust.id);
          }
          if (Object.keys(patch).length > 0) {
            await prisma.customer.update({ where: { id: cust.id }, data: patch });
          }
        }
      }
    }

    const skipped = [...skippedCustomers].filter((cid) => !savedCustomers.has(cid)).length;

    // BACKFILL 02/12: cong don tien do quet toan bo vao %TEMP%/avatar_backfill.json.
    if (backfill === true) {
      try {
        const bfPath = path.join(os.tmpdir(), "avatar_backfill.json");
        let prev: any = {};
        try { prev = JSON.parse(fs.readFileSync(bfPath, "utf8")); } catch {}
        const state = {
          startedAt: prev.startedAt || new Date().toISOString(),
          lastAt: new Date().toISOString(),
          scannedTotal: Math.max(prev.scannedTotal || 0, typeof scanned === "number" ? scanned : 0),
          withAvatarTotal: (prev.withAvatarTotal || 0) + probeWithAvatar,
          savedTotal: (prev.savedTotal || 0) + savedCustomers.size,
          skippedTotal: (prev.skippedTotal || 0) + skipped,
          batches: (prev.batches || 0) + 1,
          nextBefore: nextBefore ?? prev.nextBefore ?? null,
          total: typeof total === "number" && total > 0 ? total : prev.total || 0,
          done: false,
          error: null,
        };
        fs.writeFileSync(bfPath, JSON.stringify(state, null, 2), "utf8");
      } catch {}
    }

    // PROBE 02/12: ghi log de xac dinh field anh trong node thread cua Extension.
    try {
      const probe = {
        at: new Date().toISOString(),
        total: updates.length,
        withAvatar: probeWithAvatar,
        withSquareImage: probeWithSquareImage,
        withImage: probeWithImage,
        withBigImageSrc: probeWithBigImage,
        withDbgKeys: probeWithDbg,
        dbgKeysUnion: [...probeDbgKeys],
        dbgActorKeysUnion: [...probeDbgActorKeys],
        sample: probeSample,
      };
      fs.writeFileSync(path.join(os.tmpdir(), "avatar_probe.json"), JSON.stringify(probe, null, 2), "utf8");
    } catch {}

    return NextResponse.json({ ok: true, updatedCount, withAvatar: probeWithAvatar, savedAvatarCount: savedCustomers.size, skippedRealAvatar: skipped });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Lỗi lưu batch profiles" },
      { status: 500 }
    );
  }
}

// GET: trang thai backfill tich luy + tong so khach/hoi thoai co anh that.
export async function GET() {
  try {
    const prisma = getPrisma();
    let backfill: any = null;
    try {
      backfill = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), "avatar_backfill.json"), "utf8"));
    } catch {}
    const [totalConversations, totalCustomers, customers, convCustomerIds] = await Promise.all([
      prisma.conversation.count(),
      prisma.customer.count(),
      prisma.customer.findMany({ select: { id: true, avatar: true } }),
      prisma.conversation.findMany({ select: { customerId: true } }),
    ]);
    const realAvatarCustomerIds = new Set(
      customers.filter((c: any) => isRealAvatar(c.avatar)).map((c: any) => c.id)
    );
    const conversationsWithAvatar = convCustomerIds.filter((c: any) =>
      realAvatarCustomerIds.has(c.customerId)
    ).length;
    const customersWithAvatar = realAvatarCustomerIds.size;
    const totals = {
      totalConversations,
      conversationsWithAvatar,
      totalCustomers,
      customersWithAvatar,
    };
    return NextResponse.json({ ok: true, backfill, totals });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message || "Lỗi đọc trạng thái backfill" }, { status: 500 });
  }
}
