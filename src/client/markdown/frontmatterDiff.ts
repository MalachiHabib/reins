type FrontmatterDiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export type FrontmatterDiffEntry = {
  key: string;
  status: FrontmatterDiffStatus;
  oldValue: unknown;
  newValue: unknown;
};

const sortKeys = (_key: string, value: unknown): unknown =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
    : value;

const isSame = (a: unknown, b: unknown) =>
  JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys);

export function computeFrontmatterDiff(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null,
): FrontmatterDiffEntry[] {
  const before = oldData ?? {};
  const after = newData ?? {};
  return [...new Set([...Object.keys(after), ...Object.keys(before)])].map((key) => {
    const oldValue = before[key];
    const newValue = after[key];
    if (!(key in before)) return { key, status: 'added', oldValue, newValue };
    if (!(key in after)) return { key, status: 'removed', oldValue, newValue };
    return {
      key,
      status: isSame(oldValue, newValue) ? 'unchanged' : 'modified',
      oldValue,
      newValue,
    };
  });
}
