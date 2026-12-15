"use client";

import { useEffect, useState } from "react";
import { CalendarCheck2, Megaphone, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { ProfileCard } from "@/components/dashboard/profile-card";
import { CommandAnnouncementPanel } from "@/components/dashboard/command-announcement-panel";
import { TeamBuilder } from "@/components/dashboard/team-builder";
import { WarRegistration } from "@/components/dashboard/war-registration";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { getAccessToken } from "@/lib/client-auth";
import { cn } from "@/lib/utils";
import type { UserRole, UserStatus } from "@/lib/types";

interface DashboardProfile {
  role: UserRole;
  status: UserStatus;
}

interface QuickLink {
  id: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  show: boolean;
}

function useActiveSection(ids: string[]) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const key = ids.join("|");

  useEffect(() => {
    const elements = key
      .split("|")
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => Boolean(element));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -55% 0px" },
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [key]);

  return activeId;
}

function scrollToSection(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  history.replaceState(null, "", `#${id}`);
}

export function DashboardShell() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const token = await getAccessToken();
        if (!token) {
          setProfileError("Please login first");
          return;
        }

        const data = await apiFetch<DashboardProfile>("/api/profile/me", { token });
        setProfile(data);
      } catch (error) {
        setProfileError(error instanceof Error ? error.message : "Failed to load profile");
      } finally {
        setIsLoadingProfile(false);
      }
    };

    void loadProfile();
  }, []);

  const isSuperAdmin = profile?.role === "SUPER_ADMIN";
  const isActive = profile?.status === "ACTIVE";
  const canUseCommandAnnouncements =
    profile?.role === "COMMAND" || profile?.role === "ADMIN" || isSuperAdmin;

  const quickLinks = ([
    { id: "section-command", label: "Command", shortLabel: "Command", icon: Megaphone, show: canUseCommandAnnouncements },
    { id: "section-profile", label: "Profile", shortLabel: "Profile", icon: UserRound, show: true },
    { id: "section-registration", label: "ลงทะเบียนวอ", shortLabel: "ลงทะเบียน", icon: CalendarCheck2, show: isActive },
    { id: "section-teams", label: "จัดทีม", shortLabel: "จัดทีม", icon: UsersRound, show: isActive },
  ] satisfies QuickLink[]).filter((link) => link.show);

  const activeId = useActiveSection(quickLinks.map((link) => link.id)) ?? quickLinks[0]?.id;

  return (
    <div className="grid gap-4 lg:grid-cols-[4.25rem_minmax(0,1fr)]">
      <aside className="relative z-30 hidden lg:block">
        <nav
          aria-label="Dashboard sections"
          className="glass-panel sticky top-28 flex flex-col items-center gap-2 rounded-full border border-white/10 px-2 py-4"
        >
          {quickLinks.map((link) => {
            const Icon = link.icon;
            const isCurrent = activeId === link.id;
            return (
              <a
                key={link.id}
                href={`#${link.id}`}
                onClick={(event) => scrollToSection(event, link.id)}
                aria-current={isCurrent ? "true" : undefined}
                className={cn(
                  "group relative flex h-11 w-11 items-center justify-center rounded-full transition",
                  isCurrent ? "chrome" : "text-slate-400 hover:bg-white/[0.07] hover:text-white",
                )}
              >
                <Icon className="h-[1.15rem] w-[1.15rem]" strokeWidth={1.8} />
                <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] whitespace-nowrap rounded-full border border-white/10 bg-[#141415]/95 px-3 py-1 text-xs font-semibold text-slate-100 opacity-0 shadow-lg backdrop-blur transition group-hover:opacity-100">
                  {link.label}
                </span>
              </a>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col gap-6">
        {quickLinks.length > 1 ? (
          <nav
            aria-label="Dashboard sections"
            className="glass-panel sticky top-24 z-20 grid auto-cols-fr grid-flow-col gap-1 rounded-full border border-white/10 p-1 lg:hidden"
          >
            {quickLinks.map((link) => {
              const Icon = link.icon;
              const isCurrent = activeId === link.id;
              return (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  onClick={(event) => scrollToSection(event, link.id)}
                  aria-current={isCurrent ? "true" : undefined}
                  className={cn(
                    "inline-flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-semibold transition",
                    isCurrent ? "chrome" : "text-slate-400 hover:text-white",
                  )}
                >
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                  <span className="truncate sm:hidden">{link.shortLabel}</span>
                  <span className="hidden truncate sm:inline">{link.label}</span>
                </a>
              );
            })}
          </nav>
        ) : null}

        {profileError ? (
          <p className="rounded-2xl border border-rose-400/25 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">{profileError}</p>
        ) : null}

        {!isLoadingProfile && profile && !isActive ? (
          <div className="glass-panel flex items-center gap-3 rounded-2xl border border-white/10 px-5 py-4">
            <span className="h-2 w-2 shrink-0 rounded-full bg-slate-400" />
            <p className="text-sm text-slate-300">
              <span className="font-semibold text-white">Pending approval</span>
              <span className="text-slate-400"> · แก้ไขโปรไฟล์ได้เลย ฟีเจอร์อื่นจะเปิดหลังแอดมินอนุมัติ</span>
            </p>
          </div>
        ) : null}

        {canUseCommandAnnouncements ? (
          <div id="section-command" className="scroll-mt-28">
            <CommandAnnouncementPanel />
          </div>
        ) : null}

        <div className="grid items-start gap-6 xl:grid-cols-12">
          <div id="section-profile" className={cn("min-w-0 scroll-mt-28", isActive ? "xl:col-span-5" : "xl:col-span-12")}>
            <ProfileCard />
          </div>

          {isActive ? (
            <div id="section-registration" className="min-w-0 scroll-mt-28 xl:col-span-7">
              <WarRegistration canManageAll={Boolean(isSuperAdmin)} />
            </div>
          ) : null}
        </div>

        {isLoadingProfile ? (
          <div className="grid gap-6 xl:grid-cols-12">
            <Skeleton className="h-56 w-full rounded-[1.25rem] xl:col-span-5" />
            <Skeleton className="h-56 w-full rounded-[1.25rem] xl:col-span-7" />
          </div>
        ) : null}

        {isActive ? (
          <div id="section-teams" className="scroll-mt-28">
            <TeamBuilder canDrag={Boolean(isSuperAdmin)} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
