import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Bao mat (audit 03/12, M2): header bao mat co ban cho moi response.
  // - X-Frame-Options SAMEORIGIN: chong clickjacking (app khong duoc nhung
  //   vao iframe trang khac); iframe in nhan srcdoc CUNG origin nen van chay.
  // - X-Content-Type-Options nosniff: chong trinh duyet doan sai MIME.
  // - Referrer-Policy: khong ro ri URL noi bo qua referer.
  // Chua them CSP day du (can kiem thu ky vi Next.js dung inline script);
  // lam o dot deploy Vercel.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  webpack: (config) => {
    config.resolve.alias["@"] = path.resolve(__dirname, "src");
    return config;
  },
};

export default nextConfig;
