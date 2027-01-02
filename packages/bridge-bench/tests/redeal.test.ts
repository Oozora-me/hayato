import { it, expect } from 'vitest';
import { compareBuckets } from '../src/redeal';

it('D36: equal-size independent samples, reject missing or strongly biased strata', () => {
  expect(compareBuckets([80, 20], [80, 20]).pass).toBe(true);
  expect(compareBuckets([80, 20], [20, 80]).pass).toBe(false);
  expect(() => compareBuckets([100, 0], [40, 50])).toThrow();
  expect(() => compareBuckets([99, 1], [98, 2])).toThrow();
});
