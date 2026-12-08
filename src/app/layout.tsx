import type { Metadata, Viewport } from "next";
import { JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OmniCRM - Quản lý Bán hàng & Hội thoại Đa Kênh",
  description: "Hệ thống quản lý tin nhắn, đơn hàng và kho bán lẻ đa kênh Facebook chuẩn UI/UX Pro Max",
};

// Viewport cho dien thoai: dung do rong thiet bi, khong phong to mac dinh.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${mono.variable}`}>
      <body className="antialiased min-h-dvh flex flex-col bg-white font-sans text-sm text-[#1D1D1F] selection:bg-[#E8E8ED] selection:text-[#1D1D1F]">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
