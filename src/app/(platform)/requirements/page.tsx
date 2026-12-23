"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Trash2, Workflow, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
import { formatDate } from "@/lib/utils";

const reqFormSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters"),
  description: z.string().min(10, "Description must be at least 10 characters"),
  azureProjectId: z.string().min(1, "Select an Azure project"),
  requirementType: z.string().min(1, "Requirement type is required"),
  businessObjective: z.string().min(5, "Business objective is required"),
  expectedBehaviour: z.string().min(5, "Expected behaviour is required"),
  scope: z.string().min(5, "Scope is required"),
  outOfScope: z.string().optional(),
  priority: z.number().int().min(1).max(4),
  targetRelease: z.string().optional(),
  additionalNotes: z.string().optional(),
});

type ReqFormValues = z.infer<typeof reqFormSchema>;

interface RequirementRow {
  id: string;
  code: string;
  title: string;
  description: string;
  azureProjectId: string;
  requirementType: string;
  businessObjective: string;
  expectedBehaviour: string;
  scope: string;
  outOfScope: string | null;
  priority: number;
  targetRelease: string | null;
  additionalNotes: string | null;
  status: string;
  updatedAt: string;
  azureProject: { id: string; name: string };
  createdBy: { name: string | null; email: string };
}

interface ProjectWithConfig {
  id: string;
  name: string;
  processTemplate?: string | null;
  configuration?: {
    defaultWorkItemType: string;
    minQualityScore: number;
  } | null;
}

export default function RequirementsPage() {
  const [requirements, setRequirements] = useState<RequirementRow[]>([]);
  const [projects, setProjects] = useState<ProjectWithConfig[]>([]);
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<ReqFormValues>({
    resolver: zodResolver(reqFormSchema),
    defaultValues: {
      title: "",
      description: "",
      azureProjectId: "",
      requirementType: "Functional",
      businessObjective: "",
      expectedBehaviour: "",
      scope: "",
      outOfScope: "",
      priority: 2,
      targetRelease: "",
      additionalNotes: "",
    },
  });

  const watchedProjectId = useWatch({
    control: form.control,
    name: "azureProjectId",
  });

  async function loadAll(currentSearch = search) {
    const params = new URLSearchParams();
    if (currentSearch) params.set("search", currentSearch);

    const [reqRes, projRes] = await Promise.all([
      fetch(`/api/requirements?${params.toString()}`, { cache: "no-store" }),
      fetch("/api/projects/config", { cache: "no-store" }),
    ]);

    if (reqRes.ok) {
      const data = await reqRes.json();
      setRequirements(data.requirements ?? []);
    }
    if (projRes.ok) {
      const pdata = await projRes.json();
      const projs = pdata.projects ?? [];
      setProjects(projs);
      if (projs.length > 0 && !form.getValues("azureProjectId")) {
        form.setValue("azureProjectId", projs[0].id);
      }
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/requirements", { cache: "no-store" }),
      fetch("/api/projects/config", { cache: "no-store" }),
    ]).then(async ([reqRes, projRes]) => {
      if (!active) return;
      if (reqRes.ok) {
        const data = await reqRes.json();
        setRequirements(data.requirements ?? []);
      }
      if (projRes.ok) {
        const pdata = await projRes.json();
        const projs = pdata.projects ?? [];
        setProjects(projs);
        if (projs.length > 0 && !form.getValues("azureProjectId")) {
          form.setValue("azureProjectId", projs[0].id);
        }
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openNewModal() {
    setEditingId(null);
    setSubmitError(null);
    form.reset({
      title: "",
      description: "",
      azureProjectId: projects[0]?.id ?? "",
      requirementType: "Functional",
      businessObjective: "",
      expectedBehaviour: "",
      scope: "",
      outOfScope: "",
      priority: 2,
      targetRelease: "",
      additionalNotes: "",
    });
    setFormOpen(true);
  }

  function openEditModal(req: RequirementRow) {
    setEditingId(req.id);
    setSubmitError(null);
    form.reset({
      title: req.title,
      description: req.description,
      azureProjectId: req.azureProjectId,
      requirementType: req.requirementType,
      businessObjective: req.businessObjective,
      expectedBehaviour: req.expectedBehaviour,
      scope: req.scope,
      outOfScope: req.outOfScope ?? "",
      priority: req.priority,
      targetRelease: req.targetRelease ?? "",
      additionalNotes: req.additionalNotes ?? "",
    });
    setFormOpen(true);
  }

  async function onSubmit(values: ReqFormValues) {
    setSubmitError(null);
    const url = editingId ? `/api/requirements/${editingId}` : "/api/requirements";
    const method = editingId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setSubmitError(body.error || "Failed to save requirement.");
      return;
    }

    setFormOpen(false);
    await loadAll();
  }

  async function deleteRequirement(id: string) {
    await fetch(`/api/requirements/${id}`, { method: "DELETE" });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Requirements"
        description="Submit structured engineering requirements, then generate rule-checked Azure tickets from them."
        actions={
          <Button onClick={openNewModal}>
            <Plus className="h-4 w-4" />
            New Requirement
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-5 flex items-center gap-2 max-w-md">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search requirements..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadAll()}
              className="pl-9"
            />
          </div>
          <Button variant="outline" size="sm" onClick={() => loadAll()}>
            Search
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Requirement</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requirements.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-10 text-slate-400">
                    No requirements yet. Click &ldquo;New Requirement&rdquo; to create one.
                  </TableCell>
                </TableRow>
              ) : (
                requirements.map((req) => (
                  <TableRow key={req.id}>
                    <TableCell className="max-w-md">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-blue-700 shrink-0">
                          {req.code}
                        </span>
                        <span className="font-medium text-slate-900 truncate">
                          {req.title}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {req.requirementType} &bull; By {req.createdBy?.name || req.createdBy?.email}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs font-medium text-slate-700">
                      {req.azureProject.name}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          req.priority === 1
                            ? "destructive"
                            : req.priority === 2
                            ? "warning"
                            : "secondary"
                        }
                      >
                        P{req.priority}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-500 whitespace-nowrap">
                      {formatDate(req.updatedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(req)}
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteRequirement(req.id)}
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-slate-400 hover:text-rose-600" />
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/generator?requirementId=${req.id}`}>
                            <Workflow className="h-3.5 w-3.5" />
                            Generate
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create / Edit Requirement Modal (No Status Dropdown) */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Edit Requirement" : "New Requirement"}
            </DialogTitle>
            <DialogDescription>
              Fill in structured details used directly by ticket templates.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-1.5">
                <Label>Requirement Title *</Label>
                <Input {...form.register("title")} placeholder="e.g. Enforce Webhook Signature Validation" />
                {form.formState.errors.title && (
                  <p className="text-xs text-rose-600">{form.formState.errors.title.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Azure Project *</Label>
                <NativeSelect {...form.register("azureProjectId")}>
                  <option value="">Select project...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
                {(() => {
                  const sel = projects.find((p) => p.id === watchedProjectId);
                  if (!sel?.configuration) return null;
                  return (
                    <p className="text-[11px] text-slate-500">
                      {sel.processTemplate ?? "Default"} &bull; Default{" "}
                      {sel.configuration.defaultWorkItemType}
                    </p>
                  );
                })()}
              </div>

              <div className="space-y-1.5">
                <Label>Requirement Type *</Label>
                <NativeSelect {...form.register("requirementType")}>
                  <option value="Functional">Functional</option>
                  <option value="Non-Functional">Non-Functional</option>
                  <option value="Security / Platform">Security / Platform</option>
                  <option value="Compliance">Compliance</option>
                  <option value="Enhancement">Enhancement</option>
                  <option value="Bug Fix">Bug Fix</option>
                </NativeSelect>
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <Label>Description *</Label>
                <Textarea
                  {...form.register("description")}
                  placeholder="Detailed engineering specification..."
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <Label>Business Objective *</Label>
                <Textarea
                  {...form.register("businessObjective")}
                  placeholder="Why is this required?"
                  className="min-h-[68px]"
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <Label>Expected Behaviour *</Label>
                <Textarea
                  {...form.register("expectedBehaviour")}
                  placeholder="Expected system behaviour..."
                  className="min-h-[68px]"
                />
              </div>

              <div className="space-y-1.5">
                <Label>In Scope *</Label>
                <Textarea {...form.register("scope")} className="min-h-[72px]" />
              </div>

              <div className="space-y-1.5">
                <Label>Out of Scope</Label>
                <Textarea {...form.register("outOfScope")} className="min-h-[72px]" />
              </div>

              <div className="space-y-1.5">
                <Label>Priority</Label>
                <NativeSelect {...form.register("priority", { valueAsNumber: true })}>
                  <option value={1}>1 — Critical</option>
                  <option value={2}>2 — High</option>
                  <option value={3}>3 — Medium</option>
                  <option value={4}>4 — Low</option>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label>Target Release</Label>
                <Input {...form.register("targetRelease")} placeholder="e.g. 2026.12-R2" />
              </div>
            </div>

            {submitError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {submitError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting
                  ? "Saving..."
                  : editingId
                  ? "Save Changes"
                  : "Create Requirement"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
