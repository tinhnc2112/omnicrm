import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";

// Doi ten tam "Khach Zalo (xxxx)" / "Nhom Zalo (xxxx)" thanh ten that tren Zalo.
// Lay ten qua sidecar (zca-js getUserInfo) theo uid — khong lay, khong hien SDT.
const SIDECAR_URL =
  process.env.ZALO_SIDECAR_URL || "http://127.0.0.1:3839";

function zaloAvatarUrl(name: string) {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(
    name
  )}&background=0068FF&color=ffffff&size=128&bold=true`;
}

export async function POST() {
  try {
    const prisma = getPrisma();
    const customers = await prisma.customer.findMany({
      where: {
        id: { startsWith: "zalo_cust_" },
        name: { startsWith: "Khách Zalo" },
      },
      select: { id: true, name: true, zaloUserId: true },
    });
    // Nhom khong co 1 uid nen bo qua; ten nhom cung bat dau "Nhóm Zalo".
    const groupCustomers = await prisma.customer.findMany({
      where: {
        id: { startsWith: "zalo_group_cust_" },
      },
      select: { id: true },
    });
    const groupIds = new Set(groupCustomers.map((c) => c.id));
    const targets: { customerId: string; uid: string }[] = [];
    for (const cust of customers) {
      if (groupIds.has(cust.id)) continue;
      const uid = cust.zaloUserId || cust.id.replace("zalo_cust_", "");
      if (uid) targets.push({ customerId: cust.id, uid });
    }
    // Them ca khach ten tam "Nhóm Zalo" (khong phai nhom chat) — ten bat dau "Nhóm Zalo" nhung id khong phai group.
    const namedGroups = await prisma.customer.findMany({
      where: {
        id: { startsWith: "zalo_cust_" },
        name: { startsWith: "Nhóm Zalo" },
      },
      select: { id: true, name: true, zaloUserId: true },
    });
    for (const cust of namedGroups) {
      if (groupIds.has(cust.id)) continue;
      const uid = cust.zaloUserId || cust.id.replace("zalo_cust_", "");
      if (uid && !targets.some((t) => t.customerId === cust.id)) {
        targets.push({ customerId: cust.id, uid });
      }
    }
    if (targets.length === 0) {
      return NextResponse.json({ success: true, updated: [], unresolved: [] });
    }

    const lookupRes = await fetch(`${SIDECAR_URL}/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uids: targets.map((t) => t.uid) }),
    });
    if (!lookupRes.ok) {
      return NextResponse.json(
        { success: false, error: "Sidecar chua ket noi Zalo" },
        { status: 503 }
      );
    }
    const lookup = await lookupRes.json();
    const users = (lookup.users || {}) as Record<
      string,
      { displayName?: string; avatar?: string }
    >;

    const updated: { customerId: string; name: string }[] = [];
    const unresolved: string[] = [];
    for (const t of targets) {
      const u = users[t.uid];
      if (!u?.displayName) {
        unresolved.push(t.uid);
        continue;
      }
      await prisma.customer.update({
        where: { id: t.customerId },
        data: {
          name: u.displayName,
          avatar: u.avatar || zaloAvatarUrl(u.displayName),
        },
      });
      updated.push({ customerId: t.customerId, name: u.displayName });
    }
    return NextResponse.json({ success: true, updated, unresolved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Loi khong xac dinh";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
