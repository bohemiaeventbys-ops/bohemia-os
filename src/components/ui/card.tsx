import { cn } from "@/lib/cn";
import type { ReactNode } from "react";
import type { Tone } from "@/lib/labels";
import { toneTile } from "./badge";

export function Card({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return <div id={id} className={cn("card", className)}>{children}</div>;
}
/** Bandeau de titre coloré : on voit tout de suite où commence chaque carte */
const HEAD: Record<Tone, string> = {
  neutral: "bg-mist-50 border-mist-200", sand: "bg-rose-50 border-rose-200", sage: "bg-sage-50 border-sage-200", clay: "bg-clay-50 border-clay-200",
  ochre: "bg-ochre-50 border-ochre-200", mist: "bg-mist-50 border-mist-200", rose: "bg-rose-50 border-rose-200", plum: "bg-plum-50 border-plum-200",
  teal: "bg-teal-50 border-teal-200", ink: "bg-plum-50 border-plum-200",
};
export function CardHeader({ title, subtitle, action, icon, tone }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; tone?: Tone }) {
  return (
    <div data-card-head className={cn("flex flex-wrap items-center justify-between gap-3 rounded-t-[0.95rem] border-b-2 px-5 py-4", HEAD[tone ?? "neutral"])}>
      <div className="flex min-w-[min(100%,14rem)] flex-1 items-center gap-3">
        {icon && <span className={cn("tile h-9 w-9 [&_svg]:h-[18px] [&_svg]:w-[18px]", toneTile[tone ?? "neutral"])}>{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-base font-bold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}
