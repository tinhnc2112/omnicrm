/**
 * OmniCRM — Zalo ca nhan sidecar.
 *
 * Giu 1 phien Zalo Web (qua thu vien khong chinh thuc zca-js) va noi vao
 * OmniCRM dang chay tren cung may (http://127.0.0.1:3000).
 *
 *   - Dang nhap lan dau bang QR (GET /qr de lay anh, quet bang app Zalo
 *     tren dien thoai). Phien luu vao data/credentials.json, lan sau tu
 *     dang nhap lai, khong can quet lai.
 *   - Nghe tin nhan realtime (api.listener) + dong bo bu 24h luc khoi dong
 *     (api.syncMessages) roi day ve app qua POST /api/zalo/incoming.
 *   - Gui tin tu app: POST /send { threadId, threadType, text }.
 *
 * CHI CHAY LOCAL (127.0.0.1:3839). Khong mo cong ra ngoai.
 * LUU Y VAN HANH: Zalo chi cho 1 phien web / tai khoan. Khi sidecar dang
 * chay thi KHONG mo Zalo Web (chat.zalo.me) hay Zalo PC — mo la sidecar
 * bi da ra ngay. App Zalo tren dien thoai dung binh thuong.
 *
 * Thu vien zca-js la API KHONG chinh thuc: tai khoan co the bi Zalo han
 * che/khoa. Dung so Zalo ban hang, tra loi theo nhip nguoi that, khong
 * gui hang loat.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Zalo, ThreadType } from "zca-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const CRED_PATH = path.join(DATA_DIR, "credentials.json");
const SECRET_PATH = path.join(DATA_DIR, "sidecar_secret.txt");
const LOG_PATH = path.join(DATA_DIR, "sidecar.log");

const PORT = Number(process.env.ZALO_SIDECAR_PORT || 3839);
const HOST = "127.0.0.1";
const APP_BASE_URL = (process.env.APP_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------------------------------------------------------------- logging
function log(level, ...args) {
    const line = `[${new Date().toISOString()}] [${level}] ${args
        .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
        .join(" ")}`;
    console.log(line);
    try {
        fs.appendFileSync(LOG_PATH, line + "\n", "utf-8");
        const st = fs.statSync(LOG_PATH);
        if (st.size > 1024 * 1024) fs.writeFileSync(LOG_PATH, line + "\n", "utf-8");
    } catch { /* bo qua loi ghi log */ }
}

// ------------------------------------------------------- shared secret
// App doc duoc file nay (cung may) de xac thuc tin day tu sidecar.
// Tuyet doi KHONG gui secret nay qua chat/email.
function getOrCreateSecret() {
    try {
        if (fs.existsSync(SECRET_PATH)) {
            const s = fs.readFileSync(SECRET_PATH, "utf-8").trim();
            if (s) return s;
        }
    } catch { /* tao moi */ }
    const s = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_PATH, s, "utf-8");
    return s;
}
const SIDECAR_SECRET = getOrCreateSecret();

// ---------------------------------------------------------------- state
const state = {
    status: "boot", // boot | needs_qr | qr_waiting | qr_expired | scanned | connected | error
    qrImage: null, // data:image/png;base64,...
    qrAt: null,
    scannedBy: null, // { displayName, avatar }
    account: null, // { uid, name, avatar }
    lastMessageAt: null,
    lastError: null,
    startedAt: new Date().toISOString(),
    reconnectAttempts: 0,
};

let api = null;
let zalo = null;
let loginInProgress = false;
let reconnectTimer = null;
let shuttingDown = false;
const seenMsgIds = new Set();

function rememberMsgId(id) {
    if (!id) return false;
    if (seenMsgIds.has(id)) return true;
    seenMsgIds.add(id);
    if (seenMsgIds.size > 5000) {
        const first = seenMsgIds.values().next().value;
        seenMsgIds.delete(first);
    }
    return false;
}

// ------------------------------------------------------------ credentials
function loadCredentials() {
    try {
        if (!fs.existsSync(CRED_PATH)) return null;
        const raw = JSON.parse(fs.readFileSync(CRED_PATH, "utf-8"));
        if (raw && raw.cookie && raw.imei && raw.userAgent) return raw;
        return null;
    } catch (e) {
        log("WARN", "Khong doc duoc credentials:", e.message);
        return null;
    }
}

function saveCredentialsFromApi() {
    try {
        if (!api) return;
        const ctx = api.getContext();
        const creds = {
            cookie: ctx.cookie.toJSON()?.cookies || [],
            imei: ctx.imei,
            userAgent: ctx.userAgent,
        };
        if (creds.cookie.length && creds.imei && creds.userAgent) {
            fs.writeFileSync(CRED_PATH, JSON.stringify(creds, null, 2), "utf-8");
            log("INFO", "Da luu phien Zalo vao data/credentials.json");
        }
    } catch (e) {
        log("WARN", "Khong luu duoc phien:", e.message);
    }
}

// ------------------------------------------------------- forward to app
async function forwardToApp(payload) {
    try {
        const res = await fetch(`${APP_BASE_URL}/api/zalo/incoming`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-zalo-sidecar-secret": SIDECAR_SECRET,
            },
            body: JSON.stringify(payload),
        });
        if (!res.ok) {
            const t = await res.text().catch(() => "");
            log("WARN", "App tra loi khong ok khi nhan tin:", res.status, t.slice(0, 200));
        }
        return res.ok;
    } catch (e) {
        log("WARN", "Khong day duoc tin ve app (app co the chua chay):", e.message);
        return false;
    }
}

// --------------------------------------------------------- message mapping
function mapIncomingMessage(message) {
    // Listener tra ve dang boc { threadId, type, isSelf, data }; tin dong bo
    // bu co the la data tho hoac dang boc — xu ly ca hai.
    const data = message.data?.data || message.data || message;
    const isGroup = message.type === ThreadType.Group || data.threadType === ThreadType.Group;
    const threadId = String(message.threadId || data.threadId || "");
    let text = "";
    let attachmentKind = null;

    if (typeof data.content === "string") {
        text = data.content;
    } else if (data.content && typeof data.content === "object") {
        // Tin co dinh kem (anh/file/...): lay mo ta ngan de hien thi.
        const c = data.content;
        const title = c.title || c.name || c.fileName || "";
        if (c.href && /\.(png|jpe?g|gif|webp)(\?|$)/i.test(c.href)) attachmentKind = "IMAGE";
        else if (c.href) attachmentKind = "FILE";
        else attachmentKind = "FILE";
        text = title ? `[${attachmentKind === "IMAGE" ? "Hình ảnh" : "File"}: ${title}]` : (attachmentKind === "IMAGE" ? "[Hình ảnh]" : "[File đính kèm]");
    }

    const msgId =
        data.msgId || data.globalMsgId || data.id || `zalo_${threadId}_${data.ts || Date.now()}`;
    const ts = Number(data.ts) || Date.now();

    return {
        msgId: String(msgId),
        threadId,
        threadType: isGroup ? "group" : "user",
        isSelf: message.isSelf === true || data.isSelf === true,
        senderId: String(data.uidFrom || (isGroup ? "" : threadId) || ""),
        senderName: data.dName || data.senderName || null,
        text,
        attachmentKind,
        timestamp: ts,
    };
}

async function onMessage(message) {
    try {
        const mapped = mapIncomingMessage(message);
        if (!mapped.threadId) return;
        if (rememberMsgId(mapped.msgId)) return; // chong trung
        state.lastMessageAt = new Date().toISOString();
        log("INFO", `Tin moi ${mapped.threadType} ${mapped.threadId} self=${mapped.isSelf}:`, mapped.text.slice(0, 120));
        await forwardToApp({ type: "message", ...mapped });
    } catch (e) {
        log("ERROR", "Loi xu ly tin nhan:", e.message);
    }
}

// ------------------------------------------------------------- listener
function startListener() {
    if (!api) return;
    api.listener.on("message", onMessage);
    api.listener.on("error", (err) => {
        log("ERROR", "Listener error:", err?.message || err);
        scheduleReconnect("listener error");
    });
    api.listener.on("disconnected", () => {
        log("WARN", "Listener disconnected (co the do mo Zalo Web/PC o cho khac)");
        scheduleReconnect("listener disconnected");
    });
    api.listener.on("closed", () => {
        log("WARN", "Listener closed");
        scheduleReconnect("listener closed");
    });
    api.listener.start();
    log("INFO", "Listener Zalo da chay");
}

function scheduleReconnect(reason) {
    if (shuttingDown) return;
    if (loginInProgress) return;
    if (state.status !== "connected" && state.status !== "scanned") {
        // Dang o trang thai QR / loi: khong tu dong thu lai.
        return;
    }
    try { api?.listener?.stop?.(); } catch { /* bo qua */ }
    api = null;
    state.status = "error";
    state.lastError = `Mat ket noi: ${reason}`;
    const delay = Math.min(5000 * Math.pow(2, state.reconnectAttempts), 60000);
    state.reconnectAttempts += 1;
    if (state.reconnectAttempts > 10) {
        log("ERROR", "Het luot tu ket noi lai — can quet QR moi hoac khoi dong lai sidecar");
        return;
    }
    log("INFO", `Se tu ket noi lai sau ${Math.round(delay / 1000)}s (lan ${state.reconnectAttempts})`);
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
        ensureLogin().catch((e) => log("ERROR", "Ket noi lai that bai:", e.message));
    }, delay);
}

// -------------------------------------------------------- sync catch-up
async function syncCatchUp() {
    // Dong bo tin 24h qua tu dien thoai (nhu nut "Dong bo tin nhan" cua
    // Zalo Web). Dien thoai phai online, co the phai bam xac nhan tren
    // dien thoai. Chi chay nen, that bai thi bo qua — tin realtime van chay.
    if (!api || typeof api.syncMessages !== "function") return;
    try {
        const cipherReady = await Promise.race([
            new Promise((resolve) => api.listener.once("cipher_key", () => resolve(true))),
            new Promise((resolve) => setTimeout(() => resolve(false), 20000)),
        ]);
        if (!cipherReady) {
            log("WARN", "Bo qua dong bo bu: chua co cipher_key");
            return;
        }
        log("INFO", "Dang dong bo bu tin 24h qua tu dien thoai...");
        const { conversations = [], errors = [] } = await api.syncMessages({
            from: Date.now() - 24 * 60 * 60 * 1000,
            onProgress(p) {
                if (p.type === "conversations") log("INFO", `Tim thay ${p.total} hoi thoai de dong bo`);
                else if (p.type === "device_status") log("INFO", "Trang thai dong bo tren dien thoai:", p.status);
            },
        });
        let count = 0;
        for (const conv of conversations) {
            for (const m of conv.messages || []) {
                const mapped = mapIncomingMessage({
                    threadId: conv.threadId,
                    type: conv.type,
                    isSelf: m.isSelf,
                    data: m,
                });
                if (!mapped.threadId || rememberMsgId(mapped.msgId)) continue;
                count += 1;
                await forwardToApp({ type: "message", ...mapped });
            }
        }
        log("INFO", `Dong bo bu xong: ${count} tin moi, ${errors.length} loi`);
    } catch (e) {
        log("WARN", "Dong bo bu that bai (bo qua):", e.message);
    }
}

// ---------------------------------------------------------------- login
// Chi dung cho phien da luu. Khong co phien thi tra ve null va dat trang
// thai needs_qr — luong QR chay rieng qua startQrLogin() (POST /login/qr).
async function ensureLogin() {
    if (api || loginInProgress) return api;
    loginInProgress = true;
    zalo = new Zalo({ logging: true });
    try {
        const creds = loadCredentials();
        if (!creds) {
            state.status = "needs_qr";
            return null;
        }
        log("INFO", "Dang dang nhap lai bang phien da luu...");
        try {
            api = await zalo.login(creds);
        } catch (e) {
            log("WARN", "Phien da luu het han:", e.message);
            try { fs.unlinkSync(CRED_PATH); } catch { /* bo qua */ }
            state.status = "needs_qr";
            api = null;
            return null;
        }
        saveCredentialsFromApi();
        await afterLogin();
        return api;
    } finally {
        loginInProgress = false;
    }
}

// loginQR can callback de lay anh QR + su kien quet. Ham nay boc lai de
// giu code chinh gon: chay loginQR voi callback day du.
async function startQrLogin() {
    if (api || loginInProgress) return;
    loginInProgress = true;
    zalo = new Zalo({ logging: true });
    state.status = "qr_waiting";
    state.qrImage = null;
    state.scannedBy = null;
    try {
        const { LoginQRCallbackEventType } = await import("zca-js").catch(() => ({}));
        // zca-js export enum LoginQRCallbackEventType tu goc; neu import
        // that bai thi dung so thu tu enum: 0=Generated,1=Expired,2=Scanned,
        // 3=Declined,4=GotLoginInfo.
        const EVT = LoginQRCallbackEventType || {
            QRCodeGenerated: 0, QRCodeExpired: 1, QRCodeScanned: 2, QRCodeDeclined: 3, GotLoginInfo: 4,
        };
        api = await zalo.loginQR({}, (event) => {
            if (event.type === EVT.QRCodeGenerated) {
                state.status = "qr_waiting";
                state.qrImage = `data:image/png;base64,${event.data.image}`;
                state.qrAt = new Date().toISOString();
                log("INFO", "Da tao ma QR — quet bang app Zalo tren dien thoai");
            } else if (event.type === EVT.QRCodeExpired) {
                state.status = "qr_expired";
                state.qrImage = null;
                log("WARN", "Ma QR da het han — goi POST /login/qr de tao ma moi");
            } else if (event.type === EVT.QRCodeScanned) {
                state.status = "scanned";
                state.scannedBy = {
                    displayName: event.data.display_name,
                    avatar: event.data.avatar,
                };
                log("INFO", "Da quet QR:", event.data.display_name, "— cho xac nhan tren dien thoai");
            } else if (event.type === EVT.QRCodeDeclined) {
                state.status = "qr_expired";
                state.qrImage = null;
                log("WARN", "Dang nhap QR bi tu choi tren dien thoai");
            } else if (event.type === EVT.GotLoginInfo) {
                try {
                    fs.writeFileSync(CRED_PATH, JSON.stringify(event.data, null, 2), "utf-8");
                    log("INFO", "Da luu phien Zalo vao data/credentials.json");
                } catch (e) {
                    log("WARN", "Khong luu duoc phien:", e.message);
                }
            }
        });
        saveCredentialsFromApi();
        await afterLogin();
    } catch (e) {
        state.status = "error";
        state.lastError = e.message;
        api = null;
        log("ERROR", "Dang nhap QR that bai:", e.message);
        throw e;
    } finally {
        loginInProgress = false;
    }
}

async function afterLogin() {
    state.reconnectAttempts = 0;
    state.lastError = null;
    // getOwnId() tra ctx.uid — cach chac nhat lay uid cua chinh tai khoan.
    let ownId = "";
    try { ownId = api.getOwnId() || ""; } catch { /* bo qua */ }
    try {
        const info = await api.fetchAccountInfo();
        // fetchAccountInfo tra { profile: User } — User co userId/displayName/avatar.
        const p = info?.profile || {};
        state.account = {
            uid: String(ownId || p.userId || p.uid || p.id || ""),
            name: p.displayName || p.zaloName || p.username || info?.displayName || "",
            avatar: p.avatar || "",
        };
        log("INFO", "Da dang nhap Zalo:", state.account.name || state.account.uid);
    } catch (e) {
        log("WARN", "Khong lay duoc thong tin tai khoan:", e.message);
        state.account = { uid: String(ownId || ""), name: "", avatar: "" };
    }
    state.status = "connected";
    startListener();
    // Dong bo bu chay nen, khong chan listener.
    syncCatchUp().catch(() => {});
}

// ------------------------------------------------------------ http server
function json(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(body);
}

function readBody(req) {
    return new Promise((resolve) => {
        let data = "";
        req.on("data", (chunk) => { data += chunk; if (data.length > 1024 * 1024) req.destroy(); });
        req.on("end", () => {
            try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
        });
    });
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = url.pathname;

    try {
        if (req.method === "GET" && p === "/health") {
            return json(res, 200, { ok: true, uptimeSec: Math.round(process.uptime()) });
        }

        if (req.method === "GET" && p === "/status") {
            return json(res, 200, {
                status: state.status,
                account: state.account,
                scannedBy: state.scannedBy,
                qrAvailable: !!state.qrImage,
                qrAt: state.qrAt,
                lastMessageAt: state.lastMessageAt,
                lastError: state.lastError,
                reconnectAttempts: state.reconnectAttempts,
                startedAt: state.startedAt,
            });
        }

        if (req.method === "GET" && p === "/qr") {
            if (!state.qrImage) return json(res, 404, { error: "Chua co ma QR — goi POST /login/qr truoc" });
            const b64 = state.qrImage.replace(/^data:image\/png;base64,/, "");
            const buf = Buffer.from(b64, "base64");
            res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store", "Content-Length": buf.length });
            return res.end(buf);
        }

        if (req.method === "GET" && p === "/qr.json") {
            if (!state.qrImage) return json(res, 404, { error: "Chua co ma QR" });
            return json(res, 200, { image: state.qrImage, at: state.qrAt, status: state.status });
        }

        if (req.method === "POST" && p === "/login/qr") {
            if (api) return json(res, 200, { ok: true, status: state.status, alreadyConnected: true });
            if (loginInProgress) return json(res, 200, { ok: true, status: state.status, inProgress: true });
            // Chay nen, khong cho request doi het qua trinh quet.
            startQrLogin().catch((e) => log("ERROR", "QR login that bai:", e.message));
            return json(res, 202, { ok: true, status: "qr_waiting", note: "Dang tao ma QR, poll GET /status" });
        }

        if (req.method === "POST" && p === "/login/logout") {
            const body = await readBody(req);
            if (body.confirm !== true) return json(res, 400, { error: "Can confirm: true de dang xuat" });
            try { api?.listener?.stop?.(); } catch { /* bo qua */ }
            api = null;
            try { fs.unlinkSync(CRED_PATH); } catch { /* bo qua */ }
            state.status = "needs_qr";
            state.account = null;
            state.qrImage = null;
            return json(res, 200, { ok: true, status: "needs_qr" });
        }

        if (req.method === "POST" && p === "/send") {
            const body = await readBody(req);
            const threadId = String(body.threadId || "");
            const text = String(body.text || "").trim();
            const threadType = body.threadType === "group" ? ThreadType.Group : ThreadType.User;
            if (!api) return json(res, 503, { error: "Sidecar chua ket noi Zalo" });
            if (!threadId || !text) return json(res, 400, { error: "Thieu threadId hoac text" });
            const result = await api.sendMessage({ msg: text }, threadId, threadType);
            log("INFO", `Da gui tin qua Zalo toi ${threadId}:`, text.slice(0, 80));
            return json(res, 200, { ok: true, result: result ? String(result).slice(0, 200) : null });
        }

        if (req.method === "POST" && p === "/sync") {
            if (!api) return json(res, 503, { error: "Sidecar chua ket noi Zalo" });
            syncCatchUp().catch(() => {});
            return json(res, 202, { ok: true, note: "Dang dong bo bu" });
        }

        // Tra ten that + avatar cua cac uid Zalo (dung de doi ten "Khach Zalo (xxxx)").
        // Khong tra so dien thoai.
        if (req.method === "POST" && p === "/lookup") {
            if (!api) return json(res, 503, { error: "Sidecar chua ket noi Zalo" });
            const body = await readBody(req);
            const uids = Array.isArray(body.uids) ? body.uids.map((u) => String(u)).filter(Boolean).slice(0, 50) : [];
            if (uids.length === 0) return json(res, 400, { error: "Thieu uids" });
            try {
                const info = await api.getUserInfo(uids);
                const merged = { ...(info?.unchanged_profiles || {}), ...(info?.changed_profiles || {}) };
                const users = {};
                for (const uid of uids) {
                    const prof = merged[uid] || {};
                    if (prof.displayName || prof.avatar) {
                        users[uid] = { displayName: prof.displayName || "", avatar: prof.avatar || "" };
                    }
                }
                return json(res, 200, { success: true, users });
            } catch (e) {
                return json(res, 500, { error: e.message || "Khong tra duoc thong tin" });
            }
        }

        return json(res, 404, { error: "Khong co endpoint nay" });
    } catch (e) {
        log("ERROR", "Loi HTTP", p, e.message);
        return json(res, 500, { error: e.message });
    }
});

server.listen(PORT, HOST, () => {
    log("INFO", `Zalo sidecar chay tai http://${HOST}:${PORT} — cho app OmniCRM o ${APP_BASE_URL}`);
    // Tu khoi dong: thu phien cu, neu khong co thi cho lenh POST /login/qr.
    const creds = loadCredentials();
    if (creds) {
        ensureLogin().catch((e) => {
            state.status = "needs_qr";
            log("WARN", "Khong tu dang nhap duoc bang phien cu:", e.message);
        });
    } else {
        state.status = "needs_qr";
        log("INFO", "Chua co phien — can quet QR lan dau (POST /login/qr)");
    }
});

process.on("SIGINT", () => {
    shuttingDown = true;
    log("INFO", "Dang tat sidecar...");
    try { api?.listener?.stop?.(); } catch { /* bo qua */ }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000);
});
process.on("SIGTERM", () => {
    shuttingDown = true;
    try { api?.listener?.stop?.(); } catch { /* bo qua */ }
    process.exit(0);
});
