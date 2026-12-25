import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  compress: true,
  productionBrowserSourceMaps: false,
  experimental: {
    optimizePackageImports: ["lucide-react"],
    // Giu cache router phia trinh duyet cho tab vua mo: chuyen qua lai
    // giua cac tab khong tai lai vo trang moi lan bam (du lieu van
    // tu lam moi qua store/API rieng cua tung trang).
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // Bao mat (audit 03/12, M2): header bao mat co ban cho moi response.
  // - X-Frame-Options SAMEORIGIN: chong clickjacking (app khong duoc nhung
  //   vao iframe trang khac); iframe in nhan srcdoc CUNG origin nen van chay.
  // - X-Content-Type-Options nosniff: chong trinh duyet doan sai MIME.
  // - Referrer-Policy: khong ro ri URL noi bo qua referer.
  // - Content-Security-Policy (dot Vercel 04/12, M2 day du): chan tai
  //   nguyen tu origin la, chan object/embed, chan nhung app vao iframe
  //   trang khac. Next.js dev can 'unsafe-inline' (script/style inline cua
  //   Next) va 'unsafe-eval' (webpack HMR) nen van giu 2 gia tri nay;
  //   gia tri CSP nam o gioi han nguon + object-src 'none' + frame-ancestors.
  //   Iframe in nhan dung sandbox allow-same-origin + allow-modals:
  //   script trong mau nhan khong chay, contentWindow.print() van dung duoc.
  //   Anh dai dien fbcdn can
  //   img-src https:, video can media-src https:/blob:.
  //   Luu y: header nay ap cho ca /api/* (chi la header, khong chan API).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              process.env.NODE_ENV === "production"
                ? "script-src 'self' 'unsafe-inline'"
                : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https: blob:",
              "font-src 'self' data:",
              "connect-src 'self' https://graph.facebook.com https://*.facebook.com wss:",
              "media-src 'self' https: blob: data:",
              "frame-src 'self'",
              "worker-src 'self' blob:",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'self'",
            ].join("; "),
          },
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
