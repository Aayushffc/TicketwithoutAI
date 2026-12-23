"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Plus,
  Trash2,
  Workflow,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { PageHeader } from "@/components/layout/page-header";
import { safeJsonParse } from "@/lib/utils";

interface RequirementOption {
  id: string;
  code: string;
  title: string;
  azureProjectId: string;
  azureProject: { id: string; name: string };
  structuredDataJson?: unknown;
}

interface ProposedPreviewItem {
  tempKey: string;
  workItemType: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  priority: number;
  storyPoints: number | null;
  effort: number | null;
  parentTempKey: string | null;
  qualityScore: number;
  validationIssues: Array<{ severity: string; message: string }>;
}

interface TaskInputRow {
  workItemType: "Task" | "QA Task";
  title: string;
}

const STRATEGIES = [
  {
    id: "EPIC_FEATURE_STORY_TASK_QA",
    label: "Full Tree",
    hint: "Epic → Feature → Story → Tasks",
  },
  {
    id: "STORY_TASK_QA",
    label: "Story + Tasks",
    hint: "User Story → Task & QA",
  },
  {
    id: "SINGLE_ITEM",
    label: "Single Ticket",
    hint: "One work item only",
  },
] as const;

const STORY_POINTS = [1, 2, 3, 5, 8, 13];

export default function TicketGeneratorPage() {
  const router = useRouter();
  const [requirements, setRequirements] = useState<RequirementOption[]>([]);
  const [selectedReqId, setSelectedReqId] = useState("");
  const [strategy, setStrategy] = useState<string>("STORY_TASK_QA");
  const [singleWorkItemType, setSingleWorkItemType] = useState("User Story");
  const [storyPoints, setStoryPoints] = useState<number>(5);
  const [acRowsText, setAcRowsText] = useState(
    "Given an authorized user, When the action runs, Then the expected outcome is saved and logged."
  );
  const [tasks, setTasks] = useState<TaskInputRow[]>([
    { workItemType: "Task", title: "Implement backend logic and API endpoint" },
    { workItemType: "QA Task", title: "Verify edge cases and regression tests" },
  ]);

  const [missingInputs, setMissingInputs] = useState<
    Array<{ key: string; workItemType: string; message: string }>
  >([]);
  const [previewItems, setPreviewItems] = useState<ProposedPreviewItem[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [averageScore, setAverageScore] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/requirements", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        const list = (d.requirements ?? []) as RequirementOption[];
        setRequirements(list);
        if (list.length > 0) {
          setSelectedReqId(list[0].id);
          applyStructuredDefaults(list[0]);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function applyStructuredDefaults(req: RequirementOption) {
    const structured = safeJsonParse<{
      acceptanceCriteria?: string[];
      storyPoints?: number;
      tasks?: Array<{ workItemType: string; title: string }>;
    }>(req.structuredDataJson, {});
    if (structured.acceptanceCriteria?.length) {
      setAcRowsText(structured.acceptanceCriteria.join("\n"));
    }
    if (structured.storyPoints) {
      setStoryPoints(structured.storyPoints);
    }
    if (structured.tasks?.length) {
      setTasks(
        structured.tasks.map((t) => ({
          workItemType: t.workItemType === "QA Task" ? "QA Task" : "Task",
          title: t.title,
        }))
      );
    }
  }

  function buildPayload(previewOnly: boolean) {
    const acRows = acRowsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      requirementId: selectedReqId,
      strategy,
      singleWorkItemType,
      explicitEstimates: { storyPoints },
      explicitAcceptanceCriteria: acRows,
      explicitTasks:
        strategy === "SINGLE_ITEM"
          ? []
          : tasks
              .filter((t) => t.title.trim().length > 0)
              .map((t) => ({ workItemType: t.workItemType, title: t.title.trim() })),
      previewOnly,
    };
  }

  async function runPreview() {
    if (!selectedReqId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/generator/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(true)),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to generate preview");
      setMissingInputs(body.missingInputs ?? []);
      setPreviewItems(body.plan?.items ?? []);
      setAverageScore(body.plan?.averageQualityScore ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview error");
    } finally {
      setSubmitting(false);
    }
  }

  async function createAndSend() {
    if (!selectedReqId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/generator/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(false)),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to create tickets");
      if (body.missingInputs?.length > 0) {
        setMissingInputs(body.missingInputs);
        setPreviewItems(body.plan?.items ?? []);
        return;
      }
      router.push("/approvals");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Generate Tickets"
        description="Pick a requirement, choose your ticket structure, and preview rule-checked tickets before sending them for approval."
      />

      {/* Step 1: Requirement & Structure */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">1. Choose Requirement &amp; Structure</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label>Requirement</Label>
            {requirements.length === 0 ? (
              <div className="flex items-center justify-between rounded-lg border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-500">
                <span>No requirements found yet.</span>
                <Button asChild size="sm" variant="outline">
                  <Link href="/requirements">Create Requirement</Link>
                </Button>
              </div>
            ) : (
              <NativeSelect
                value={selectedReqId}
                onChange={(e) => {
                  setSelectedReqId(e.target.value);
                  const found = requirements.find((r) => r.id === e.target.value);
                  if (found) applyStructuredDefaults(found);
                }}
              >
                {requirements.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.title} ({r.azureProject.name})
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>

          <div className="space-y-2">
            <Label>Ticket Structure</Label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {STRATEGIES.map((s) => {
                const active = strategy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStrategy(s.id)}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      active
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900">{s.label}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{s.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {strategy === "SINGLE_ITEM" && (
            <div className="space-y-1.5 max-w-xs">
              <Label>Ticket Type</Label>
              <NativeSelect
                value={singleWorkItemType}
                onChange={(e) => setSingleWorkItemType(e.target.value)}
              >
                <option value="User Story">User Story</option>
                <option value="Product Backlog Item">Product Backlog Item</option>
                <option value="Feature">Feature</option>
                <option value="Epic">Epic</option>
                <option value="Bug">Bug</option>
                <option value="Task">Task</option>
              </NativeSelect>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Explicit Acceptance Criteria, Estimate & Tasks */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">2. Fill Required Ticket Details</CardTitle>
          <CardDescription>
            Nothing is guessed by AI—estimates, acceptance criteria, and tasks come directly from your input.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label>Story Points</Label>
            <div className="flex flex-wrap gap-2">
              {STORY_POINTS.map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setStoryPoints(pt)}
                  className={`h-9 w-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                    storyPoints === pt
                      ? "border-blue-600 bg-blue-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {pt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Acceptance Criteria (one per line, Given / When / Then)</Label>
            <Textarea
              value={acRowsText}
              onChange={(e) => setAcRowsText(e.target.value)}
              rows={3}
              placeholder="Given ..., When ..., Then ..."
            />
          </div>

          {strategy !== "SINGLE_ITEM" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Tasks to Create</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setTasks([...tasks, { workItemType: "Task", title: "" }])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Task
                </Button>
              </div>
              <div className="space-y-2">
                {tasks.map((task, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <NativeSelect
                      value={task.workItemType}
                      onChange={(e) => {
                        const next = [...tasks];
                        next[idx].workItemType = e.target.value as "Task" | "QA Task";
                        setTasks(next);
                      }}
                      className="w-28 shrink-0"
                    >
                      <option value="Task">Task</option>
                      <option value="QA Task">QA Task</option>
                    </NativeSelect>
                    <Input
                      value={task.title}
                      onChange={(e) => {
                        const next = [...tasks];
                        next[idx].title = e.target.value;
                        setTasks(next);
                      }}
                      placeholder="Task title..."
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setTasks(tasks.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4 text-slate-400 hover:text-rose-600" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={runPreview}
              disabled={submitting || !selectedReqId}
            >
              <Eye className="h-4 w-4" />
              {submitting ? "Generating..." : "Preview Tickets"}
            </Button>
            <Button
              type="button"
              onClick={createAndSend}
              disabled={submitting || !selectedReqId}
            >
              <Workflow className="h-4 w-4" />
              Generate &amp; Send to Approvals
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {missingInputs.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/70">
          <CardContent className="py-4 space-y-1 text-xs text-amber-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="h-4 w-4" /> Please fill in missing inputs:
            </div>
            {missingInputs.map((m) => (
              <div key={m.key}>
                <strong>{m.workItemType}:</strong> {m.message}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Step 3: Clean Preview List */}
      {previewItems.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">
                Preview ({previewItems.length} Tickets)
              </CardTitle>
              <CardDescription>
                Click any ticket to inspect its rendered description and acceptance criteria.
              </CardDescription>
            </div>
            {averageScore !== null && (
              <Badge variant={averageScore >= 75 ? "success" : "warning"}>
                Avg Score {averageScore}/100
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-2.5">
            {previewItems.map((item) => {
              const isExpanded = Boolean(expandedKeys[item.tempKey]);
              return (
                <div
                  key={item.tempKey}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedKeys({ ...expandedKeys, [item.tempKey]: !isExpanded })
                    }
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Badge variant="secondary" className="shrink-0">
                        {item.workItemType}
                      </Badge>
                      <span className="font-medium text-sm text-slate-900 truncate">
                        {item.title}
                      </span>
                      {item.parentTempKey && (
                        <span className="text-xs text-slate-400 shrink-0 hidden sm:inline">
                          under {item.parentTempKey}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant={item.qualityScore >= 75 ? "success" : "warning"}>
                        {item.qualityScore}/100
                      </Badge>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3 space-y-2.5 text-xs">
                      <pre className="whitespace-pre-wrap font-sans text-slate-700">
                        {item.description}
                      </pre>
                      {item.acceptanceCriteria && (
                        <div>
                          <div className="font-semibold text-slate-700 mb-1">
                            Acceptance Criteria
                          </div>
                          <pre className="whitespace-pre-wrap font-sans text-slate-600">
                            {item.acceptanceCriteria}
                          </pre>
                        </div>
                      )}
                      {item.validationIssues.length === 0 ? (
                        <div className="flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Passed all validation rules
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {item.validationIssues.map((iss, idx) => (
                            <div key={idx} className="text-amber-800">
                              • [{iss.severity}] {iss.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
