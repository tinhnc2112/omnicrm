import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const MESSAGES_STORE_PATH = path.join(process.cwd(), "real_messages_store.json");

function getMessagesStore() {
  try {
    if (fs.existsSync(MESSAGES_STORE_PATH)) {
      return JSON.parse(fs.readFileSync(MESSAGES_STORE_PATH, "utf8"));
    }
  } catch (e) {
    console.error("Error reading messages store:", e);
  }
  return { conversations: [], customers: {}, messages: {} };
}

function saveMessagesStore(data: any) {
  try {
    fs.writeFileSync(MESSAGES_STORE_PATH, JSON.stringify(data, null, 2), "utf8");
    return true;
  } catch (e) {
    console.error("Error saving messages store:", e);
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const { updates } = await req.json();
    if (!Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json({ ok: false, error: "Empty updates" }, { status: 400 });
    }

    const store = getMessagesStore();
    let updatedCount = 0;

    for (const item of updates) {
      const { threadId, globalId, customerId } = item;
      if (!globalId) continue;

      const profileUrl = `https://facebook.com/${globalId}`;
      const avatarUrl = `https://graph.facebook.com/${globalId}/picture?type=normal`;

      // Cập nhật conversations
      if (store.conversations) {
        for (const conv of store.conversations) {
          const matchThread = threadId && conv.customerFbThreadUrl?.includes(`/inbox/${threadId}`);
          const matchCust = customerId && conv.customerId === customerId;
          if (matchThread || matchCust) {
            conv.customerFbProfileUrl = profileUrl;
            conv.customerAvatar = avatarUrl;
            updatedCount++;

            // Cập nhật customer tương ứng
            if (conv.customerId && store.customers?.[conv.customerId]) {
              store.customers[conv.customerId].fbProfileUrl = profileUrl;
              store.customers[conv.customerId].fbGlobalUid = globalId;
              store.customers[conv.customerId].avatar = avatarUrl;
            }
          }
        }
      }
    }

    if (updatedCount > 0) {
      saveMessagesStore(store);
    }

    return NextResponse.json({ ok: true, updatedCount });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Lỗi lưu batch profiles" },
      { status: 500 }
    );
  }
}
