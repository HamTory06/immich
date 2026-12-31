import type { FaceSearchResult } from 'src/repositories/search.repository.js';

export function chooseFaceGroup(
  matches: FaceSearchResult[],
  source: string,
  limit: number,
  strict = false,
  multiview = false,
) {
  const candidates = matches
    .filter((m) => m.assetId && m.assetId !== source && m.personGroupId && m.distance <= limit)
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  const first = candidates[0];
  if (!first?.personGroupId) {
    return { state: 'none' } as const;
  }
  const rival = candidates.find((m) => m.personGroupId !== first.personGroupId);
  if (strict) {
    const support = new Set(candidates.filter((m) => m.distance <= 0.3).map((m) => m.assetId));
    if (rival) {
      return { state: 'ambiguous' } as const;
    }
    if (first.distance > 0.2 && support.size < 2) {
      if (!multiview) {
        return { state: 'ambiguous' } as const;
      }
      const distances = new Map<string, number>();
      for (const candidate of candidates) {
        if (candidate.assetId && !distances.has(candidate.assetId)) {
          distances.set(candidate.assetId, candidate.distance);
        }
      }
      const [, second, third] = distances.values();
      const balancedPair = second !== undefined && (first.distance + second) / 2 <= 0.3;
      const closeTriple = third !== undefined && (third <= 0.32 || (first.distance <= 0.28 && third <= 0.35));
      if (second === undefined || second - first.distance > 0.06 || (!balancedPair && !closeTriple)) {
        return { state: 'ambiguous' } as const;
      }
    }
    return { state: 'match', group: first.personGroupId } as const;
  }
  const confirmed = candidates.find((m) => m.assetId !== first.assetId && m.personGroupId === first.personGroupId);
  const tooClose = rival && rival.distance - first.distance < 0.02;
  const weak = first.distance > 0.35 && (!confirmed || (rival && confirmed.distance >= rival.distance));
  if (tooClose || weak) {
    return { state: 'ambiguous' } as const;
  }
  return { state: 'match', group: first.personGroupId } as const;
}
