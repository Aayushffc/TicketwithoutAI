"use client";

import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/export/csv";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

interface ReportsPayload {
  projectBreakdown: Array<{
    projectId: string;
    projectName: string;
    scannedCount: number;
    avgScore: number;
    missingAc: number;
    missingEstimation: number;
    duplicates: number;
  }>;
  issuesByCategory: Array<{
    category: string;
    severity: string;
    count: number;
  }>;
  missingAcItems: Array<{
    id: string;
    externalWorkItemId: number | null;
    workItemTitle: string;
    workItemType: string;
    qualityScore: number;
    azureProject: { name: string };
  }>;
  missingEstimationItems: Array<{
    id: string;
    externalWorkItemId: number | null;
    workItemTitle: string;
    workItemType: string;
    qualityScore: number;
    azureProject: { name: string };
  }>;
  duplicateItems: Array<{
    id: string;
    externalWorkItemId: number | null;
    workItemTitle: string;
    duplicateCount: number;
    azureProject: { name: string };
  }>;
  syncJobs: Array<{
    id: string;
    status: string;
    sourceMode: string;
    totalItems: number;
    succeededItems: number;
    failedItems: number;
    skippedItems: number;
    startedAt: string;
    azureProject: { name: string };
  }>;
  approvals: Array<{
    id: string;
    decision: string;
    createdAt: string;
    batch: { batchCode: string; strategy: string };
    reviewer: { name: string | null; email: string };
  }>;
}

export default function ReportsPage() {
  const [data, setData] = useState<ReportsPayload | null>(null);

  useEffect(() => {
    fetch("/api/reports", { cache: "no-store" })
      .then((r) => r.json())
      .then(setData);
  }, []);

  function exportSummaryCsv() {
    if (!data) return;
    downloadCsv(
      "engops-project-quality-report.csv",
      [
        "Project",
        "Scanned Items",
        "Average Quality Score",
        "Missing Acceptance Criteria",
        "Missing Estimation",
        "Duplicate Warnings",
      ],
      data.projectBreakdown.map((p) => [
        p.projectName,
        p.scannedCount,
        p.avgScore,
        p.missingAc,
        p.missingEstimation,
        p.duplicates,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        description="Deterministic ticket quality trends, missing acceptance criteria & estimation reports, duplicate findings, synchronization metrics, and approval history."
        actions={
          <Button
            variant="outline"
            onClick={exportSummaryCsv}
            disabled={!data || data.projectBreakdown.length === 0}
          >
            <Download className="h-4 w-4" /> Export Project Report (CSV)
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Project-Wise Average Quality Score</CardTitle>
            <CardDescription>Aggregated deterministic scores (0–100)</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {data && data.projectBreakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.projectBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="projectName" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="avgScore" name="Avg Quality Score" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                No validation data available yet.
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rule Violations by Category</CardTitle>
            <CardDescription>Distribution of deterministic rule findings</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {data && data.issuesByCategory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.issuesByCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Findings" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                No rule findings recorded yet.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="projects">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="projects">Project Validation</TabsTrigger>
          <TabsTrigger value="missing-ac">
            Missing Acceptance Criteria ({data?.missingAcItems.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="missing-est">
            Missing Estimation ({data?.missingEstimationItems.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="duplicates">
            Duplicates ({data?.duplicateItems.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="sync">Synchronization ({data?.syncJobs.length ?? 0})</TabsTrigger>
          <TabsTrigger value="approvals">Approval History ({data?.approvals.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="projects">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Items Scanned</TableHead>
                    <TableHead>Avg Quality Score</TableHead>
                    <TableHead>Missing AC</TableHead>
                    <TableHead>Missing Estimation</TableHead>
                    <TableHead>Duplicate Warnings</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.projectBreakdown.map((p) => (
                    <TableRow key={p.projectId}>
                      <TableCell className="font-medium">{p.projectName}</TableCell>
                      <TableCell>{p.scannedCount}</TableCell>
                      <TableCell>
                        <Badge variant={p.avgScore >= 75 ? "success" : "warning"}>
                          {p.avgScore}/100
                        </Badge>
                      </TableCell>
                      <TableCell>{p.missingAc}</TableCell>
                      <TableCell>{p.missingEstimation}</TableCell>
                      <TableCell>{p.duplicates}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="missing-ac">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Work Item</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.missingAcItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.externalWorkItemId ? `#${item.externalWorkItemId} ` : ""}
                        {item.workItemTitle}
                      </TableCell>
                      <TableCell>{item.azureProject.name}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{item.workItemType}</Badge>
                      </TableCell>
                      <TableCell>{item.qualityScore}/100</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="missing-est">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Work Item</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Score</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.missingEstimationItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.externalWorkItemId ? `#${item.externalWorkItemId} ` : ""}
                        {item.workItemTitle}
                      </TableCell>
                      <TableCell>{item.azureProject.name}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{item.workItemType}</Badge>
                      </TableCell>
                      <TableCell>{item.qualityScore}/100</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="duplicates">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Work Item</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Matches</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.duplicateItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.externalWorkItemId ? `#${item.externalWorkItemId} ` : ""}
                        {item.workItemTitle}
                      </TableCell>
                      <TableCell>{item.azureProject.name}</TableCell>
                      <TableCell>
                        <Badge variant="warning">{item.duplicateCount} similar item(s)</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sync">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Succeeded / Skipped / Failed</TableHead>
                    <TableHead>Started</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.syncJobs.map((j) => (
                    <TableRow key={j.id}>
                      <TableCell className="font-medium">{j.azureProject.name}</TableCell>
                      <TableCell>{j.sourceMode}</TableCell>
                      <TableCell>
                        <Badge variant={j.status === "COMPLETED" ? "success" : "warning"}>
                          {j.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {j.succeededItems} / {j.skippedItems} / {j.failedItems}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {formatDate(j.startedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="approvals">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Batch</TableHead>
                    <TableHead>Decision</TableHead>
                    <TableHead>Reviewer</TableHead>
                    <TableHead>Strategy</TableHead>
                    <TableHead>Timestamp</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.approvals.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-mono text-xs">{a.batch.batchCode}</TableCell>
                      <TableCell>
                        <Badge variant={a.decision === "APPROVED" ? "success" : "warning"}>
                          {a.decision}
                        </Badge>
                      </TableCell>
                      <TableCell>{a.reviewer.name || a.reviewer.email}</TableCell>
                      <TableCell className="text-xs">{a.batch.strategy}</TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {formatDate(a.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
