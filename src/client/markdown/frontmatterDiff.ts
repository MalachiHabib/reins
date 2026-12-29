type FrontmatterDiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export type FrontmatterDiffEntry = {
  key: string;
  status: FrontmatterDiffStatus;
  oldValue: unknown;
  newValue: unknown;
};

export function computeFrontmatterDiff(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null,
): FrontmatterDiffEntry[] {
  const before = fieldsOf(oldData);
  const after = fieldsOf(newData);
  const keys = new Set([...Object.keys(after), ...Object.keys(before)]);

  return [...keys].map((key) => ({
    key,
    status: getStatus(key, before, after),
    oldValue: before[key],
    newValue: after[key],
  }));
}

function fieldsOf(data: Record<string, unknown> | null): Record<string, unknown> {
  if (data === null) {
    return {};
  }
  return data;
}

function getStatus(
  key: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): FrontmatterDiffStatus {
  if (!(key in before)) {
    return 'added';
  }
  if (!(key in after)) {
    return 'removed';
  }
  if (isSame(before[key], after[key])) {
    return 'unchanged';
  }
  return 'modified';
}

function isSame(a: unknown, b: unknown): boolean {
  return JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys);
}

function sortKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).toSorted();
  return Object.fromEntries(keys.map((key) => [key, record[key]]));
}
