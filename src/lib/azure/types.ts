export interface AzureProjectSummary {
  id: string;
  name: string;
  description?: string;
  state: string;
  visibility: string;
  url: string;
}

export interface AzureWorkItemTypeMeta {
  name: string;
  referenceName: string;
  description?: string;
  color?: string;
  iconUrl?: string;
  isDisabled?: boolean;
  fields: Array<{
    referenceName: string;
    name: string;
    alwaysRequired: boolean;
    defaultValue?: string;
    allowedValues?: string[];
  }>;
}

export interface AzureFieldMeta {
  referenceName: string;
  name: string;
  type: string;
  usage?: string;
  readOnly?: boolean;
  isIdentity?: boolean;
}

export interface AzureClassificationNode {
  id: number;
  name: string;
  path: string;
  structureType: "area" | "iteration";
  attributes?: {
    startDate?: string;
    finishDate?: string;
  };
  children?: AzureClassificationNode[];
}

export interface AzureUserSummary {
  descriptor: string;
  displayName: string;
  mailAddress?: string;
  principalName?: string;
  origin?: string;
}

export interface AzureWorkItemDTO {
  id: number;
  rev: number;
  url: string;
  workItemType: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  state: string;
  priority: number | null;
  storyPoints: number | null;
  effort: number | null;
  assignedTo: string | null;
  areaPath: string | null;
  iterationPath: string | null;
  tags: string[];
  parentId: number | null;
  childIds: number[];
  rawFields: Record<string, unknown>;
}

export interface AzureJsonPatchOperation {
  op: "add" | "replace" | "remove" | "test";
  path: string;
  value?: unknown;
}

export interface CreateAzureWorkItemInput {
  workItemType: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string;
  priority?: number;
  storyPoints?: number | null;
  effort?: number | null;
  areaPath?: string | null;
  iterationPath?: string | null;
  assignedTo?: string | null;
  tags?: string[];
  customFields?: Record<string, unknown>;
  parentWorkItemId?: number | null;
}

export interface UpdateAzureWorkItemInput {
  title?: string;
  description?: string;
  acceptanceCriteria?: string;
  priority?: number;
  storyPoints?: number | null;
  effort?: number | null;
  areaPath?: string | null;
  iterationPath?: string | null;
  assignedTo?: string | null;
  tags?: string[];
  state?: string;
  customFields?: Record<string, unknown>;
}
