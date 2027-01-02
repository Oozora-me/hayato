/** Pearson homogeneity test for two equal-size samples, alpha = 0.001. */
export function compareBuckets(ours: number[], reference: number[]) {
  const critical = [0, 0, 10.828, 13.816, 16.266][ours.length];
  const total = (a: number[]) => a.reduce((n, x) => n + x, 0);
  if (!critical || ours.length !== reference.length || total(ours) !== total(reference)
      || [...ours, ...reference].some(n => !Number.isInteger(n) || n < 0)) throw new Error('分桶或样本量不一致');
  let chi2 = 0;
  for (const [i, a] of ours.entries()) {
    const b = reference[i]!;
    if (a + b < 10) throw new Error('分桶样本不足');
    chi2 += (a - b) ** 2 / (a + b);
  }
  return { ours, reference, chi2, critical, pass: chi2 < critical };
}
