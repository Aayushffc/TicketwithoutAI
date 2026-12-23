"use client";

import React, { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ModeBadge, PageHeader } from "@/components/layout/page-header";
import { SetupTabs } from "@/components/layout/setup-tabs";
import { safeJsonParse } from "@/lib/utils";

interface ProjectConfigRow {
  id: string;
  name: string;
  processTemplate: string | null;
  workItemTypesJson: unknown;
  areaPathsJson: unknown;
  iterationPathsJson: unknown;
  connection: { name: string; mode: string };
  configuration: {
    defaultWorkItemType: string;
    defaultAreaPath: string | null;
    defaultIterationPath: string | null;
    defaultGenerationStrategy: string;
    minQualityScore: number;
    duplicateThreshold: number;
    enforceApprovalBeforeSync: boolean;
    requiredTagsJson: unknown;
  } | null;
}

export default function ProjectConfigurationPage() {
  const [projects, setProjects] = useState<ProjectConfigRow[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function loadProjects() {
    const res = await fetch("/api/projects/config", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setProjects(data.projects ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/projects/config", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setProjects(data.projects ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveProjectConfig(p: ProjectConfigRow) {
    if (!p.configuration) return;
    setSavedMsg(null);
    const res = await fetch("/api/projects/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        azureProjectId: p.id,
        defaultWorkItemType: p.configuration.defaultWorkItemType,
        defaultAreaPath: p.configuration.defaultAreaPath,
        defaultIterationPath: p.configuration.defaultIterationPath,
        defaultGenerationStrategy: p.configuration.defaultGenerationStrategy,
        minQualityScore: Number(p.configuration.minQualityScore),
        duplicateThreshold: Number(p.configuration.duplicateThreshold),
        enforceApprovalBeforeSync: p.configuration.enforceApprovalBeforeSync,
        requiredTags: safeJsonParse<string[]>(p.configuration.requiredTagsJson, []),
      }),
    });
    if (res.ok) {
      setSavedMsg(`Saved configuration for ${p.name}.`);
      await loadProjects();
    }
  }

  function updateLocalConfig(
    projectId: string,
    patch: Partial<NonNullable<ProjectConfigRow["configuration"]>>
  ) {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              configuration: {
                defaultWorkItemType: p.configuration?.defaultWorkItemType ?? "User Story",
                defaultAreaPath: p.configuration?.defaultAreaPath ?? null,
                defaultIterationPath: p.configuration?.defaultIterationPath ?? null,
                defaultGenerationStrategy:
                  p.configuration?.defaultGenerationStrategy ??
                  "EPIC_FEATURE_STORY_TASK_QA",
                minQualityScore: p.configuration?.minQualityScore ?? 75,
                duplicateThreshold: p.configuration?.duplicateThreshold ?? 0.65,
                enforceApprovalBeforeSync:
                  p.configuration?.enforceApprovalBeforeSync ?? true,
                requiredTagsJson: p.configuration?.requiredTagsJson ?? [],
                ...patch,
              },
            }
          : p
      )
    );
  }

  return (
    <div className="space-y-6">
      <SetupTabs />
      <PageHeader
        title="Project Configuration"
        description="Configure process-template-aware defaults, area/iteration paths, quality thresholds, and duplicate detection sensitivity per Azure DevOps project."
      />

      {savedMsg && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="py-3 text-sm text-emerald-800">{savedMsg}</CardContent>
        </Card>
      )}

      <div className="space-y-4">
        {projects.map((p) => {
          const types = safeJsonParse<string[]>(p.workItemTypesJson, [
            "User Story",
            "Product Backlog Item",
            "Task",
            "Bug",
          ]);
          const areas = safeJsonParse<string[]>(p.areaPathsJson, [p.name]);
          const iters = safeJsonParse<string[]>(p.iterationPathsJson, [p.name]);
          const cfg = p.configuration;

          return (
            <Card key={p.id}>
              <CardHeader className="flex flex-row items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle>{p.name}</CardTitle>
                    <ModeBadge mode={p.connection.mode} />
                    <Badge variant="secondary">{p.processTemplate ?? "Default"}</Badge>
                  </div>
                  <CardDescription>{p.connection.name}</CardDescription>
                </div>
                <Button size="sm" onClick={() => saveProjectConfig(p)}>
                  <Save className="h-3.5 w-3.5" /> Save Settings
                </Button>
              </CardHeader>

              <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Default Work Item Type</Label>
                  <NativeSelect
                    value={cfg?.defaultWorkItemType ?? "User Story"}
                    onChange={(e) =>
                      updateLocalConfig(p.id, { defaultWorkItemType: e.target.value })
                    }
                  >
                    {types.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <Label>Default Area Path</Label>
                  <NativeSelect
                    value={cfg?.defaultAreaPath ?? ""}
                    onChange={(e) =>
                      updateLocalConfig(p.id, { defaultAreaPath: e.target.value })
                    }
                  >
                    {areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <Label>Default Iteration Path</Label>
                  <NativeSelect
                    value={cfg?.defaultIterationPath ?? ""}
                    onChange={(e) =>
                      updateLocalConfig(p.id, { defaultIterationPath: e.target.value })
                    }
                  >
                    {iters.map((it) => (
                      <option key={it} value={it}>
                        {it}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <Label>Min Quality Score (0–100)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={cfg?.minQualityScore ?? 75}
                    onChange={(e) =>
                      updateLocalConfig(p.id, {
                        minQualityScore: Number(e.target.value),
                      })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Duplicate Similarity Threshold (0.1–1.0)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0.1}
                    max={1}
                    value={cfg?.duplicateThreshold ?? 0.65}
                    onChange={(e) =>
                      updateLocalConfig(p.id, {
                        duplicateThreshold: Number(e.target.value),
                      })
                    }
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-700">
                      Approval Gate
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Require explicit approval before sync
                    </div>
                  </div>
                  <Switch
                    checked={cfg?.enforceApprovalBeforeSync ?? true}
                    onCheckedChange={(val) =>
                      updateLocalConfig(p.id, { enforceApprovalBeforeSync: val })
                    }
                  />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
