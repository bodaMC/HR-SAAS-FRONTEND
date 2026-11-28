import { Avatar } from "@/components/account/avatar";
import type { OrgPerson } from "@/lib/org/types";

export function personPicture(p: Pick<OrgPerson, "id" | "has_picture" | "picture_version">): string | null {
  return p.has_picture ? `/api/organization/employees/${p.id}/picture?v=${p.picture_version ?? 0}` : null;
}

/** Name, picture and job title only (privacy-safe card). */
export function PersonChip({ p, size = 32, sub = true }: { p: OrgPerson; size?: number; sub?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar src={personPicture(p)} name={p.name} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
        {sub ? <span className="block truncate text-xs text-foreground-muted">{[p.job_title, p.department?.name].filter(Boolean).join(" · ")}</span> : null}
      </span>
    </span>
  );
}
