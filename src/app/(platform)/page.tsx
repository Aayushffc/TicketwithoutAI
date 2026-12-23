"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Clock,
  AlertTriangle,
  Gauge,
  RefreshCw,
  Link2,
  CheckCircle2,
  ShieldCheck,
  GitBranch,
  ArrowRight,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";

interface DashboardData {
  kpis: {
    totalRequirements: number;
    pendingApprovals: number;
    validationFailures: number;
    averageQualityScore: number;
  };
  projectStats: Array<{
    id: string;
    name: string;
    processTemplate: string;
    mode: string;
    validationsCount: number;
    avgQualityScore: number | null;
  }>;
}

interface LinkValidationResponse {
  organizationName: string;
  projectName: string;
  workItem: {
    id: number;
    workItemType: string;
    title: string;
    state: string;
  };
  report: {
    qualityScore: number;
    passedCount: number;
    issues: Array<{
      ruleName: string;
      severity: "ERROR" | "WARNING" | "INFO";
      message: string;
      remediationHint?: string;
    }>;
  };
  children: Array<{
    workItem: {
      id: number;
      workItemType: string;
      title: string;
    };
    report: {
      qualityScore: number;
    };
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [syncingEnv, setSyncingEnv] = useState(false);
  const [envNotice, setEnvNotice] = useState<string | null>(null);

  const [linkInput, setLinkInput] = useState("");
  const [validatingLink, setValidatingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkResult, setLinkResult] = useState<LinkValidationResponse | null>(null);

  const [loading, setLoading] = useState(true);

  async function refreshAll() {
    setLoading(true);
    try {
      const [dashRes, envRes] = await Promise.all([
        fetch("/api/dashboard", { cache: "no-store" }),
        fetch("/api/integrations/connect-env", { cache: "no-store" }),
      ]);
      if (dashRes.ok) setData(await dashRes.json());
      if (envRes.ok) {
        const env = await envRes.json();
        setOrgName(env.organizationName ?? null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/dashboard", { cache: "no-store" }),
      fetch("/api/integrations/connect-env", { cache: "no-store" }),
    ])
      .then(async ([dashRes, envRes]) => {
        if (!active) return;
        if (dashRes.ok) setData(await dashRes.json());
        if (envRes.ok) {
          const env = await envRes.json();
          setOrgName(env.organizationName ?? null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function connectEnvOrg() {
    setSyncingEnv(true);
    setEnvNotice(null);
    try {
      const res = await fetch("/api/integrations/connect-env", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Sync failed");
      setEnvNotice(
        `Synced ${body.projectCount} project(s) from ${body.organizationName}.`
      );
      await refreshAll();
    } catch (err) {
      setEnvNotice(err instanceof Error ? err.message : "Failed to sync");
    } finally {
      setSyncingEnv(false);
    }
  }

  async function validateByLink(e: React.FormEvent) {
    e.preventDefault();
    if (!linkInput.trim()) return;
    setValidatingLink(true);
    setLinkError(null);
    setLinkResult(null);
    try {
      const res = await fetch("/api/validation/by-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linkOrId: linkInput.trim(), includeChildren: true }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Validation failed");
      setLinkResult(body);
      await refreshAll();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "Failed to validate link");
    } finally {
      setValidatingLink(false);
    }
  }

  const kpis = data?.kpis;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Dashboard"
        description="Paste any Azure DevOps ticket or feature link to validate it, or generate structured tickets from requirements."
        actions={
          <div className="flex items-center gap-2">
            {orgName && (
              <Button
                variant="outline"
                size="sm"
                onClick={connectEnvOrg}
                disabled={syncingEnv}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingEnv ? "animate-spin" : ""}`} />
                {syncingEnv ? "Syncing..." : `Sync ${orgName}`}
              </Button>
            )}
            <Button asChild size="sm">
              <Link href="/requirements">New Requirement</Link>
            </Button>
          </div>
        }
      />

      {envNotice && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {envNotice}
        </div>
      )}

      {/* Main Action: Validate Any Ticket / Feature by Link */}
      <Card className="border-blue-200/80 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Link2 className="h-5 w-5 text-blue-700" />
            Validate Azure Ticket or Feature by Link
          </CardTitle>
          <CardDescription>
            Paste any work item URL from{" "}
            <span className="font-medium text-slate-700">
              {orgName || "MechlinTechno"}
            </span>{" "}
            (or just an ID like <code>#123</code>) to check formatting, acceptance criteria, estimates, and duplicates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={validateByLink} className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder={`https://dev.azure.com/${orgName || "MechlinTechno"}/Project/_workitems/edit/123  or  #123`}
              className="flex-1 font-mono text-xs h-10"
            />
            <Button type="submit" size="lg" disabled={validatingLink || !linkInput.trim()}>
              <ShieldCheck className="h-4 w-4" />
              {validatingLink ? "Checking..." : "Validate"}
            </Button>
          </form>

          {linkError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {linkError}
            </div>
          )}

          {linkResult && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-blue-700">
                      #{linkResult.workItem.id}
                    </span>
                    <span>&bull;</span>
                    <span>{linkResult.workItem.workItemType}</span>
                    <span>&bull;</span>
                    <span>{linkResult.projectName}</span>
                  </div>
                  <h4 className="mt-1 text-base font-semibold text-slate-900">
                    {linkResult.workItem.title}
                  </h4>
                </div>
                <Badge
                  variant={
                    linkResult.report.qualityScore >= 80
                      ? "success"
                      : linkResult.report.qualityScore >= 60
                      ? "warning"
                      : "destructive"
                  }
                  className="text-sm px-3 py-1"
                >
                  Score: {linkResult.report.qualityScore}/100
                </Badge>
              </div>

              {linkResult.report.issues.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  All {linkResult.report.passedCount} rules passed.
                </div>
              ) : (
                <div className="space-y-2">
                  {linkResult.report.issues.map((iss, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{iss.ruleName}</span>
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
                        <p className="mt-0.5 text-slate-500">Fix: {iss.remediationHint}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {linkResult.children.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <GitBranch className="h-3.5 w-3.5" />
                    Child Items ({linkResult.children.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {linkResult.children.map((ch) => (
                      <div
                        key={ch.workItem.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <span className="truncate pr-2 text-slate-800">
                          <span className="font-mono text-blue-700 mr-1.5">
                            #{ch.workItem.id}
                          </span>
                          {ch.workItem.title}
                        </span>
                        <Badge variant={ch.report.qualityScore >= 75 ? "success" : "warning"}>
                          {ch.report.qualityScore}/100
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Simple 4-Step Guide */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            step: "1. Connect",
            desc: `Uses ${orgName || "MechlinTechno"} PAT from .env. Click Sync above anytime.`,
            href: "/config/integrations",
          },
          {
            step: "2. Validate",
            desc: "Check any ticket by link or scan an entire Azure project.",
            href: "/validation",
          },
          {
            step: "3. Generate",
            desc: "Turn structured requirements into rule-compliant ticket trees.",
            href: "/generator",
          },
          {
            step: "4. Approve & Sync",
            desc: "Review proposals, approve, and create tickets parent-first in Azure.",
            href: "/approvals",
          },
        ].map((item) => (
          <Link
            key={item.step}
            href={item.href}
            className="group rounded-xl border border-slate-200/80 bg-white p-4 transition-colors hover:border-blue-300"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">{item.step}</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-700" />
            </div>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">{item.desc}</p>
          </Link>
        ))}
      </div>

      {/* 4 Clean KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Requirements</p>
              <p className="text-2xl font-semibold text-slate-900">
                {loading ? "—" : kpis?.totalRequirements ?? 0}
              </p>
            </div>
            <FileText className="h-5 w-5 text-blue-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Pending Approvals</p>
              <p className="text-2xl font-semibold text-slate-900">
                {loading ? "—" : kpis?.pendingApprovals ?? 0}
              </p>
            </div>
            <Clock className="h-5 w-5 text-amber-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Validation Failures</p>
              <p className="text-2xl font-semibold text-slate-900">
                {loading ? "—" : kpis?.validationFailures ?? 0}
              </p>
            </div>
            <AlertTriangle className="h-5 w-5 text-rose-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Avg Quality Score</p>
              <p className="text-2xl font-semibold text-slate-900">
                {loading ? "—" : `${kpis?.averageQualityScore ?? 0}/100`}
              </p>
            </div>
            <Gauge className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>
      </div>

      {/* Clean Projects Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Projects</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Process</TableHead>
                <TableHead>Scanned</TableHead>
                <TableHead>Avg Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data || data.projectStats.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-slate-400">
                    No projects synced yet. Click &ldquo;Sync {orgName || "Azure"}&rdquo; above.
                  </TableCell>
                </TableRow>
              ) : (
                data.projectStats.map((proj) => (
                  <TableRow key={proj.id}>
                    <TableCell className="font-medium text-slate-900">{proj.name}</TableCell>
                    <TableCell>
                      <Badge variant={proj.mode === "LIVE_AZURE" ? "success" : "secondary"}>
                        {proj.mode === "LIVE_AZURE" ? "Live Azure" : "Demo Sandbox"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {proj.processTemplate}
                    </TableCell>
                    <TableCell className="text-sm">{proj.validationsCount}</TableCell>
                    <TableCell>
                      {proj.avgQualityScore !== null ? (
                        <Badge
                          variant={
                            proj.avgQualityScore >= 80
                              ? "success"
                              : proj.avgQualityScore >= 60
                              ? "warning"
                              : "destructive"
                          }
                        >
                          {proj.avgQualityScore}/100
                        </Badge>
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
    </div>
  );
}
