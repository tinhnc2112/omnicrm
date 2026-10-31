import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { AppNavbar } from "@/components/layout/AppNavbar";

const inter = Inter({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OmniCRM & POS - Quản lý Bán hàng & Hội thoại Đa Kênh",
  description: "Hệ thống quản lý tin nhắn, đơn hàng và kho bán lẻ đa kênh Facebook chuẩn UI/UX Pro Max",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${inter.variable} ${mono.variable}`}>
      <body className="antialiased min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900 selection:bg-blue-600 selection:text-white">
        <AppNavbar />
        <main className="flex-1 w-full">{children}</main>
      </body>
    </html>
  );
}
