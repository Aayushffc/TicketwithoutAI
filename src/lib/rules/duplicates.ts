import { DuplicateCandidate, DuplicateMatch } from "./types";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "with",
  "via",
  "using",
  "user",
  "story",
  "task",
  "bug",
  "feature",
  "epic",
  "qa",
]);

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ") // remove bracket prefixes e.g. [QA], [BUG]
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeNormalizedTitle(title: string): string[] {
  const normalized = normalizeTitle(title);
  if (!normalized) return [];
  const tokens = normalized
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

export function computeTokenSimilarity(
  titleA: string,
  titleB: string
): { similarity: number; matchedTokens: string[] } {
  const normA = normalizeTitle(titleA);
  const normB = normalizeTitle(titleB);

  if (!normA || !normB) {
    return { similarity: 0, matchedTokens: [] };
  }
  if (normA === normB) {
    const tokens = tokenizeNormalizedTitle(titleA);
    return { similarity: 1, matchedTokens: tokens };
  }

  const tokensA = tokenizeNormalizedTitle(titleA);
  const tokensB = tokenizeNormalizedTitle(titleB);
  if (tokensA.length === 0 || tokensB.length === 0) {
    return { similarity: 0, matchedTokens: [] };
  }

  const setB = new Set(tokensB);
  const matchedTokens = tokensA.filter((t) => setB.has(t));
  const unionCount = new Set([...tokensA, ...tokensB]).size;

  const jaccard = unionCount > 0 ? matchedTokens.length / unionCount : 0;
  const dice = (2 * matchedTokens.length) / (tokensA.length + tokensB.length);
  // Deterministic weighted blend of Jaccard and Dice coefficient
  const similarity = Number(((jaccard * 0.4 + dice * 0.6)).toFixed(3));

  return { similarity, matchedTokens };
}

export function findPotentialDuplicates(
  sourceTitle: string,
  candidates: DuplicateCandidate[],
  options: {
    threshold?: number;
    excludeExternalId?: number | null;
    excludeProposedId?: string | null;
    sourceTags?: string[];
  } = {}
): DuplicateMatch[] {
  const threshold = options.threshold ?? 0.65;
  const sourceTagsLower = new Set(
    (options.sourceTags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );
  const matches: DuplicateMatch[] = [];

  for (const candidate of candidates) {
    if (
      options.excludeExternalId != null &&
      candidate.externalId != null &&
      candidate.externalId === options.excludeExternalId
    ) {
      continue;
    }
    if (
      options.excludeProposedId != null &&
      candidate.proposedId != null &&
      candidate.proposedId === options.excludeProposedId
    ) {
      continue;
    }

    const { similarity: titleSim, matchedTokens } = computeTokenSimilarity(
      sourceTitle,
      candidate.title
    );

    const matchedTags = (candidate.tags ?? []).filter((t) =>
      sourceTagsLower.has(t.trim().toLowerCase())
    );
    const tagBoost = matchedTags.length > 0 && titleSim >= 0.35 ? 0.1 : 0;
    const similarity = Number(Math.min(1, titleSim + tagBoost).toFixed(3));

    if (similarity >= threshold) {
      matches.push({
        externalId: candidate.externalId,
        proposedId: candidate.proposedId,
        workItemType: candidate.workItemType,
        title: candidate.title,
        similarity,
        matchedTokens,
        matchedTags,
      });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity);
}
