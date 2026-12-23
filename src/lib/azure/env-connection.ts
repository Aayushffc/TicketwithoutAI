import { prisma } from "@/lib/prisma";
import { encryptSecret, decryptSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "./client";

export interface ParsedAzureLink {
  workItemId: number;
  organizationName?: string;
  projectName?: string;
}

/**
 * Deterministically parses an Azure DevOps work item URL or numeric ID.
 * Supports:
 * - https://dev.azure.com/{org}/{project}/_workitems/edit/{id}
 * - https://dev.azure.com/{org}/_workitems/edit/{id}
 * - https://{org}.visualstudio.com/{project}/_workitems/edit/{id}
 * - #1234 or 1234
 */
export function parseAzureWorkItemLink(input: string): ParsedAzureLink | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Plain numeric ID or #1234
  const plainMatch = trimmed.match(/^#?(\d+)$/);
  if (plainMatch) {
    return { workItemId: Number(plainMatch[1]) };
  }

  // Query parameter ?workitem=1234 or ?id=1234
  try {
    const url = new URL(trimmed);
    const pathParts = url.pathname.split("/").filter(Boolean);

    let organizationName: string | undefined;
    let projectName: string | undefined;
    let workItemId: number | undefined;

    if (url.hostname === "dev.azure.com" && pathParts.length > 0) {
      organizationName = decodeURIComponent(pathParts[0]);
      const editIdx = pathParts.findIndex((p) => p.toLowerCase() === "edit");
      if (editIdx >= 0 && pathParts[editIdx + 1] && /^\d+$/.test(pathParts[editIdx + 1])) {
        workItemId = Number(pathParts[editIdx + 1]);
      }
      if (pathParts.length >= 4 && pathParts[1] !== "_workitems") {
        projectName = decodeURIComponent(pathParts[1]);
      }
    } else if (url.hostname.endsWith(".visualstudio.com")) {
      organizationName = url.hostname.split(".")[0];
      const editIdx = pathParts.findIndex((p) => p.toLowerCase() === "edit");
      if (editIdx >= 0 && pathParts[editIdx + 1] && /^\d+$/.test(pathParts[editIdx + 1])) {
        workItemId = Number(pathParts[editIdx + 1]);
      }
      if (pathParts.length >= 3 && pathParts[0] !== "_workitems") {
        projectName = decodeURIComponent(pathParts[0]);
      }
    }

    if (!workItemId) {
      const qId = url.searchParams.get("workitem") || url.searchParams.get("id");
      if (qId && /^\d+$/.test(qId)) {
        workItemId = Number(qId);
      }
    }

    if (workItemId) {
      return { workItemId, organizationName, projectName };
    }
  } catch {
    // Fallback regex if URL constructor fails
    const editMatch = trimmed.match(/\/_workitems\/edit\/(\d+)/i);
    if (editMatch) {
      return { workItemId: Number(editMatch[1]) };
    }
  }

  return null;
}

export function getEnvAzureCredentials(): {
  organizationName: string;
  organizationUrl: string;
  pat: string;
} | null {
  const org = process.env.AZURE_DEVOPS_ORG?.trim();
  const pat = process.env.AZURE_DEVOPS_PAT?.trim();
  if (!org || !pat) return null;
  return {
    organizationName: org,
    organizationUrl: `https://dev.azure.com/${org}`,
    pat,
  };
}

/**
 * Ensures the organization configured in .env (AZURE_DEVOPS_ORG + AZURE_DEVOPS_PAT)
 * is registered as a LIVE_AZURE connection and its projects are synced.
 */
export async function syncEnvAzureConnection() {
  const envCreds = getEnvAzureCredentials();
  if (!envCreds) {
    throw new Error(
      "AZURE_DEVOPS_ORG and AZURE_DEVOPS_PAT are not configured in .env."
    );
  }

  const client = new AzureDevOpsClient({
    organizationUrl: envCreds.organizationUrl,
    organizationName: envCreds.organizationName,
    pat: envCreds.pat,
  });

  await client.testConnection();
  const projects = await client.getProjects();

  let conn = await prisma.azureConnection.findFirst({
    where: {
      mode: "LIVE_AZURE",
      organizationName: envCreds.organizationName,
    },
  });

  if (!conn) {
    await prisma.azureConnection.updateMany({ data: { isDefault: false } });
    conn = await prisma.azureConnection.create({
      data: {
        name: `${envCreds.organizationName} (Live Azure DevOps)`,
        mode: "LIVE_AZURE",
        organizationUrl: envCreds.organizationUrl,
        organizationName: envCreds.organizationName,
        encryptedSecret: encryptSecret(envCreds.pat),
        status: "CONNECTED",
        lastVerifiedAt: new Date(),
        isDefault: true,
      },
    });
  } else {
    conn = await prisma.azureConnection.update({
      where: { id: conn.id },
      data: {
        encryptedSecret: encryptSecret(envCreds.pat),
        status: "CONNECTED",
        lastVerifiedAt: new Date(),
        lastError: null,
      },
    });
  }

  for (const p of projects) {
    const [props, workItemTypes, areaPaths, iterationPaths] = await Promise.all([
      client.getProjectProperties(p.id),
      client.getWorkItemTypes(p.name).catch(() => []),
      client.getAreaPaths(p.name).catch(() => [p.name]),
      client.getIterationPaths(p.name).catch(() => [p.name]),
    ]);

    const savedProj = await prisma.azureProject.upsert({
      where: {
        connectionId_azureProjectId: {
          connectionId: conn.id,
          azureProjectId: p.id,
        },
      },
      update: {
        name: p.name,
        description: p.description ?? null,
        state: p.state,
        visibility: p.visibility,
        processTemplate: props.processTemplate ?? null,
        workItemTypesJson: workItemTypes.map((w) => w.name),
        areaPathsJson: areaPaths,
        iterationPathsJson: iterationPaths,
        lastMetadataSyncAt: new Date(),
      },
      create: {
        connectionId: conn.id,
        azureProjectId: p.id,
        name: p.name,
        description: p.description ?? null,
        state: p.state,
        visibility: p.visibility,
        processTemplate: props.processTemplate ?? null,
        workItemTypesJson: workItemTypes.map((w) => w.name),
        areaPathsJson: areaPaths,
        iterationPathsJson: iterationPaths,
        lastMetadataSyncAt: new Date(),
      },
    });

    await prisma.projectConfiguration.upsert({
      where: { azureProjectId: savedProj.id },
      update: {},
      create: {
        azureProjectId: savedProj.id,
        defaultWorkItemType: workItemTypes.some((w) => w.name === "User Story")
          ? "User Story"
          : workItemTypes[0]?.name ?? "Product Backlog Item",
        defaultAreaPath: areaPaths[0] ?? p.name,
        defaultIterationPath: iterationPaths[0] ?? p.name,
      },
    });
  }

  return { connection: conn, projectCount: projects.length, projects };
}

export async function getActiveLiveAzureClient(organizationName?: string): Promise<{
  client: AzureDevOpsClient;
  organizationName: string;
  organizationUrl: string;
} | null> {
  const envCreds = getEnvAzureCredentials();
  if (
    envCreds &&
    (!organizationName ||
      envCreds.organizationName.toLowerCase() === organizationName.toLowerCase())
  ) {
    return {
      client: new AzureDevOpsClient(envCreds),
      organizationName: envCreds.organizationName,
      organizationUrl: envCreds.organizationUrl,
    };
  }

  const conn = await prisma.azureConnection.findFirst({
    where: {
      mode: "LIVE_AZURE",
      status: "CONNECTED",
      ...(organizationName
        ? { organizationName: { equals: organizationName, mode: "insensitive" } }
        : {}),
    },
  });

  if (conn?.encryptedSecret) {
    const pat = decryptSecret(conn.encryptedSecret);
    return {
      client: new AzureDevOpsClient({
        organizationUrl: conn.organizationUrl,
        organizationName: conn.organizationName,
        pat,
        apiVersion: conn.apiVersion,
      }),
      organizationName: conn.organizationName,
      organizationUrl: conn.organizationUrl,
    };
  }

  return null;
}
