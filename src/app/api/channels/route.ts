import { NextRequest, NextResponse } from "next/server";
import { getChannels, saveChannels } from "@/lib/dataStorage";
import { Channel } from "@/types";

export async function GET() {
  const channels = getChannels();
  return NextResponse.json({ success: true, data: channels });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, channelId, defaultWarehouseId, isCombined, name, externalId, platform } = body;

    const current = getChannels();

    if (action === "ADD") {
      if (!name || !externalId) {
        return NextResponse.json({ error: "Thiếu tên hoặc ID trang" }, { status: 400 });
      }
      const newChan: Channel = {
        id: `chan_${Date.now()}`,
        name: name.trim(),
        platform: platform || "FACEBOOK",
        avatar: "",
        externalId: externalId.trim(),
        unreadCount: 0,
        isConnected: true,
        defaultWarehouseId: defaultWarehouseId || "",
      };
      current.push(newChan);
      saveChannels(current);
      return NextResponse.json({ success: true, data: newChan });
    }

    if (action === "UPDATE_CONFIG") {
      const idx = current.findIndex((c) => c.id === channelId || c.externalId === channelId);
      if (idx >= 0) {
        if (defaultWarehouseId !== undefined) {
          current[idx].defaultWarehouseId = defaultWarehouseId;
        }
        saveChannels(current);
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
        saveChannels(current);
        return NextResponse.json({ success: true, count: channelIds.length });
      }
    }

    return NextResponse.json({ success: false, error: "Action không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
