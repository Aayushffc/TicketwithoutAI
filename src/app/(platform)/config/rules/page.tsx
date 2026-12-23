"use client";

import React, { useEffect, useState } from "react";
import { Plus, Pencil, Shield } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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
import { safeJsonParse } from "@/lib/utils";

interface RuleRow {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  handlerKey: string;
  azureProjectId: string | null;
  applicableWorkItemTypesJson: unknown;
  enabled: boolean;
  severity: "ERROR" | "WARNING" | "INFO";
  weight: number;
  parametersJson: unknown;
  version: number;
  azureProject: { id: string; name: string } | null;
}

export default function ValidationRulesPage() {
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [handlers, setHandlers] = useState<string[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RuleRow | null>(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("REQUIRED_FIELD");
  const [handlerKey, setHandlerKey] = useState("REQUIRED_FIELDS");
  const [azureProjectId, setAzureProjectId] = useState("");
  const [workItemTypesText, setWorkItemTypesText] = useState("*");
  const [severity, setSeverity] = useState<"ERROR" | "WARNING" | "INFO">("ERROR");
  const [weight, setWeight] = useState(10);
  const [parametersText, setParametersText] = useState("{}");

  async function loadAll() {
    const [rRes, pRes] = await Promise.all([
      fetch("/api/rules", { cache: "no-store" }),
      fetch("/api/projects/config", { cache: "no-store" }),
    ]);
    if (rRes.ok) {
      const rd = await rRes.json();
      setRules(rd.rules ?? []);
      setHandlers(rd.registeredHandlers ?? []);
    }
    if (pRes.ok) {
      const pd = await pRes.json();
      setProjects(pd.projects ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/rules", { cache: "no-store" }),
      fetch("/api/projects/config", { cache: "no-store" }),
    ]).then(async ([rRes, pRes]) => {
      if (!active) return;
      if (rRes.ok) {
        const rd = await rRes.json();
        setRules(rd.rules ?? []);
        setHandlers(rd.registeredHandlers ?? []);
      }
      if (pRes.ok) {
        const pd = await pRes.json();
        setProjects(pd.projects ?? []);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function toggleEnabled(rule: RuleRow, enabled: boolean) {
    await fetch(`/api/rules/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    await loadAll();
  }

  function openNew() {
    setEditing(null);
    setCode("");
    setName("");
    setDescription("");
    setCategory("REQUIRED_FIELD");
    setHandlerKey(handlers[0] ?? "REQUIRED_FIELDS");
    setAzureProjectId("");
    setWorkItemTypesText("*");
    setSeverity("ERROR");
    setWeight(10);
    setParametersText('{"fields": ["title", "description"]}');
    setOpen(true);
  }

  function openEdit(r: RuleRow) {
    setEditing(r);
    setCode(r.code);
    setName(r.name);
    setDescription(r.description);
    setCategory(r.category);
    setHandlerKey(r.handlerKey);
    setAzureProjectId(r.azureProjectId ?? "");
    setWorkItemTypesText(
      safeJsonParse<string[]>(r.applicableWorkItemTypesJson, ["*"]).join(", ")
    );
    setSeverity(r.severity);
    setWeight(r.weight);
    setParametersText(JSON.stringify(r.parametersJson ?? {}, null, 2));
    setOpen(true);
  }

  async function saveRule(e: React.FormEvent) {
    e.preventDefault();
    const applicableWorkItemTypes = workItemTypesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parameters = safeJsonParse<Record<string, unknown>>(parametersText, {});

    if (editing) {
      await fetch(`/api/rules/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          handlerKey,
          azureProjectId: azureProjectId || null,
          applicableWorkItemTypes,
          severity,
          weight: Number(weight),
          parameters,
        }),
      });
    } else {
      await fetch("/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          name,
          description,
          category,
          handlerKey,
          azureProjectId: azureProjectId || null,
          applicableWorkItemTypes,
          severity,
          weight: Number(weight),
          parameters,
        }),
      });
    }
    setOpen(false);
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Validation Rules Engine"
        description="Configure deterministic engineering rules backed strictly by registered TypeScript validators—never executing arbitrary code from the database."
        actions={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> New Validation Rule
          </Button>
        }
      />

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Enabled</TableHead>
                <TableHead>Rule</TableHead>
                <TableHead>Registered Handler</TableHead>
                <TableHead>Project Scope</TableHead>
                <TableHead>Work Item Types</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Weight</TableHead>
                <TableHead className="text-right">Edit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Switch
                      checked={r.enabled}
                      onCheckedChange={(v) => toggleEnabled(r, v)}
                    />
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <div className="font-medium text-slate-900">{r.name}</div>
                    <div className="text-xs text-slate-500">{r.description}</div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {r.code} (v{r.version})
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      <Shield className="h-3 w-3 text-emerald-600" />
                      {r.handlerKey}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {r.azureProject?.name ?? "Global (All Projects)"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {safeJsonParse<string[]>(r.applicableWorkItemTypesJson, ["*"]).join(
                      ", "
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        r.severity === "ERROR"
                          ? "destructive"
                          : r.severity === "WARNING"
                          ? "warning"
                          : "secondary"
                      }
                    >
                      {r.severity}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">-{r.weight}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(r)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit Rule ${editing.code}` : "Create Validation Rule"}
            </DialogTitle>
            <DialogDescription>
              Bind rule parameters to a registered TypeScript validation implementation.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveRule} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Rule Code</Label>
                <Input
                  value={code}
                  disabled={Boolean(editing)}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="RULE_CUSTOM_CHECK"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Registered TS Handler</Label>
                <NativeSelect
                  value={handlerKey}
                  onChange={(e) => setHandlerKey(e.target.value)}
                >
                  {handlers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Rule Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <NativeSelect
                  value={category}
                  disabled={Boolean(editing)}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="REQUIRED_FIELD">Required Field</option>
                  <option value="TITLE_FORMAT">Title Format</option>
                  <option value="DESCRIPTION_FORMAT">Description Format</option>
                  <option value="ACCEPTANCE_CRITERIA">Acceptance Criteria</option>
                  <option value="ESTIMATION">Estimation</option>
                  <option value="PRIORITY">Priority</option>
                  <option value="HIERARCHY">Hierarchy</option>
                  <option value="DUPLICATE_DETECTION">Duplicate Detection</option>
                  <option value="TAGS">Tags</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label>Severity</Label>
                <NativeSelect
                  value={severity}
                  onChange={(e) =>
                    setSeverity(e.target.value as "ERROR" | "WARNING" | "INFO")
                  }
                >
                  <option value="ERROR">Error</option>
                  <option value="WARNING">Warning</option>
                  <option value="INFO">Information</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label>Score Weight</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={weight}
                  onChange={(e) => setWeight(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Applicable Project</Label>
                <NativeSelect
                  value={azureProjectId}
                  onChange={(e) => setAzureProjectId(e.target.value)}
                >
                  <option value="">Global (All Projects)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label>Work Item Types (comma separated or *)</Label>
                <Input
                  value={workItemTypesText}
                  onChange={(e) => setWorkItemTypesText(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Configurable Parameters (JSON)</Label>
              <Textarea
                value={parametersText}
                onChange={(e) => setParametersText(e.target.value)}
                className="font-mono text-xs"
                rows={4}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Rule</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
