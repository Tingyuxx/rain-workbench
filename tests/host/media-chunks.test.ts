import { describe, expect, it } from 'vitest';
import { splitIntoChunks } from '../../apps/media-ui/src/media-chunks';

describe('media ui utils', () => {
  it('splits ids into batches of the requested size', () => {
    expect(splitIntoChunks([1, 2, 3, 4, 5], 2)).toEqual([
      [1, 2],
      [3, 4],
      [5],
    ]);
    expect(splitIntoChunks(['a', 'b'], 500)).toEqual([['a', 'b']]);
    expect(splitIntoChunks([], 500)).toEqual([]);
  });
});
