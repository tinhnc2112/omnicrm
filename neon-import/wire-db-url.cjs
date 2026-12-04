// wire-db-url.cjs — Ghi DATABASE_URL từ file tạm vào .env.local (máy anh).
// CHẠY: node neon-import\wire-db-url.cjs [đường-dẫn-file-tạm]
// Mặc định đọc %TEMP%\database_url.txt (1 dòng = chuỗi kết nối Neon).
// CHỈ in "OK" hoặc lỗi. KHÔNG BAO GIỜ in giá trị DATABASE_URL, độ dài hay
// bất kỳ phần nào của nó. Xóa file tạm sau khi ghi xong.
"use strict";
const fs = require("fs");
const path = require("path");

const tmpFile = process.argv[2] || path.join(process.env.TEMP || "C:\\Users\\tinhn\\AppData\\Local\\Temp", "database_url.txt");
const envPath = path.join("C:\\Users\\tinhn\\Desktop\\FB CRM", ".env.local");

function fail(msg) { console.error("FAIL: " + msg); process.exit(1); }

let raw;
try { raw = fs.readFileSync(tmpFile, "utf8"); } catch (e) { fail("không đọc được file tạm (chưa dán DATABASE_URL vào file?)"); }
const url = raw.trim().split(/\s+/)[0] || "";
if (!url.startsWith("postgres://") && !url.startsWith("postgresql://")) {
  fail("nội dung file tạm không phải chuỗi postgres (phải bắt đầu bằng postgres://)");
}
if (!url.includes("@")) fail("chuỗi kết nối thiếu phần host (không có @)");

let env = "";
try { env = fs.readFileSync(envPath, "utf8"); } catch (e) { fail("không đọc được .env.local"); }
// Xóa mọi dòng DATABASE_URL cũ (giữ nguyên các dòng khác, giữ nguyên CRLF/LF).
const lines = env.split(/\r?\n/).filter((l) => !/^DATABASE_URL\s*=/.test(l));
while (lines.length && lines[lines.length - 1] === "") lines.pop();
lines.push("DATABASE_URL=" + url);
fs.writeFileSync(envPath, lines.join("\r\n") + "\r\n", "utf8");
try { fs.unlinkSync(tmpFile); } catch (e) { /* bỏ qua */ }
console.log("OK: DATABASE_URL đã ghi vào .env.local (scheme postgres, file tạm đã xóa)");
