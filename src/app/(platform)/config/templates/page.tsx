"use client";

import React, { useEffect, useState } from "react";
import { Plus, Pencil, History } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { safeJsonParse } from "@/lib/utils";

interface TemplateRow {
  id: string;
  name: string;
  workItemType: string;
  titleStructure: string;
  descriptionStructure: string;
  acceptanceCriteriaFormat: string;
  defaultPriority: number;
  estimationRequired: boolean;
  estimationField: string;
  defaultTagsJson: unknown;
  version: number;
  isActive: boolean;
  azureProject: { id: string; name: string } | null;
}

const WORK_ITEM_TYPES = [
  "Epic",
  "Feature",
  "User Story",
  "Product Backlog Item",
  "Task",
  "Bug",
  "QA Task",
  "Technical Debt",
  "Enhancement",
];

export default function TicketTemplatesPage() {
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateRow | null>(null);
  const [name, setName] = useState("");
  const [workItemType, setWorkItemType] = useState("User Story");
  const [titleStructure, setTitleStructure] = useState("{{title}}");
  const [descriptionStructure, setDescriptionStructure] = useState(
    "## Summary\n{{description}}\n\n## Expected Behaviour\n{{expectedBehaviour}}"
  );
  const [acFormat, setAcFormat] = useState("GIVEN_WHEN_THEN");
  const [defaultPriority, setDefaultPriority] = useState(2);
  const [estimationRequired, setEstimationRequired] = useState(true);
  const [defaultTagsText, setDefaultTagsText] = useState("eng-ops");

  async function loadTemplates() {
    const res = await fetch("/api/templates", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setTemplates(data.templates ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/templates", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setTemplates(data.templates ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  function openNew() {
    setEditing(null);
    setName("");
    setWorkItemType("User Story");
    setTitleStructure("{{title}}");
    setDescriptionStructure(
      "## Summary\n{{description}}\n\n## Expected Behaviour\n{{expectedBehaviour}}"
    );
    setAcFormat("GIVEN_WHEN_THEN");
    setDefaultPriority(2);
    setEstimationRequired(true);
    setDefaultTagsText("eng-ops");
    setOpen(true);
  }

  function openEdit(t: TemplateRow) {
    setEditing(t);
    setName(t.name);
    setWorkItemType(t.workItemType);
    setTitleStructure(t.titleStructure);
    setDescriptionStructure(t.descriptionStructure);
    setAcFormat(t.acceptanceCriteriaFormat);
    setDefaultPriority(t.defaultPriority);
    setEstimationRequired(t.estimationRequired);
    setDefaultTagsText(safeJsonParse<string[]>(t.defaultTagsJson, []).join(", "));
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const tags = defaultTagsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (editing) {
      await fetch(`/api/templates/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          titleStructure,
          descriptionStructure,
          acceptanceCriteriaFormat: acFormat,
          defaultPriority: Number(defaultPriority),
          estimationRequired,
          defaultTags: tags,
        }),
      });
    } else {
      await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          workItemType,
          titleStructure,
          descriptionStructure,
          acceptanceCriteriaFormat: acFormat,
          defaultPriority: Number(defaultPriority),
          estimationRequired,
          defaultTags: tags,
        }),
      });
    }
    setOpen(false);
    await loadTemplates();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ticket Templates"
        description="Versioned deterministic templates across Epic, Feature, User Story, PBI, Task, Bug, QA Task, Technical Debt, and Enhancement."
        actions={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> New Template
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col justify-between">
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Badge variant="secondary" className="mb-1.5">
                    {t.workItemType}
                  </Badge>
                  <CardTitle>{t.name}</CardTitle>
                </div>
                <Badge variant="outline" className="font-mono">
                  <History className="h-3 w-3" /> v{t.version}
                </Badge>
              </div>
              <CardDescription className="font-mono text-xs pt-1">
                Title: {t.titleStructure}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  <strong>AC Format:</strong> {t.acceptanceCriteriaFormat}
                </div>
                <div>
                  <strong>Default Priority:</strong> P{t.defaultPriority} &bull;{" "}
                  <strong>Estimation:</strong>{" "}
                  {t.estimationRequired ? `Required (${t.estimationField})` : "Optional"}
                </div>
              </div>
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => openEdit(t)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit (Creates v{t.version + 1})
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit Template (v${editing.version} → v${editing.version + 1})` : "Create Ticket Template"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Template Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Work Item Type</Label>
                <NativeSelect
                  value={workItemType}
                  disabled={Boolean(editing)}
                  onChange={(e) => setWorkItemType(e.target.value)}
                >
                  {WORK_ITEM_TYPES.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Title Structure (Placeholders: {"{{title}}"}, {"{{requirementCode}}"})</Label>
              <Input
                value={titleStructure}
                onChange={(e) => setTitleStructure(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Description Structure</Label>
              <Textarea
                value={descriptionStructure}
                onChange={(e) => setDescriptionStructure(e.target.value)}
                rows={5}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Acceptance Criteria Format</Label>
                <NativeSelect value={acFormat} onChange={(e) => setAcFormat(e.target.value)}>
                  <option value="GIVEN_WHEN_THEN">Given / When / Then</option>
                  <option value="NUMBERED">Numbered Steps</option>
                  <option value="CHECKLIST">Markdown Checklist</option>
                  <option value="CUSTOM">Custom</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label>Default Tags (comma separated)</Label>
                <Input
                  value={defaultTagsText}
                  onChange={(e) => setDefaultTagsText(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
              <span className="text-sm font-medium text-slate-700">
                Require Estimation Before Approval
              </span>
              <Switch
                checked={estimationRequired}
                onCheckedChange={setEstimationRequired}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Template Version</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
