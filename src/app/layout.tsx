import type { Metadata } from "next";
import "./globals.css";
import { AppNavbar } from "@/components/layout/AppNavbar";

export const metadata: Metadata = {
  title: "OmniCRM & POS - Quản lý Bán hàng & Hội thoại Đa Kênh",
  description: "Giải pháp kết hợp Pancake.vn và Poscake cho Facebook Fanpage và Zalo OA",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="antialiased min-h-screen flex flex-col bg-slate-50">
        <AppNavbar />
        <main className="flex-1 w-full">{children}</main>
      </body>
    </html>
  );
}
