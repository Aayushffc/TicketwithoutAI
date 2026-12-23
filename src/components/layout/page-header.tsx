import React from "react";
import { Badge } from "@/components/ui/badge";

export function ModeBadge({ mode }: { mode: string }) {
  if (mode === "LIVE_AZURE") {
    return (
      <Badge variant="success" className="font-mono text-[11px]">
        LIVE AZURE DEVOPS
      </Badge>
    );
  }
  return (
    <Badge variant="warning" className="font-mono text-[11px]">
      DEMO SANDBOX DATA
    </Badge>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {title}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}
