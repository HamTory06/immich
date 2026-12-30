import type { FaceSearchResult } from 'src/repositories/search.repository.js';

export function chooseFaceGroup(matches: FaceSearchResult[], source: string, limit: number, strict = false) {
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
    if (rival || (first.distance > 0.2 && support.size < 2)) {
      return { state: 'ambiguous' } as const;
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
