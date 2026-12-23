"use client";

import React, { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { formatDate } from "@/lib/utils";

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorEmail: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [entityType, setEntityType] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [selected, setSelected] = useState<AuditRow | null>(null);

  async function loadLogs() {
    const params = new URLSearchParams();
    if (entityType) params.set("entityType", entityType);
    if (actionFilter) params.set("action", actionFilter);
    const res = await fetch(`/api/audit-logs?${params.toString()}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setLogs(data.logs ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (entityType) params.set("entityType", entityType);
    if (actionFilter) params.set("action", actionFilter);
    fetch(`/api/audit-logs?${params.toString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setLogs(data.logs ?? []);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity & Audit Logs"
        description="Immutable operational log with before/after JSON change history across requirements, rules, templates, approvals, and Azure sync jobs."
      />

      <Card>
        <CardContent className="pt-5 flex flex-wrap items-center gap-3">
          <NativeSelect
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="w-56"
          >
            <option value="">All Entity Types</option>
            <option value="Requirement">Requirement</option>
            <option value="ValidationRule">ValidationRule</option>
            <option value="TicketTemplate">TicketTemplate</option>
            <option value="GenerationBatch">GenerationBatch</option>
            <option value="Approval">Approval</option>
            <option value="SynchronizationJob">SynchronizationJob</option>
            <option value="AzureConnection">AzureConnection</option>
          </NativeSelect>
          <Input
            placeholder="Filter by action (e.g. UPDATED, SYNC)..."
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadLogs()}
            className="max-w-xs"
          />
          <Button variant="outline" size="sm" onClick={loadLogs}>
            Filter
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>Summary</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead className="text-right">Diff</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-slate-400">
                    No audit log entries matched.
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-slate-500 whitespace-nowrap">
                      {formatDate(log.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs font-medium">{log.entityType}</TableCell>
                    <TableCell className="text-sm">{log.summary}</TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {log.actorEmail ?? "System"}
                    </TableCell>
                    <TableCell className="text-right">
                      {Boolean(log.beforeJson || log.afterJson) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelected(log)}
                        >
                          <Eye className="h-3.5 w-3.5" /> Before / After
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              Change Diff — {selected?.action} ({selected?.entityType})
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
            <div>
              <div className="font-semibold text-slate-600 mb-1">Before</div>
              <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 overflow-auto max-h-80">
                {selected?.beforeJson
                  ? JSON.stringify(selected.beforeJson, null, 2)
                  : "— (New record)"}
              </pre>
            </div>
            <div>
              <div className="font-semibold text-slate-600 mb-1">After</div>
              <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 overflow-auto max-h-80">
                {selected?.afterJson
                  ? JSON.stringify(selected.afterJson, null, 2)
                  : "— (Deleted)"}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
