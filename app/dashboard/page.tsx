import Image from "next/image";
import { AuthGuard } from "@/components/auth/auth-guard";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { CornerWidget } from "../../components/public/corner-widget";
import { FloatingNavbar } from "../../components/public/floating-navbar";
import { PeekingCat, SleepingCat } from "@/components/public/cat-decor";
import { getGuildInfo } from "@/lib/guild-info";

export default async function DashboardPage() {
  const guildInfo = await getGuildInfo();

  return (
    <AuthGuard>
      <FloatingNavbar guildInfo={guildInfo} menuLinksToHome />
      <CornerWidget showLanguage={false} hideOnScroll />
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
        <header
          id="top"
          className="glass-panel relative mt-20 rounded-[1.25rem] border border-white/10 py-6 pl-6 pr-16 sm:pr-6 md:px-8"
        >
          <PeekingCat className="absolute -top-[3.4rem] right-[14%] w-20" />

          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Member Console</p>
              <h1 className="mt-2 text-3xl leading-none text-white sm:text-4xl md:text-5xl">Guild Operations Dashboard</h1>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full border border-white/15">
                <Image src="/images/icon.jpg" alt={guildInfo.name} fill className="object-cover" sizes="44px" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-semibold text-white">{guildInfo.name}</p>
                <p className="text-xs text-slate-400">{guildInfo.memberCount} members</p>
              </div>
            </div>
          </div>
        </header>

        <DashboardShell />

        <footer className="flex flex-col items-center gap-1.5 pb-3 pt-4 text-xs font-semibold text-slate-500">
          <SleepingCat className="h-9 w-16 text-[#f28b3c]" />
          เหมียวหลับฝันดี… แล้วเจอกันในสนามรบ
        </footer>
      </main>
    </AuthGuard>
  );
}
