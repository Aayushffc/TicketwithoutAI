"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  UploadCloud,
  RefreshCw,
  Trash2,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { formatDate, safeJsonParse } from "@/lib/utils";

interface ProposedItem {
  id: string;
  tempKey: string;
  workItemType: string;
  title: string;
  description: string;
  acceptanceCriteria: string | null;
  priority: number;
  storyPoints: number | null;
  effort: number | null;
  areaPath: string | null;
  iterationPath: string | null;
  tagsJson: unknown;
  qualityScore: number;
  approvalStatus: string;
  validationIssuesJson: unknown;
  duplicateWarningsJson: unknown;
  azureMapping?: {
    azureWorkItemId: number;
    azureWorkItemUrl: string;
  } | null;
}

interface BatchRecord {
  id: string;
  batchCode: string;
  strategy: string;
  status: string;
  averageQualityScore: number | null;
  createdAt: string;
  requirement: { code: string; title: string };
  azureProject: { id: string; name: string };
  proposedItems: ProposedItem[];
  relationships: Array<{ parentItemId: string; childItemId: string }>;
  syncJobs: Array<{
    id: string;
    status: string;
    succeededItems: number;
    failedItems: number;
    skippedItems: number;
    errorSummary: string | null;
  }>;
}

export default function ApprovalsPage() {
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [activeTicket, setActiveTicket] = useState<{
    batch: BatchRecord;
    item: ProposedItem;
  } | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editAc, setEditAc] = useState("");
  const [editPriority, setEditPriority] = useState(2);
  const [editPoints, setEditPoints] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [banner, setBanner] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadBatches() {
    const res = await fetch("/api/generator/batches", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setBatches(data.batches ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/generator/batches", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setBatches(data.batches ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  function openTicketDetail(batch: BatchRecord, item: ProposedItem) {
    setActiveTicket({ batch, item });
    setEditTitle(item.title);
    setEditDesc(item.description);
    setEditAc(item.acceptanceCriteria ?? "");
    setEditPriority(item.priority);
    setEditPoints(item.storyPoints !== null ? String(item.storyPoints) : "");
  }

  async function saveTicketEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicket) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/generator/batches/${activeTicket.batch.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ITEM",
          itemId: activeTicket.item.id,
          data: {
            title: editTitle,
            description: editDesc,
            acceptanceCriteria: editAc,
            priority: Number(editPriority),
            storyPoints: editPoints ? Number(editPoints) : null,
          },
        }),
      });
      if (res.ok) {
        setActiveTicket(null);
        await loadBatches();
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function removeTicket(batchId: string, itemId: string) {
    await fetch(`/api/generator/batches/${batchId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REMOVE_ITEM", itemId }),
    });
    setActiveTicket(null);
    await loadBatches();
  }

  async function decideBatch(batchId: string, decision: "APPROVED" | "REJECTED") {
    setBusyId(batchId);
    setBanner(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, decision }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Approval failed");
      setBanner(
        decision === "APPROVED"
          ? "Batch approved. Click 'Push to Azure Boards' when ready to create the tickets."
          : "Batch rejected."
      );
      await loadBatches();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Approval error");
    } finally {
      setBusyId(null);
    }
  }

  async function pushToAzure(batchId: string) {
    setBusyId(batchId);
    setBanner(null);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Azure sync failed");
      const j = body.job;
      setBanner(
        `Sync ${j.status}: ${j.succeededItems} created/linked, ${j.skippedItems} already synced, ${j.failedItems} failed.`
      );
      await loadBatches();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Sync error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Approvals & Sync"
        description="Click any proposed ticket to inspect or edit its details, then Approve and Push to Azure Boards."
      />

      {banner && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {banner}
        </div>
      )}

      {batches.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-400">
            No generated ticket batches yet. Go to Generate Tickets to create one.
          </CardContent>
        </Card>
      ) : (
        batches.map((batch) => {
          const isApproved =
            batch.status === "APPROVED" ||
            batch.status === "SYNC_PARTIAL_FAILURE" ||
            batch.status === "SYNCED";

          return (
            <Card key={batch.id}>
              <CardHeader className="flex flex-col gap-3 border-b border-slate-100 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="font-mono">{batch.batchCode}</CardTitle>
                    <Badge
                      variant={
                        batch.status === "SYNCED" || batch.status === "APPROVED"
                          ? "success"
                          : batch.status === "REJECTED"
                          ? "destructive"
                          : "default"
                      }
                    >
                      {batch.status}
                    </Badge>
                    {batch.averageQualityScore !== null && (
                      <Badge variant="outline">
                        Avg {batch.averageQualityScore}/100
                      </Badge>
                    )}
                  </div>
                  <CardDescription className="mt-1">
                    {batch.requirement.code}: {batch.requirement.title} &bull;{" "}
                    {batch.azureProject.name} &bull; {formatDate(batch.createdAt)}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {batch.status === "READY_FOR_REVIEW" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === batch.id}
                        onClick={() => decideBatch(batch.id, "REJECTED")}
                      >
                        <XCircle className="h-4 w-4 text-rose-600" />
                        Reject
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === batch.id}
                        onClick={() => decideBatch(batch.id, "APPROVED")}
                      >
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Approve All ({batch.proposedItems.length})
                      </Button>
                    </>
                  )}
                  {isApproved && batch.status !== "SYNCED" && (
                    <Button
                      size="sm"
                      disabled={busyId === batch.id}
                      onClick={() => pushToAzure(batch.id)}
                    >
                      {batch.status === "SYNC_PARTIAL_FAILURE" ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <UploadCloud className="h-4 w-4" />
                      )}
                      {batch.status === "SYNC_PARTIAL_FAILURE"
                        ? "Retry Failed Sync"
                        : "Push to Azure Boards"}
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="divide-y divide-slate-100 p-0">
                {batch.proposedItems.map((item) => {
                  const parentRel = batch.relationships.find(
                    (r) => r.childItemId === item.id
                  );
                  const parentItem = parentRel
                    ? batch.proposedItems.find((p) => p.id === parentRel.parentItemId)
                    : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openTicketDetail(batch, item)}
                      className="w-full px-6 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="text-[11px]">
                            {item.workItemType}
                          </Badge>
                          <span className="font-medium text-sm text-slate-900 truncate">
                            {item.title}
                          </span>
                          {parentItem && (
                            <span className="text-xs text-slate-400 hidden sm:inline">
                              (under {parentItem.workItemType})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {item.azureMapping && (
                          <Badge variant="success" className="font-mono text-[11px]">
                            Azure #{item.azureMapping.azureWorkItemId}
                          </Badge>
                        )}
                        <Badge
                          variant={item.qualityScore >= 75 ? "success" : "warning"}
                        >
                          {item.qualityScore}/100
                        </Badge>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                          Details <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}

                {batch.syncJobs.length > 0 && (
                  <div className="px-6 py-3 bg-slate-50/60 text-xs text-slate-600">
                    <strong>Sync Status:</strong> {batch.syncJobs[0].status} &bull;{" "}
                    {batch.syncJobs[0].succeededItems} created,{" "}
                    {batch.syncJobs[0].skippedItems} skipped,{" "}
                    {batch.syncJobs[0].failedItems} failed
                    {batch.syncJobs[0].errorSummary && (
                      <div className="mt-1 text-rose-700">
                        {batch.syncJobs[0].errorSummary}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}

      {/* Ticket Details & Edit Modal */}
      <Dialog
        open={Boolean(activeTicket)}
        onOpenChange={(open) => !open && setActiveTicket(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <Badge variant="secondary">{activeTicket?.item.workItemType}</Badge>
              <Badge variant="outline" className="font-mono">
                {activeTicket?.item.tempKey}
              </Badge>
              {activeTicket && (
                <Badge
                  variant={
                    activeTicket.item.qualityScore >= 75 ? "success" : "warning"
                  }
                >
                  Score: {activeTicket.item.qualityScore}/100
                </Badge>
              )}
            </div>
            <DialogTitle>Ticket Details</DialogTitle>
            <DialogDescription>
              {activeTicket?.batch.batchCode} &bull; {activeTicket?.batch.azureProject.name}
            </DialogDescription>
          </DialogHeader>

          {activeTicket && (
            <form onSubmit={saveTicketEdits} className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-slate-400">Area Path</span>
                  <div className="font-medium text-slate-800 truncate">
                    {activeTicket.item.areaPath || "Default"}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Iteration</span>
                  <div className="font-medium text-slate-800 truncate">
                    {activeTicket.item.iterationPath || "Default"}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Tags</span>
                  <div className="font-medium text-slate-800 truncate">
                    {safeJsonParse<string[]>(activeTicket.item.tagsJson, []).join(", ") ||
                      "None"}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Title</Label>
                <Input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  disabled={Boolean(activeTicket.item.azureMapping)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Description</Label>
                <Textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  disabled={Boolean(activeTicket.item.azureMapping)}
                  rows={5}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Acceptance Criteria</Label>
                <Textarea
                  value={editAc}
                  onChange={(e) => setEditAc(e.target.value)}
                  disabled={Boolean(activeTicket.item.azureMapping)}
                  rows={3}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Priority (1–4)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={4}
                    value={editPriority}
                    disabled={Boolean(activeTicket.item.azureMapping)}
                    onChange={(e) => setEditPriority(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Story Points</Label>
                  <Input
                    type="number"
                    value={editPoints}
                    disabled={Boolean(activeTicket.item.azureMapping)}
                    onChange={(e) => setEditPoints(e.target.value)}
                  />
                </div>
              </div>

              {/* Validation Findings inside Ticket Detail */}
              {(() => {
                const issues = safeJsonParse<
                  Array<{ severity: string; message: string }>
                >(activeTicket.item.validationIssuesJson, []);
                const dups = safeJsonParse<
                  Array<{ title: string; similarity: number }>
                >(activeTicket.item.duplicateWarningsJson, []);

                if (issues.length === 0 && dups.length === 0) return null;

                return (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
                    <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Rule Findings &amp; Warnings
                    </div>
                    {issues.map((iss, idx) => (
                      <div key={idx} className="text-amber-800">
                        • [{iss.severity}] {iss.message}
                      </div>
                    ))}
                    {dups.map((d, idx) => (
                      <div key={idx} className="text-amber-800">
                        • Potential duplicate: &ldquo;{d.title}&rdquo; (
                        {Math.round(d.similarity * 100)}%)
                      </div>
                    ))}
                  </div>
                );
              })()}

              <div className="flex items-center justify-between pt-2">
                {!activeTicket.item.azureMapping ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      removeTicket(activeTicket.batch.id, activeTicket.item.id)
                    }
                  >
                    <Trash2 className="h-4 w-4 text-rose-600" />
                    Remove Ticket
                  </Button>
                ) : (
                  <span className="text-xs text-emerald-700 font-medium">
                    Synced as Azure #{activeTicket.item.azureMapping.azureWorkItemId}
                  </span>
                )}

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveTicket(null)}
                  >
                    Close
                  </Button>
                  {!activeTicket.item.azureMapping && (
                    <Button type="submit" disabled={savingEdit}>
                      {savingEdit ? "Saving..." : "Save & Re-validate"}
                    </Button>
                  )}
                </div>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
