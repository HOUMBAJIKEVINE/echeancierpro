import { describe, expect, it } from 'vitest';

import { listOf } from './client';

describe('listOf', () => {
  it('normalise une réponse paginée DRF', () => {
    const result = listOf<{ id: string }>({
      count: 2,
      results: [{ id: 'a' }, { id: 'b' }],
      next: 'http://api/items/?page=2',
      previous: null,
    });

    expect(result.count).toBe(2);
    expect(result.results).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(result.next).toBe('http://api/items/?page=2');
    expect(result.previous).toBeNull();
  });

  it('accepte un tableau brut non paginé', () => {
    const result = listOf<number>([1, 2, 3]);

    expect(result.count).toBe(3);
    expect(result.results).toEqual([1, 2, 3]);
    expect(result.next).toBeFalsy();
  });

  it('renvoie une liste vide pour une charge nulle ou inattendue', () => {
    expect(listOf(null)).toEqual({
      count: 0,
      results: [],
      next: null,
      previous: null,
    });
    expect(listOf(undefined).results).toEqual([]);
    expect(listOf({}).count).toBe(0);
  });
});
