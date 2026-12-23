import {
  AzureClassificationNode,
  AzureFieldMeta,
  AzureJsonPatchOperation,
  AzureProjectSummary,
  AzureUserSummary,
  AzureWorkItemDTO,
  AzureWorkItemTypeMeta,
  CreateAzureWorkItemInput,
  UpdateAzureWorkItemInput,
} from "./types";

export class AzureDevOpsApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "AzureDevOpsApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AzureClientConfig {
  organizationUrl: string;
  organizationName: string;
  pat: string;
  apiVersion?: string;
}

const DEFAULT_API_VERSION = "7.1";
const MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeOrgUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function extractParentAndChildren(relations?: Array<{ rel: string; url: string }>): {
  parentId: number | null;
  childIds: number[];
} {
  let parentId: number | null = null;
  const childIds: number[] = [];

  if (!Array.isArray(relations)) {
    return { parentId, childIds };
  }

  for (const rel of relations) {
    const idMatch = rel.url?.match(/workItems\/(\d+)$/i);
    if (!idMatch) continue;
    const relatedId = Number(idMatch[1]);
    if (rel.rel === "System.LinkTypes.Hierarchy-Reverse") {
      parentId = relatedId;
    } else if (rel.rel === "System.LinkTypes.Hierarchy-Forward") {
      childIds.push(relatedId);
    }
  }

  return { parentId, childIds };
}

function parseTags(rawTags: unknown): string[] {
  if (typeof rawTags !== "string" || !rawTags.trim()) return [];
  return rawTags
    .split(";")
    .map((t) => t.trim())
    .filter(Boolean);
}

function mapRawWorkItem(raw: {
  id: number;
  rev?: number;
  url?: string;
  fields?: Record<string, unknown>;
  relations?: Array<{ rel: string; url: string }>;
}): AzureWorkItemDTO {
  const fields = raw.fields ?? {};
  const assignedObj = fields["System.AssignedTo"] as
    | { displayName?: string; uniqueName?: string }
    | string
    | undefined;
  const assignedTo =
    typeof assignedObj === "string"
      ? assignedObj
      : assignedObj?.displayName || assignedObj?.uniqueName || null;

  const { parentId, childIds } = extractParentAndChildren(raw.relations);

  return {
    id: raw.id,
    rev: raw.rev ?? 1,
    url: raw.url ?? "",
    workItemType: String(fields["System.WorkItemType"] ?? "Unknown"),
    title: String(fields["System.Title"] ?? ""),
    description: String(
      fields["System.Description"] ??
        fields["Microsoft.VSTS.TCM.ReproSteps"] ??
        ""
    ),
    acceptanceCriteria: String(
      fields["Microsoft.VSTS.Common.AcceptanceCriteria"] ?? ""
    ),
    state: String(fields["System.State"] ?? "New"),
    priority:
      typeof fields["Microsoft.VSTS.Common.Priority"] === "number"
        ? (fields["Microsoft.VSTS.Common.Priority"] as number)
        : null,
    storyPoints:
      typeof fields["Microsoft.VSTS.Scheduling.StoryPoints"] === "number"
        ? (fields["Microsoft.VSTS.Scheduling.StoryPoints"] as number)
        : null,
    effort:
      typeof fields["Microsoft.VSTS.Scheduling.Effort"] === "number"
        ? (fields["Microsoft.VSTS.Scheduling.Effort"] as number)
        : null,
    assignedTo,
    areaPath: fields["System.AreaPath"] ? String(fields["System.AreaPath"]) : null,
    iterationPath: fields["System.IterationPath"]
      ? String(fields["System.IterationPath"])
      : null,
    tags: parseTags(fields["System.Tags"]),
    parentId,
    childIds,
    rawFields: fields,
  };
}

function flattenClassificationPaths(
  node: AzureClassificationNode,
  prefix = ""
): string[] {
  const cleanName = node.name;
  const currentPath = prefix ? `${prefix}\\${cleanName}` : cleanName;
  const paths = [currentPath];
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      paths.push(...flattenClassificationPaths(child, currentPath));
    }
  }
  return paths;
}

export class AzureDevOpsClient {
  private readonly orgUrl: string;
  private readonly orgName: string;
  private readonly authHeader: string;
  private readonly apiVersion: string;

  constructor(config: AzureClientConfig) {
    this.orgUrl = normalizeOrgUrl(config.organizationUrl);
    this.orgName = config.organizationName;
    this.apiVersion = config.apiVersion ?? DEFAULT_API_VERSION;
    const token = Buffer.from(`:${config.pat}`, "utf8").toString("base64");
    this.authHeader = `Basic ${token}`;
  }

  private async request<T>(
    url: string,
    init: RequestInit = {},
    contentType = "application/json"
  ): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetch(url, {
          ...init,
          headers: {
            Authorization: this.authHeader,
            Accept: "application/json",
            "Content-Type": contentType,
            ...(init.headers ?? {}),
          },
          cache: "no-store",
        });

        // Handle Azure DevOps rate limits (429) and transient 503
        if ((res.status === 429 || res.status === 503) && attempt < MAX_RETRIES) {
          const retryAfter = Number(res.headers.get("Retry-After") ?? "2");
          const waitMs = Math.min(Math.max(retryAfter, 1) * 1000, 15000);
          await sleep(waitMs * (attempt + 1));
          continue;
        }

        const text = await res.text();
        let parsed: unknown = null;
        if (text) {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = { rawText: text };
          }
        }

        if (!res.ok) {
          const errObj = parsed as { message?: string; typeKey?: string } | null;
          throw new AzureDevOpsApiError(
            errObj?.message || `Azure DevOps API returned HTTP ${res.status}`,
            res.status,
            errObj?.typeKey,
            parsed
          );
        }

        return parsed as T;
      } catch (err) {
        lastError = err;
        if (err instanceof AzureDevOpsApiError && err.status < 500 && err.status !== 429) {
          throw err;
        }
        if (attempt < MAX_RETRIES) {
          await sleep(750 * (attempt + 1));
          continue;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Unknown Azure DevOps API error");
  }

  async testConnection(): Promise<{ ok: boolean; projectCount: number }> {
    const url = `${this.orgUrl}/_apis/projects?$top=1&api-version=${this.apiVersion}`;
    const data = await this.request<{ count: number; value: AzureProjectSummary[] }>(
      url
    );
    return { ok: true, projectCount: data.count ?? data.value?.length ?? 0 };
  }

  async getProjects(): Promise<AzureProjectSummary[]> {
    const url = `${this.orgUrl}/_apis/projects?$top=200&api-version=${this.apiVersion}`;
    const data = await this.request<{ value: AzureProjectSummary[] }>(url);
    return data.value ?? [];
  }

  async getProjectProperties(projectIdOrName: string): Promise<{ processTemplate?: string }> {
    const encoded = encodeURIComponent(projectIdOrName);
    const url = `${this.orgUrl}/_apis/projects/${encoded}/properties?api-version=${this.apiVersion}-preview.1`;
    try {
      const data = await this.request<{ value: Array<{ name: string; value: string }> }>(
        url
      );
      const processProp = data.value?.find(
        (p) => p.name === "System.ProcessTemplateType" || p.name === "System.Process Template"
      );
      return { processTemplate: processProp?.value };
    } catch {
      return {};
    }
  }

  async getWorkItemTypes(projectName: string): Promise<AzureWorkItemTypeMeta[]> {
    const encoded = encodeURIComponent(projectName);
    const url = `${this.orgUrl}/${encoded}/_apis/wit/workitemtypes?api-version=${this.apiVersion}`;
    const data = await this.request<{
      value: Array<{
        name: string;
        referenceName: string;
        description?: string;
        color?: string;
        icon?: { url?: string };
        isDisabled?: boolean;
        fields?: Array<{
          referenceName: string;
          name: string;
          alwaysRequired?: boolean;
          defaultValue?: string;
          allowedValues?: string[];
        }>;
      }>;
    }>(url);

    return (data.value ?? []).map((t) => ({
      name: t.name,
      referenceName: t.referenceName,
      description: t.description,
      color: t.color,
      iconUrl: t.icon?.url,
      isDisabled: t.isDisabled,
      fields: (t.fields ?? []).map((f) => ({
        referenceName: f.referenceName,
        name: f.name,
        alwaysRequired: Boolean(f.alwaysRequired),
        defaultValue: f.defaultValue,
        allowedValues: f.allowedValues,
      })),
    }));
  }

  async getFields(projectName: string): Promise<AzureFieldMeta[]> {
    const encoded = encodeURIComponent(projectName);
    const url = `${this.orgUrl}/${encoded}/_apis/wit/fields?api-version=${this.apiVersion}`;
    const data = await this.request<{ value: AzureFieldMeta[] }>(url);
    return data.value ?? [];
  }

  async getAreaPaths(projectName: string): Promise<string[]> {
    const encoded = encodeURIComponent(projectName);
    const url = `${this.orgUrl}/${encoded}/_apis/wit/classificationnodes/areas?$depth=10&api-version=${this.apiVersion}`;
    const root = await this.request<AzureClassificationNode>(url);
    return flattenClassificationPaths(root);
  }

  async getIterationPaths(projectName: string): Promise<string[]> {
    const encoded = encodeURIComponent(projectName);
    const url = `${this.orgUrl}/${encoded}/_apis/wit/classificationnodes/iterations?$depth=10&api-version=${this.apiVersion}`;
    const root = await this.request<AzureClassificationNode>(url);
    return flattenClassificationPaths(root);
  }

  async getUsers(projectName?: string): Promise<AzureUserSummary[]> {
    // First attempt Graph Users API on vssps.dev.azure.com
    const vsspsUrl = `https://vssps.dev.azure.com/${encodeURIComponent(
      this.orgName
    )}/_apis/graph/users?api-version=${this.apiVersion}-preview.1`;
    try {
      const data = await this.request<{ value: AzureUserSummary[] }>(vsspsUrl);
      if (Array.isArray(data.value) && data.value.length > 0) {
        return data.value;
      }
    } catch {
      // Fallback to project teams/members if PAT lacks Graph scope
    }

    if (!projectName) return [];
    try {
      const encoded = encodeURIComponent(projectName);
      const teamsUrl = `${this.orgUrl}/_apis/projects/${encoded}/teams?api-version=${this.apiVersion}`;
      const teams = await this.request<{ value: Array<{ id: string }> }>(teamsUrl);
      const usersMap = new Map<string, AzureUserSummary>();

      for (const team of (teams.value ?? []).slice(0, 5)) {
        const membersUrl = `${this.orgUrl}/_apis/projects/${encoded}/teams/${team.id}/members?api-version=${this.apiVersion}`;
        const members = await this.request<{
          value: Array<{
            identity: {
              id: string;
              displayName: string;
              uniqueName?: string;
            };
          }>;
        }>(membersUrl);
        for (const m of members.value ?? []) {
          if (m.identity?.id) {
            usersMap.set(m.identity.id, {
              descriptor: m.identity.id,
              displayName: m.identity.displayName,
              mailAddress: m.identity.uniqueName,
              principalName: m.identity.uniqueName,
            });
          }
        }
      }
      return Array.from(usersMap.values());
    } catch {
      return [];
    }
  }

  async queryWorkItemIdsByWiql(
    projectName: string,
    wiql: string,
    top = 200
  ): Promise<number[]> {
    const encoded = encodeURIComponent(projectName);
    const url = `${this.orgUrl}/${encoded}/_apis/wit/wiql?$top=${top}&api-version=${this.apiVersion}`;
    const data = await this.request<{
      workItems?: Array<{ id: number }>;
      workItemRelations?: Array<{ target?: { id: number } }>;
    }>(url, {
      method: "POST",
      body: JSON.stringify({ query: wiql }),
    });

    if (Array.isArray(data.workItems)) {
      return data.workItems.map((w) => w.id);
    }
    if (Array.isArray(data.workItemRelations)) {
      const ids = new Set<number>();
      for (const rel of data.workItemRelations) {
        if (rel.target?.id) ids.add(rel.target.id);
      }
      return Array.from(ids);
    }
    return [];
  }

  async getWorkItemsByIds(
    ids: number[],
    projectName?: string
  ): Promise<AzureWorkItemDTO[]> {
    if (ids.length === 0) return [];
    const results: AzureWorkItemDTO[] = [];
    const chunkSize = 200; // Azure DevOps batch limit per GET request

    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const base = projectName
        ? `${this.orgUrl}/${encodeURIComponent(projectName)}`
        : this.orgUrl;
      const url = `${base}/_apis/wit/workitems?ids=${chunk.join(
        ","
      )}&$expand=relations&api-version=${this.apiVersion}`;

      const data = await this.request<{
        value: Array<{
          id: number;
          rev?: number;
          url?: string;
          fields?: Record<string, unknown>;
          relations?: Array<{ rel: string; url: string }>;
        }>;
      }>(url);

      for (const raw of data.value ?? []) {
        results.push(mapRawWorkItem(raw));
      }
    }

    return results;
  }

  async getProjectWorkItemsPaginated(
    projectName: string,
    options: {
      workItemTypes?: string[];
      states?: string[];
      page?: number;
      pageSize?: number;
    } = {}
  ): Promise<{ items: AzureWorkItemDTO[]; totalIds: number; page: number; pageSize: number }> {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(Math.max(1, options.pageSize ?? 50), 200);

    const conditions = [`[System.TeamProject] = '${projectName.replace(/'/g, "''")}'`];
    if (options.workItemTypes && options.workItemTypes.length > 0) {
      const escaped = options.workItemTypes
        .map((t) => `'${t.replace(/'/g, "''")}'`)
        .join(", ");
      conditions.push(`[System.WorkItemType] IN (${escaped})`);
    }
    if (options.states && options.states.length > 0) {
      const escaped = options.states
        .map((s) => `'${s.replace(/'/g, "''")}'`)
        .join(", ");
      conditions.push(`[System.State] IN (${escaped})`);
    }

    const wiql = `SELECT [System.Id] FROM WorkItems WHERE ${conditions.join(
      " AND "
    )} ORDER BY [System.ChangedDate] DESC`;

    const allIds = await this.queryWorkItemIdsByWiql(projectName, wiql, 1000);
    const start = (page - 1) * pageSize;
    const pagedIds = allIds.slice(start, start + pageSize);
    const items = await this.getWorkItemsByIds(pagedIds, projectName);

    return {
      items,
      totalIds: allIds.length,
      page,
      pageSize,
    };
  }

  async createWorkItem(
    projectName: string,
    input: CreateAzureWorkItemInput
  ): Promise<AzureWorkItemDTO> {
    const encodedProject = encodeURIComponent(projectName);
    const encodedType = encodeURIComponent(`$${input.workItemType}`);
    const url = `${this.orgUrl}/${encodedProject}/_apis/wit/workitems/${encodedType}?api-version=${this.apiVersion}`;

    const patch: AzureJsonPatchOperation[] = [
      { op: "add", path: "/fields/System.Title", value: input.title },
    ];

    if (input.description !== undefined) {
      patch.push({
        op: "add",
        path: "/fields/System.Description",
        value: input.description,
      });
    }
    if (input.acceptanceCriteria !== undefined && input.acceptanceCriteria.trim()) {
      patch.push({
        op: "add",
        path: "/fields/Microsoft.VSTS.Common.AcceptanceCriteria",
        value: input.acceptanceCriteria,
      });
    }
    if (typeof input.priority === "number") {
      patch.push({
        op: "add",
        path: "/fields/Microsoft.VSTS.Common.Priority",
        value: input.priority,
      });
    }
    if (typeof input.storyPoints === "number") {
      patch.push({
        op: "add",
        path: "/fields/Microsoft.VSTS.Scheduling.StoryPoints",
        value: input.storyPoints,
      });
    }
    if (typeof input.effort === "number") {
      patch.push({
        op: "add",
        path: "/fields/Microsoft.VSTS.Scheduling.Effort",
        value: input.effort,
      });
    }
    if (input.areaPath) {
      patch.push({
        op: "add",
        path: "/fields/System.AreaPath",
        value: input.areaPath,
      });
    }
    if (input.iterationPath) {
      patch.push({
        op: "add",
        path: "/fields/System.IterationPath",
        value: input.iterationPath,
      });
    }
    if (input.assignedTo) {
      patch.push({
        op: "add",
        path: "/fields/System.AssignedTo",
        value: input.assignedTo,
      });
    }
    if (input.tags && input.tags.length > 0) {
      patch.push({
        op: "add",
        path: "/fields/System.Tags",
        value: input.tags.join("; "),
      });
    }
    if (input.customFields) {
      for (const [fieldRef, val] of Object.entries(input.customFields)) {
        if (val !== undefined && val !== null && val !== "") {
          patch.push({
            op: "add",
            path: `/fields/${fieldRef}`,
            value: val,
          });
        }
      }
    }
    if (input.parentWorkItemId) {
      patch.push({
        op: "add",
        path: "/relations/-",
        value: {
          rel: "System.LinkTypes.Hierarchy-Reverse",
          url: `${this.orgUrl}/_apis/wit/workItems/${input.parentWorkItemId}`,
        },
      });
    }

    try {
      const created = await this.request<{
        id: number;
        rev?: number;
        url?: string;
        fields?: Record<string, unknown>;
        relations?: Array<{ rel: string; url: string }>;
      }>(
        url,
        {
          method: "POST",
          body: JSON.stringify(patch),
        },
        "application/json-patch+json"
      );

      return mapRawWorkItem(created);
    } catch (err) {
      // TF401289: User lacks "Create tag definition" permission in Azure DevOps.
      // Retry without System.Tags so work item creation succeeds cleanly.
      const msg = err instanceof Error ? err.message : "";
      if (
        (msg.includes("TF401289") || msg.toLowerCase().includes("create tags")) &&
        patch.some((op) => op.path === "/fields/System.Tags")
      ) {
        const patchWithoutTags = patch.filter(
          (op) => op.path !== "/fields/System.Tags"
        );
        const created = await this.request<{
          id: number;
          rev?: number;
          url?: string;
          fields?: Record<string, unknown>;
          relations?: Array<{ rel: string; url: string }>;
        }>(
          url,
          {
            method: "POST",
            body: JSON.stringify(patchWithoutTags),
          },
          "application/json-patch+json"
        );
        return mapRawWorkItem(created);
      }
      throw err;
    }
  }

  async updateWorkItem(
    workItemId: number,
    input: UpdateAzureWorkItemInput
  ): Promise<AzureWorkItemDTO> {
    const url = `${this.orgUrl}/_apis/wit/workitems/${workItemId}?api-version=${this.apiVersion}`;
    const patch: AzureJsonPatchOperation[] = [];

    if (input.title !== undefined) {
      patch.push({ op: "replace", path: "/fields/System.Title", value: input.title });
    }
    if (input.description !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.Description",
        value: input.description,
      });
    }
    if (input.acceptanceCriteria !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/Microsoft.VSTS.Common.AcceptanceCriteria",
        value: input.acceptanceCriteria,
      });
    }
    if (typeof input.priority === "number") {
      patch.push({
        op: "replace",
        path: "/fields/Microsoft.VSTS.Common.Priority",
        value: input.priority,
      });
    }
    if (typeof input.storyPoints === "number") {
      patch.push({
        op: "replace",
        path: "/fields/Microsoft.VSTS.Scheduling.StoryPoints",
        value: input.storyPoints,
      });
    }
    if (typeof input.effort === "number") {
      patch.push({
        op: "replace",
        path: "/fields/Microsoft.VSTS.Scheduling.Effort",
        value: input.effort,
      });
    }
    if (input.areaPath !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.AreaPath",
        value: input.areaPath,
      });
    }
    if (input.iterationPath !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.IterationPath",
        value: input.iterationPath,
      });
    }
    if (input.assignedTo !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.AssignedTo",
        value: input.assignedTo,
      });
    }
    if (input.tags !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.Tags",
        value: input.tags.join("; "),
      });
    }
    if (input.state !== undefined) {
      patch.push({
        op: "replace",
        path: "/fields/System.State",
        value: input.state,
      });
    }
    if (input.customFields) {
      for (const [fieldRef, val] of Object.entries(input.customFields)) {
        patch.push({
          op: "replace",
          path: `/fields/${fieldRef}`,
          value: val,
        });
      }
    }

    const updated = await this.request<{
      id: number;
      rev?: number;
      url?: string;
      fields?: Record<string, unknown>;
      relations?: Array<{ rel: string; url: string }>;
    }>(
      url,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
      "application/json-patch+json"
    );

    return mapRawWorkItem(updated);
  }

  async addParentRelationship(
    childWorkItemId: number,
    parentWorkItemId: number
  ): Promise<AzureWorkItemDTO> {
    const url = `${this.orgUrl}/_apis/wit/workitems/${childWorkItemId}?api-version=${this.apiVersion}`;
    const patch: AzureJsonPatchOperation[] = [
      {
        op: "add",
        path: "/relations/-",
        value: {
          rel: "System.LinkTypes.Hierarchy-Reverse",
          url: `${this.orgUrl}/_apis/wit/workItems/${parentWorkItemId}`,
        },
      },
    ];

    const updated = await this.request<{
      id: number;
      rev?: number;
      url?: string;
      fields?: Record<string, unknown>;
      relations?: Array<{ rel: string; url: string }>;
    }>(
      url,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
      "application/json-patch+json"
    );

    return mapRawWorkItem(updated);
  }
}
