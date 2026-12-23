"use client";

import React, { useEffect, useState } from "react";
import { Plus, RefreshCw, Shield, CheckCircle2, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ModeBadge, PageHeader } from "@/components/layout/page-header";
import { SetupTabs } from "@/components/layout/setup-tabs";
import { formatDate } from "@/lib/utils";

interface ConnectionRow {
  id: string;
  name: string;
  mode: "LIVE_AZURE" | "DEMO_SANDBOX";
  organizationUrl: string;
  organizationName: string;
  status: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
  maskedSecret: string;
  projects: Array<{
    id: string;
    name: string;
    processTemplate: string | null;
  }>;
}

export default function IntegrationsPage() {
  const [connections, setConnections] = useState<ConnectionRow[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"LIVE_AZURE" | "DEMO_SANDBOX">("LIVE_AZURE");
  const [organizationName, setOrganizationName] = useState("");
  const [pat, setPat] = useState("");
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [connectingEnv, setConnectingEnv] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connectFromEnv() {
    setConnectingEnv(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/integrations/connect-env", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to connect from .env");
      setMessage(
        `Connected "${body.organizationName}" from .env and synced ${body.projectCount} project(s).`
      );
      await loadConnections();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect from .env");
    } finally {
      setConnectingEnv(false);
    }
  }

  async function loadConnections() {
    const res = await fetch("/api/integrations", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setConnections(data.connections ?? []);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/integrations", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setConnections(data.connections ?? []);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mode,
        organizationName,
        pat: mode === "LIVE_AZURE" ? pat : undefined,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error || "Failed to add connection");
      return;
    }
    setOpen(false);
    setName("");
    setPat("");
    setMessage(`Connection "${body.connection.name}" saved (${body.connection.status}).`);
    await loadConnections();
  }

  async function syncMetadata(id: string) {
    setSyncingId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/integrations/${id}/sync-metadata`, {
        method: "POST",
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Metadata sync failed");
      setMessage(
        body.mode === "LIVE_AZURE"
          ? `Verified Live Azure DevOps connection and synced ${body.projectCount} project(s).`
          : body.message
      );
      await loadConnections();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <SetupTabs />
      <PageHeader
        title="Azure DevOps Integrations"
        description="Connect directly to Azure DevOps organizations using server-side encrypted Personal Access Tokens. Live Azure connections are strictly separated from Demo Sandbox data."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={connectFromEnv} disabled={connectingEnv}>
              <RefreshCw className={`h-4 w-4 ${connectingEnv ? "animate-spin" : ""}`} />
              Connect from .env
            </Button>
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Connection
            </Button>
          </div>
        }
      />

      {message && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="py-3 text-sm text-emerald-800">{message}</CardContent>
        </Card>
      )}
      {error && (
        <Card className="border-rose-200 bg-rose-50">
          <CardContent className="py-3 text-sm text-rose-800">{error}</CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4">
        {connections.map((conn) => (
          <Card key={conn.id}>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{conn.name}</CardTitle>
                  <ModeBadge mode={conn.mode} />
                  <Badge
                    variant={
                      conn.status === "CONNECTED"
                        ? "success"
                        : conn.status === "ERROR"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {conn.status === "CONNECTED" ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {conn.status}
                  </Badge>
                </div>
                <CardDescription>
                  {conn.organizationUrl} &bull; Secret:{" "}
                  <span className="font-mono">{conn.maskedSecret}</span> &bull; Last
                  verified: {formatDate(conn.lastVerifiedAt)}
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={syncingId === conn.id}
                onClick={() => syncMetadata(conn.id)}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingId === conn.id ? "animate-spin" : ""}`}
                />
                Verify &amp; Sync Projects Metadata
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {conn.lastError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  Last Error: {conn.lastError}
                </div>
              )}
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Connected Projects ({conn.projects.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {conn.projects.length === 0 ? (
                  <span className="text-xs text-slate-400">
                    Click &ldquo;Verify &amp; Sync Projects Metadata&rdquo; to retrieve projects, work item types, area paths, and iterations.
                  </span>
                ) : (
                  conn.projects.map((p) => (
                    <Badge key={p.id} variant="secondary">
                      {p.name} ({p.processTemplate ?? "Default"})
                    </Badge>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Azure DevOps Connection</DialogTitle>
            <DialogDescription>
              Credentials are encrypted server-side with AES-256-GCM and never exposed to browsers.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Connection Display Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Acme Corp Production Azure DevOps"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Integration Mode</Label>
              <NativeSelect
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as "LIVE_AZURE" | "DEMO_SANDBOX")
                }
              >
                <option value="LIVE_AZURE">Live Azure DevOps (REST API)</option>
                <option value="DEMO_SANDBOX">Demo Sandbox (Simulated Local Data)</option>
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label>Organization Name (URL is auto-derived as dev.azure.com/&lt;org&gt;)</Label>
              <Input
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="e.g. MechlinTechno"
                required
              />
            </div>

            {mode === "LIVE_AZURE" && (
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-emerald-600" />
                  Personal Access Token (PAT)
                </Label>
                <Input
                  type="password"
                  value={pat}
                  onChange={(e) => setPat(e.target.value)}
                  placeholder="Requires Work Items (Read & Write) and Project/Team (Read)"
                  required
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Connection</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
