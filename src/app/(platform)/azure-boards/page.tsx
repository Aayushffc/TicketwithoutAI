"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw, Search, ChevronLeft, ChevronRight, GitBranch } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ModeBadge, PageHeader } from "@/components/layout/page-header";

interface BoardWorkItem {
  id: number;
  workItemType: string;
  title: string;
  state: string;
  priority: number | null;
  storyPoints: number | null;
  effort: number | null;
  assignedTo: string | null;
  areaPath: string | null;
  iterationPath: string | null;
  tags: string[];
  parentId: number | null;
}

export default function AzureBoardsPage() {
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState("");
  const [workItemType, setWorkItemType] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalIds, setTotalIds] = useState(0);
  const [sourceMode, setSourceMode] = useState("DEMO_SANDBOX");
  const [items, setItems] = useState<BoardWorkItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncingStates, setSyncingStates] = useState(false);
  const [stateNotice, setStateNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function syncMappedStates() {
    setSyncingStates(true);
    setStateNotice(null);
    try {
      const res = await fetch("/api/sync/refresh-states", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ azureProjectId: projectId || undefined }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "State sync failed");
      setStateNotice(`Synchronized live states for ${body.updatedCount} mapped work item(s).`);
      await loadWorkItems(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "State sync error");
    } finally {
      setSyncingStates(false);
    }
  }

  async function loadWorkItems(targetPage = page) {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      projectId,
      page: String(targetPage),
      pageSize: "25",
    });
    if (workItemType) params.set("workItemType", workItemType);
    if (search) params.set("search", search);

    try {
      const res = await fetch(`/api/azure-boards/work-items?${params.toString()}`, {
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to fetch work items");
      setItems(body.items ?? []);
      setTotalIds(body.totalIds ?? 0);
      setSourceMode(body.sourceMode ?? "DEMO_SANDBOX");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading Azure Boards");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/projects/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const projs = data.projects ?? [];
        setProjects(projs);
        if (projs.length > 0 && !projectId) {
          setProjectId(projs[0].id);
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
    const params = new URLSearchParams({
      projectId,
      page: "1",
      pageSize: "25",
    });
    if (workItemType) params.set("workItemType", workItemType);
    if (search) params.set("search", search);

    fetch(`/api/azure-boards/work-items?${params.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Failed to fetch work items");
        return body;
      })
      .then((body) => {
        if (!active) return;
        setItems(body.items ?? []);
        setTotalIds(body.totalIds ?? 0);
        setSourceMode(body.sourceMode ?? "DEMO_SANDBOX");
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Error loading Azure Boards");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, workItemType]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Azure Boards Explorer"
        description="Paginated server-side retrieval of Azure DevOps work items via WIQL and batch APIs."
        actions={
          <div className="flex items-center gap-2">
            <ModeBadge mode={sourceMode} />
            <Button variant="outline" size="sm" onClick={syncMappedStates} disabled={syncingStates}>
              <RefreshCw className={`h-3.5 w-3.5 ${syncingStates ? "animate-spin" : ""}`} />
              Sync Work Item States
            </Button>
            <Button variant="outline" size="sm" onClick={() => loadWorkItems(page)} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        }
      />

      {stateNotice && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="py-3 text-sm text-emerald-800">{stateNotice}</CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-5 flex flex-wrap items-center gap-3">
          <NativeSelect
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setPage(1);
            }}
            className="w-64"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>

          <NativeSelect
            value={workItemType}
            onChange={(e) => {
              setWorkItemType(e.target.value);
              setPage(1);
            }}
            className="w-48"
          >
            <option value="">All Work Item Types</option>
            <option value="Epic">Epic</option>
            <option value="Feature">Feature</option>
            <option value="User Story">User Story</option>
            <option value="Product Backlog Item">Product Backlog Item</option>
            <option value="Task">Task</option>
            <option value="Bug">Bug</option>
            <option value="QA Task">QA Task</option>
          </NativeSelect>

          <div className="flex flex-1 items-center gap-2 min-w-[220px] max-w-sm">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Filter by ID or title..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadWorkItems(1)}
                className="pl-9"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => loadWorkItems(1)}>
              Filter
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-rose-200 bg-rose-50">
          <CardContent className="py-4 text-sm text-rose-700">{error}</CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Estimate</TableHead>
                <TableHead>Assigned To</TableHead>
                <TableHead>Area / Iteration</TableHead>
                <TableHead>Parent</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-10 text-slate-400">
                    {loading ? "Loading work items..." : "No work items matched the current filters."}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs font-semibold text-blue-700">
                      #{item.id}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{item.workItemType}</Badge>
                    </TableCell>
                    <TableCell className="max-w-sm">
                      <div className="font-medium text-slate-900">{item.title}</div>
                      {item.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{item.state}</Badge>
                    </TableCell>
                    <TableCell>{item.priority ? `P${item.priority}` : "—"}</TableCell>
                    <TableCell>{item.storyPoints ?? item.effort ?? "—"}</TableCell>
                    <TableCell className="text-xs">{item.assignedTo ?? "Unassigned"}</TableCell>
                    <TableCell className="text-xs text-slate-500">
                      <div>{item.areaPath ?? "—"}</div>
                      <div className="text-[11px] text-slate-400">{item.iterationPath ?? ""}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {item.parentId ? (
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <GitBranch className="h-3 w-3" /> #{item.parentId}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>
          Showing {items.length} of {totalIds} work item(s)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || loading}
            onClick={() => {
              const p = page - 1;
              setPage(p);
              loadWorkItems(p);
            }}
          >
            <ChevronLeft className="h-4 w-4" /> Prev
          </Button>
          <span>Page {page}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={page * 25 >= totalIds || loading}
            onClick={() => {
              const p = page + 1;
              setPage(p);
              loadWorkItems(p);
            }}
          >
            Next <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
