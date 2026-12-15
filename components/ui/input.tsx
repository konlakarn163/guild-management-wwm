import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-9 w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2 text-sm text-slate-100 shadow-[inset_0_1px_2px_rgba(0,0,0,0.5)] transition-[color,box-shadow,border-color] outline-none placeholder:text-slate-500 focus-visible:border-white/35 focus-visible:ring-[3px] focus-visible:ring-white/10 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
