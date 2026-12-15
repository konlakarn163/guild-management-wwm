import { cn } from "@/lib/utils";
import { PawPrint } from "@/components/public/cat-decor";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

interface SectionCardProps extends ComponentPropsWithoutRef<"section"> {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  cat?: boolean;
}

export function SectionCard({ title, subtitle, action, children, className, cat = false, ...props }: SectionCardProps) {
  return (
    <section
      {...props}
      className={cn(
        "scroll-mt-24 rounded-[1.25rem] border border-white/10 glass-panel p-4 text-slate-100 transition-transform duration-200 sm:p-5 lg:p-7",
        cat && "relative",
        className,
      )}
    >
      {cat ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[1.25rem]">
          <PawPrint className="absolute -bottom-5 -right-3 h-20 w-20 -rotate-12 text-amber-200/[0.035]" />
        </div>
      ) : null}
      <header className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-white/[0.07] pb-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2.5 text-[1.75rem] leading-none tracking-wide text-white">
            {cat ? (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full chrome">
                <PawPrint className="h-3.5 w-3.5" />
              </span>
            ) : null}
            {title}
          </h3>
          {subtitle ? <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-400">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
