"use client";

import React, { useEffect, useState } from "react";
import {
  Play,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Link2,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { downloadCsv } from "@/lib/export/csv";
import { safeJsonParse } from "@/lib/utils";

interface ValidationIssueRow {
  id: string;
  ruleCode: string;
  ruleName: string;
  category: string;
  severity: "ERROR" | "WARNING" | "INFO";
  field: string | null;
  message: string;
  remediationHint: string | null;
}

interface ValidationResultRow {
  id: string;
  sourceMode: string;
  externalWorkItemId: number | null;
  workItemType: string;
  workItemTitle: string;
  qualityScore: number;
  passedCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  duplicateCount: number;
  duplicateMatchesJson: unknown;
  evaluatedAt: string;
  azureProject: { id: string; name: string };
  issues: ValidationIssueRow[];
}

interface FullTicketDetails {
  id: number;
  workItemType: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  state: string;
  priority: number | null;
  storyPoints: number | null;
  effort: number | null;
  assignedTo: string | null;
  areaPath: string | null;
  iterationPath: string | null;
  tags: string[];
  parentId: number | null;
  webUrl?: string;
}

function cleanHtmlText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/<\/(p|div|h1|h2|h3|h4|li|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function ValidationPage() {
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState("");
  const [filterMode, setFilterMode] = useState<"ALL" | "FAILURES" | "DUPLICATES">("ALL");
  const [results, setResults] = useState<ValidationResultRow[]>([]);
  const [scanning, setScanning] = useState(false);

  // Quick link check inside Validate Tickets
  const [linkInput, setLinkInput] = useState("");
  const [checkingLink, setCheckingLink] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Modal state with full ticket details
  const [selectedResult, setSelectedResult] = useState<ValidationResultRow | null>(null);
  const [ticketDetails, setTicketDetails] = useState<FullTicketDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  async function loadFiltered(targetProject = projectId, mode = filterMode) {
    const params = new URLSearchParams();
    if (targetProject) params.set("projectId", targetProject);
    if (mode === "FAILURES") params.set("onlyFailures", "true");
    if (mode === "DUPLICATES") params.set("onlyDuplicates", "true");
    const res = await fetch(`/api/validation/results?${params.toString()}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setResults(data.results ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/projects/config", { cache: "no-store" }),
      fetch("/api/validation/results", { cache: "no-store" }),
    ]).then(async ([projRes, resList]) => {
      if (!active) return;
      if (projRes.ok) {
        const pd = await projRes.json();
        const projs = pd.projects ?? [];
        setProjects(projs);
        if (projs.length > 0 && !projectId) setProjectId(projs[0].id);
      }
      if (resList.ok) {
        const rd = await resList.json();
        setResults(rd.results ?? []);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    const params = new URLSearchParams({ projectId });
    if (filterMode === "FAILURES") params.set("onlyFailures", "true");
    if (filterMode === "DUPLICATES") params.set("onlyDuplicates", "true");

    fetch(`/api/validation/results?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setResults(data.results ?? []);
      });
    return () => {
      active = false;
    };
  }, [projectId, filterMode]);

  async function runValidationScan() {
    if (!projectId) return;
    setScanning(true);
    setBanner(null);
    try {
      const res = await fetch("/api/validation/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ azureProjectId: projectId, limit: 50 }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Scan failed");
      setBanner(
        `Scanned ${body.scannedCount} work item(s). Average Quality Score: ${body.averageQualityScore}/100.`
      );
      await loadFiltered();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Validation scan error");
    } finally {
      setScanning(false);
    }
  }

  async function handleValidateLink(e: React.FormEvent) {
    e.preventDefault();
    if (!linkInput.trim()) return;
    setCheckingLink(true);
    setBanner(null);
    try {
      const res = await fetch("/api/validation/by-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkOrId: linkInput.trim(), includeChildren: true }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Could not validate link");
      setBanner(
        `Validated #${body.workItem.id} "${body.workItem.title}" — Quality Score: ${body.report.qualityScore}/100.`
      );
      setLinkInput("");
      await loadFiltered();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Link validation error");
    } finally {
      setCheckingLink(false);
    }
  }

  async function openTicketModal(row: ValidationResultRow) {
    setSelectedResult(row);
    setTicketDetails(null);
    if (!row.externalWorkItemId) return;

    setLoadingDetails(true);
    try {
      const res = await fetch(
        `/api/validation/ticket-detail?projectId=${encodeURIComponent(
          row.azureProject.id
        )}&externalId=${row.externalWorkItemId}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const body = await res.json();
        setTicketDetails(body.ticket ?? null);
      }
    } finally {
      setLoadingDetails(false);
    }
  }

  function exportValidationCsv() {
    downloadCsv(
      "ticket-validation-report.csv",
      ["ID", "Project", "Type", "Title", "Score", "Errors", "Warnings", "Duplicates"],
      results.map((r) => [
        r.externalWorkItemId ?? "PROPOSED",
        r.azureProject.name,
        r.workItemType,
        r.workItemTitle,
        r.qualityScore,
        r.errorCount,
        r.warningCount,
        r.duplicateCount,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Validate Tickets"
        description="Click any ticket to view its full Azure Boards details, rule findings, and duplicate warnings."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={exportValidationCsv}
              disabled={results.length === 0}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Button size="sm" onClick={runValidationScan} disabled={scanning || !projectId}>
              <Play className="h-4 w-4" />
              {scanning ? "Scanning..." : "Scan Project"}
            </Button>
          </div>
        }
      />

      {banner && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {banner}
        </div>
      )}

      {/* Clean Single Filter & Quick-Link Bar */}
      <Card>
        <CardContent className="pt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <NativeSelect
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-56"
            >
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>

            <NativeSelect
              value={filterMode}
              onChange={(e) =>
                setFilterMode(e.target.value as "ALL" | "FAILURES" | "DUPLICATES")
              }
              className="w-44"
            >
              <option value="ALL">All Scanned</option>
              <option value="FAILURES">Errors Only</option>
              <option value="DUPLICATES">Duplicates Only</option>
            </NativeSelect>
          </div>

          <form onSubmit={handleValidateLink} className="flex items-center gap-2 flex-1 max-w-md">
            <div className="relative flex-1">
              <Link2 className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="Paste ticket link or #ID..."
                className="pl-9 text-xs"
              />
            </div>
            <Button type="submit" variant="outline" size="sm" disabled={checkingLink}>
              {checkingLink ? "Checking..." : "Check Link"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Clean 5-Column Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ticket</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Quality &amp; Issues</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12 text-slate-400">
                    No validation results yet. Select a project and click &ldquo;Scan Project&rdquo; or paste a ticket link above.
                  </TableCell>
                </TableRow>
              ) : (
                results.map((r) => (
                  <TableRow
                    key={r.id}
                    onClick={() => openTicketModal(r)}
                    className="cursor-pointer"
                  >
                    <TableCell className="max-w-md">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-blue-700 shrink-0">
                          {r.externalWorkItemId ? `#${r.externalWorkItemId}` : "DRAFT"}
                        </span>
                        <span className="font-medium text-slate-900 truncate">
                          {r.workItemTitle}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                      {r.workItemType}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500 whitespace-nowrap">
                      {r.azureProject.name}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Badge
                          variant={
                            r.qualityScore >= 80
                              ? "success"
                              : r.qualityScore >= 60
                              ? "warning"
                              : "destructive"
                          }
                        >
                          {r.qualityScore}/100
                        </Badge>
                        <span className="text-xs text-slate-500">
                          {r.errorCount === 0 && r.warningCount === 0 && r.duplicateCount === 0
                            ? "All checks passed"
                            : [
                                r.errorCount > 0 ? `${r.errorCount} err` : null,
                                r.warningCount > 0 ? `${r.warningCount} warn` : null,
                                r.duplicateCount > 0 ? `${r.duplicateCount} dup` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                        Open <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Full Ticket Details + Validation Findings Modal */}
      <Dialog
        open={Boolean(selectedResult)}
        onOpenChange={(open) => !open && setSelectedResult(null)}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {selectedResult?.externalWorkItemId && (
                <Badge variant="outline" className="font-mono">
                  #{selectedResult.externalWorkItemId}
                </Badge>
              )}
              <Badge variant="secondary">{selectedResult?.workItemType}</Badge>
              {ticketDetails?.state && (
                <Badge variant="outline">{ticketDetails.state}</Badge>
              )}
              {selectedResult && (
                <Badge
                  variant={
                    selectedResult.qualityScore >= 80
                      ? "success"
                      : selectedResult.qualityScore >= 60
                      ? "warning"
                      : "destructive"
                  }
                >
                  Score: {selectedResult.qualityScore}/100
                </Badge>
              )}
            </div>
            <DialogTitle>{selectedResult?.workItemTitle}</DialogTitle>
            <DialogDescription>
              {selectedResult?.azureProject.name} &bull; {selectedResult?.passedCount} rule(s) passed
            </DialogDescription>
          </DialogHeader>

          {selectedResult && (
            <div className="space-y-5">
              {/* Ticket Metadata & Fields */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                {loadingDetails ? (
                  <div className="text-xs text-slate-500">
                    Loading full ticket content from Azure Boards...
                  </div>
                ) : ticketDetails ? (
                  <>
                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-slate-400">Assigned To</div>
                        <div className="font-medium text-slate-800">
                          {ticketDetails.assignedTo || "Unassigned"}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Priority</div>
                        <div className="font-medium text-slate-800">
                          {ticketDetails.priority ? `P${ticketDetails.priority}` : "Not set"}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Estimate</div>
                        <div className="font-medium text-slate-800">
                          {ticketDetails.storyPoints ?? ticketDetails.effort ?? "Missing"}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Iteration</div>
                        <div className="font-medium text-slate-800 truncate">
                          {ticketDetails.iterationPath || "Not set"}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-600">Description</div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 whitespace-pre-wrap max-h-40 overflow-y-auto">
                        {cleanHtmlText(ticketDetails.description) || "— Empty —"}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-600">
                        Acceptance Criteria
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 whitespace-pre-wrap max-h-36 overflow-y-auto">
                        {cleanHtmlText(ticketDetails.acceptanceCriteria) || "— Empty —"}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        {ticketDetails.tags.length > 0 ? (
                          ticketDetails.tags.map((t) => (
                            <Badge key={t} variant="secondary" className="text-[11px]">
                              {t}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">No tags</span>
                        )}
                      </div>
                      {ticketDetails.webUrl && (
                        <a
                          href={ticketDetails.webUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                        >
                          Open in Azure Boards <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-slate-500">
                    Ticket body not available for this entry.
                  </div>
                )}
              </div>

              {/* Validation Findings */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Validation Findings ({selectedResult.issues.length})
                </h4>
                {selectedResult.issues.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    All applicable rules passed.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedResult.issues.map((iss) => (
                      <div
                        key={iss.id}
                        className="rounded-lg border border-slate-200 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {iss.ruleName}
                          </span>
                          <Badge
                            variant={
                              iss.severity === "ERROR"
                                ? "destructive"
                                : iss.severity === "WARNING"
                                ? "warning"
                                : "secondary"
                            }
                          >
                            {iss.severity}
                          </Badge>
                        </div>
                        <p className="mt-1 text-slate-700">{iss.message}</p>
                        {iss.remediationHint && (
                          <p className="mt-0.5 text-slate-500">
                            Fix: {iss.remediationHint}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Potential Duplicates */}
              {selectedResult.duplicateCount > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    Potential Duplicates (Advisory Only)
                  </h4>
                  <div className="space-y-2">
                    {safeJsonParse<
                      Array<{
                        externalId?: number;
                        title: string;
                        similarity: number;
                      }>
                    >(selectedResult.duplicateMatchesJson, []).map((dup, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-900">
                          {dup.externalId ? `#${dup.externalId} ` : ""}
                          {dup.title}
                        </span>
                        <Badge variant="warning">
                          {Math.round(dup.similarity * 100)}% match
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
