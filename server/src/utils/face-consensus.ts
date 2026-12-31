import type { FaceSearchResult } from 'src/repositories/search.repository.js';

export function chooseFaceGroup(
  matches: FaceSearchResult[],
  source: string,
  limit: number,
  strict = false,
  multiview = false,
  corroborate = false,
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
    if (rival) {
      return { state: 'ambiguous' } as const;
    }
    const byAsset = new Map<string, number>();
    for (const candidate of candidates) {
      if (candidate.assetId && !byAsset.has(candidate.assetId)) {
        byAsset.set(candidate.assetId, candidate.distance);
      }
    }
    const distances = [...byAsset.values()];
    const best = first.distance;
    const second = distances[1] ?? Infinity;
    const third = distances[2] ?? Infinity;
    const fifth = distances[4] ?? Infinity;
    const pair = second <= 0.3;
    const balanced = (best + second) / 2 <= 0.3;
    const triple = third <= 0.32 || (best <= 0.28 && third <= 0.35);
    let supported = pair || (multiview && second - best <= 0.06 && (balanced || triple));
    if (multiview && corroborate) {
      if (byAsset.size >= 12) {
        supported = third <= 0.3 || (pair && (best <= 0.25 || second - best <= 0.03));
      } else {
        const anchor = best <= 0.26 && second <= 0.4;
        const closePair = best <= 0.29 && second <= 0.36;
        const fivePhotos = best <= 0.32 && third <= 0.35 && fifth <= 0.38;
        supported ||= anchor || closePair || fivePhotos;
      }
    }
    if (best > 0.2 && !supported) {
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
