import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { AppNavbar } from "@/components/layout/AppNavbar";

const manrope = Manrope({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-manrope",
  display: "swap",
});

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
    <html lang="vi" className={manrope.variable}>
      <body className="antialiased min-h-screen flex flex-col bg-zinc-50 font-sans text-zinc-900 selection:bg-zinc-900 selection:text-white">
        <AppNavbar />
        <main className="flex-1 w-full">{children}</main>
      </body>
    </html>
  );
}
