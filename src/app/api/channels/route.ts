import { NextRequest, NextResponse } from "next/server";
import { getChannels, saveChannels } from "@/lib/dataStorage";
import { Channel } from "@/types";

export async function GET() {
  const channels = await getChannels();
  return NextResponse.json({ success: true, data: channels });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, channelId, defaultWarehouseId, isCombined, name, externalId, platform } = body;

    const current = await getChannels();

    if (action === "ADD") {
      if (!name || !externalId) {
        return NextResponse.json({ error: "Thiếu tên hoặc ID trang" }, { status: 400 });
      }
      // Cho phep goi tao kenh voi id co dinh (vd Zalo ca nhan dung id
      // "zalo-personal" de khop channelId cua hoi thoai); trung thi tra
      // lai kenh da co thay vi tao trung.
      const wantedId = typeof (body as any).id === "string" ? (body as any).id.trim() : "";
      const existing = current.find(
        (c) =>
          (wantedId && c.id === wantedId) ||
          (platform === "ZALO" && c.platform === "ZALO" && c.externalId === externalId.trim())
      );
      if (existing) {
        // Quet lai bang tai khoan khac thi cap nhat ten/uid theo tai khoan
        // vua quet (quet so nao hien trang do) — id giu nguyen.
        let changed = false;
        if (name && existing.name !== name.trim()) {
          existing.name = name.trim();
          changed = true;
        }
        if (externalId && existing.externalId !== externalId.trim()) {
          existing.externalId = externalId.trim();
          changed = true;
        }
        if (platform && (existing as any).platform !== platform) {
          (existing as any).platform = platform;
          changed = true;
        }
        if (changed) await saveChannels(current);
        return NextResponse.json({ success: true, data: existing, deduped: true, updated: changed });
      }
      const newChan: Channel = {
        id: wantedId || `chan_${Date.now()}`,
        name: name.trim(),
        platform: platform || "FACEBOOK",
        avatar: "",
        externalId: externalId.trim(),
        unreadCount: 0,
        isConnected: true,
        defaultWarehouseId: defaultWarehouseId || "",
      };
      current.push(newChan);
      await saveChannels(current);
      return NextResponse.json({ success: true, data: newChan });
    }

    if (action === "UPDATE_CONFIG") {
      const idx = current.findIndex((c) => c.id === channelId || c.externalId === channelId);
      if (idx >= 0) {
        if (defaultWarehouseId !== undefined) {
          current[idx].defaultWarehouseId = defaultWarehouseId;
        }
        await saveChannels(current);
        return NextResponse.json({ success: true, data: current[idx] });
      }
    }

    if (action === "TOGGLE_COMBINED") {
      // Gộp các page lại với nhau
      const { channelIds } = body;
      if (Array.isArray(channelIds)) {
        current.forEach((c) => {
          (c as any).isCombined = channelIds.includes(c.id);
        });
        await saveChannels(current);
        return NextResponse.json({ success: true, count: channelIds.length });
      }
    }

    return NextResponse.json({ success: false, error: "Action không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
