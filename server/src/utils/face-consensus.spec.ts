import { chooseFaceGroup } from 'src/utils/face-consensus.js';

const face = (assetId: string, distance: number, personGroupId = 'A') => ({
  id: assetId,
  assetId,
  distance,
  personGroupId,
});

describe('chooseFaceGroup', () => {
  it('respects the configured limit and excludes other faces from the target image', () => {
    expect(chooseFaceGroup([face('src', 0), face('a', 0.34)], 'src', 0.3).state).toBe('none');
  });

  it('keeps an unambiguous close match', () => {
    expect(chooseFaceGroup([face('z', 0.39, 'B'), face('a', 0.31)], 'src', 0.4)).toEqual({
      state: 'match',
      group: 'A',
    });
  });

  it('requires separate photos for a weaker match', () => {
    expect(chooseFaceGroup([face('a', 0.36), face('a', 0.37)], 'src', 0.4).state).toBe('ambiguous');
    expect(chooseFaceGroup([face('a', 0.36), face('b', 0.38)], 'src', 0.4).state).toBe('match');
  });

  it('declines competing groups with similar distances or mixed support', () => {
    expect(chooseFaceGroup([face('a', 0.3), face('b', 0.31, 'B')], 'src', 0.4).state).toBe('ambiguous');
    expect(chooseFaceGroup([face('a', 0.36), face('b', 0.39, 'B'), face('c', 0.4)], 'src', 0.4).state).toBe(
      'ambiguous',
    );
  });

  it('holds even a strong match in strict mode if any other group competes', () => {
    expect(chooseFaceGroup([face('a', 0.1), face('b', 0.39, 'B')], 'src', 0.4, true).state).toBe('ambiguous');
  });

  it('requires two independent close photos for all but the strongest strict matches', () => {
    expect(chooseFaceGroup([face('a', 0.2)], 'src', 0.4, true).state).toBe('match');
    expect(chooseFaceGroup([face('a', 0.21)], 'src', 0.4, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([face('a', 0.21), face('a', 0.22)], 'src', 0.4, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([face('a', 0.21), face('b', 0.3)], 'src', 0.4, true).group).toBe('A');
    expect(chooseFaceGroup([face('a', 0.21), face('b', 0.31)], 'src', 0.4, true).state).toBe('ambiguous');
  });

  it('never widens the configured limit in strict mode', () => {
    expect(chooseFaceGroup([face('src', 0.01), face('b', 0.19)], 'src', 0.18, true).state).toBe('none');
  });

  it('accepts a balanced pair or three close assets only when multiview is enabled', () => {
    const pair = [face('a', 0.27), face('b', 0.32)];
    const triple = [face('a', 0.31), face('b', 0.31), face('c', 0.32)];
    const reinforced = [face('a', 0.28), face('b', 0.33), face('c', 0.35)];
    for (const matches of [pair, triple, reinforced]) {
      expect(chooseFaceGroup(matches, 'src', 0.4, true).state).toBe('ambiguous');
      expect(chooseFaceGroup(matches, 'src', 0.4, true, true).group).toBe('A');
    }
  });

  it('ignores duplicates, the source asset and candidates outside the limit', () => {
    const repeated = [face('a', 0.31), face('a', 0.31), face('b', 0.32), face('src', 0.01)];
    expect(chooseFaceGroup(repeated, 'src', 0.4, true, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([face('a', 0.26), face('b', 0.31)], 'src', 0.3, true, true).state).toBe('ambiguous');
  });

  it('rejects uneven support, competing groups and weak single neighbors', () => {
    for (const matches of [
      [face('a', 0.21)],
      [face('a', 0.23), face('b', 0.31), face('c', 0.32)],
      [face('a', 0.25), face('b', 0.3), face('c', 0.39, 'B')],
      [face('a', 0.31), face('b', 0.31), face('c', 0.33)],
    ]) {
      expect(chooseFaceGroup(matches, 'src', 0.4, true, true).state).toBe('ambiguous');
    }
  });

  it('requires at least two distinct pictures even with a close anchor', () => {
    const anchor = face('a', 0.24);
    expect(chooseFaceGroup([anchor], 'src', 0.4, true, true, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([anchor, face('a', 0.38)], 'src', 0.4, true, true, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([anchor, face('b', 0.38)], 'src', 0.4, true, true, true).group).toBe('A');
    expect(chooseFaceGroup([anchor, face('b', 0.38)], 'src', 0.35, true, true, true).state).toBe('ambiguous');
  });

  it('does not let corroboration override competing groups', () => {
    const matches = [face('a', 0.28), face('b', 0.35)];
    expect(chooseFaceGroup(matches, 'src', 0.4, true, true, true).group).toBe('A');
    expect(chooseFaceGroup([...matches, face('c', 0.39, 'B')], 'src', 0.4, true, true, true).state).toBe('ambiguous');
  });

  it('counts distinct pictures for the five-photo rule', () => {
    const group = [face('a', 0.31), face('b', 0.33), face('c', 0.35), face('d', 0.37)];
    expect(chooseFaceGroup([...group, face('d', 0.38)], 'src', 0.4, true, true, true).state).toBe('ambiguous');
    expect(chooseFaceGroup([...group, face('e', 0.38)], 'src', 0.4, true, true, true).group).toBe('A');
  });

  it('requires stronger support when all twelve neighbor slots are occupied', () => {
    const tail = Array.from({ length: 10 }, (_, i) => face(String(i), 0.35));
    const group = [face('a', 0.27), face('b', 0.32), ...tail];
    expect(chooseFaceGroup(group, 'src', 0.4, true, true).group).toBe('A');
    expect(chooseFaceGroup(group, 'src', 0.4, true, true, true).state).toBe('ambiguous');
    const clear = [face('a', 0.27), face('b', 0.28), ...tail];
    expect(chooseFaceGroup(clear, 'src', 0.4, true, true, true).group).toBe('A');
  });
});
