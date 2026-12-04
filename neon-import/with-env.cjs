// with-env.cjs — Chạy một lệnh với biến môi trường nạp từ .env.local (máy anh).
// CHẠY (từ thư mục gốc app): node neon-import\with-env.cjs <lệnh...>
// Ví dụ: node neon-import\with-env.cjs node_modules\.bin\prisma.cmd db push --schema=neon-import\schema.prisma
// Nạp KEY=VALUE từ .env.local vào process.env (không in giá trị nào ra),
// kiểm tra DATABASE_URL có mặt rồi mới chạy lệnh con. Stdio của lệnh con
// được nối thẳng (prisma/import không in DATABASE_URL ra log).
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const envPath = path.join("C:\\Users\\tinhn\\Desktop\\FB CRM", ".env.local");
let text = "";
try { text = fs.readFileSync(envPath, "utf8"); } catch (e) {
  console.error("FAIL: không đọc được .env.local");
  process.exit(1);
}
for (const line of text.split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim();
}
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.startsWith("postgres")) {
  console.error("FAIL: .env.local chưa có DATABASE_URL (chạy wire-db-url.cjs trước)");
  process.exit(1);
}
const args = process.argv.slice(2);
if (args.length === 0) { console.error("FAIL: thiếu lệnh cần chạy"); process.exit(1); }
const r = spawnSync(args[0], args.slice(1), { stdio: "inherit", shell: true, env: process.env });
process.exit(r.status === null ? 1 : r.status);
