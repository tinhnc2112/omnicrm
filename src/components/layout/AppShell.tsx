"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const AppNavbar = dynamic(
  () => import("@/components/layout/AppNavbar").then((m) => m.AppNavbar),
  { ssr: false }
);
const MobileTabBar = dynamic(
  () => import("@/components/layout/MobileTabBar").then((m) => m.MobileTabBar),
  { ssr: false }
);

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/login") {
    return <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-x-hidden">{children}</main>;
  }
  return (
    <>
      <AppNavbar />
      <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-x-hidden">{children}</main>
      <MobileTabBar />
    </>
  );
}
