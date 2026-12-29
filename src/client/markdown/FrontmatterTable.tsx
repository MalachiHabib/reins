import type { ReactNode } from 'react';

import type { FrontmatterDiffEntry } from '@/client/markdown/frontmatterDiff';

export type FrontmatterTableProps = { label?: string } & (
  | { mode: 'snapshot'; data: Record<string, unknown> | null }
  | { mode: 'diff'; entries: FrontmatterDiffEntry[] }
);

function renderValue(value: unknown, depth: number): ReactNode {
  if (value === null || value === undefined || value === '') {
    return (
      <span className="text-github-text-muted italic">{value === '' ? '""' : String(value)}</span>
    );
  }
  if (value instanceof Date) return <span>{value.toISOString()}</span>;
  if (typeof value !== 'object') return <span>{String(value)}</span>;
  if (Array.isArray(value) || depth > 0) {
    return (
      <pre className="whitespace-pre-wrap text-xs font-mono">
        {JSON.stringify(value, null, Array.isArray(value) ? 0 : 2)}
      </pre>
    );
  }
  return (
    <table className="w-full border-collapse text-xs border border-github-border">
      <tbody>
        {Object.entries(value).map(([key, nested]) => (
          <tr key={key} className="border-b border-github-border">
            <td className="px-2 py-1 border border-github-border font-mono w-1/3">{key}</td>
            <td className="px-2 py-1 border border-github-border">
              {renderValue(nested, depth + 1)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CELL_CLASS = 'px-3 py-2 border border-github-border';

function KeyDiffRow({
  entry: { key, status, oldValue, newValue },
}: {
  entry: FrontmatterDiffEntry;
}) {
  const beforeClass = status === 'removed' || status === 'modified' ? 'bg-diff-deletion-bg' : '';
  const afterClass = status === 'added' || status === 'modified' ? 'bg-diff-addition-bg' : '';
  return (
    <tr className="border-b border-github-border">
      <td className={`${CELL_CLASS} font-mono align-top`}>{key}</td>
      <td className={`${CELL_CLASS} align-top ${beforeClass}`}>
        {status !== 'added' && renderValue(oldValue, 0)}
      </td>
      <td className={`${CELL_CLASS} align-top ${afterClass}`}>
        {status !== 'removed' && renderValue(newValue, 0)}
      </td>
    </tr>
  );
}

export function FrontmatterTable({ label, ...content }: FrontmatterTableProps) {
  const isDiff = content.mode === 'diff';
  const rows = isDiff
    ? content.entries.map((entry) => <KeyDiffRow key={entry.key} entry={entry} />)
    : Object.entries(content.data ?? {}).map(([key, value]) => (
        <tr key={key} className="border-b border-github-border">
          <td className={`${CELL_CLASS} font-mono align-top`}>{key}</td>
          <td className={CELL_CLASS}>{renderValue(value, 0)}</td>
        </tr>
      ));
  if (rows.length === 0) return null;

  return (
    <div className="overflow-x-auto mb-4">
      {label && <div className="text-sm text-github-text-muted mb-1">{label}</div>}
      <table className="w-full border-collapse text-sm border border-github-border">
        <thead className="bg-github-bg-secondary">
          <tr className="border-b border-github-border">
            <th className={`${CELL_CLASS} text-left font-semibold ${isDiff ? 'w-1/5' : 'w-1/3'}`}>
              Key
            </th>
            {(isDiff ? ['Before', 'After'] : ['Value']).map((heading) => (
              <th key={heading} className={`${CELL_CLASS} text-left font-semibold`}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}
