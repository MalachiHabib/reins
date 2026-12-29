import type { ReactNode } from 'react';

import type { FrontmatterDiffEntry } from '@/client/markdown/frontmatterDiff';

export type FrontmatterTableProps = { label?: string } & (
  | { mode: 'snapshot'; data: Record<string, unknown> | null }
  | { mode: 'diff'; entries: FrontmatterDiffEntry[] }
);

const CELL_CLASS = 'px-3 py-2 border border-github-border';

export function FrontmatterTable(props: FrontmatterTableProps) {
  if (props.mode === 'diff') {
    return <DiffTable label={props.label} entries={props.entries} />;
  }
  if (props.data === null) {
    return null;
  }
  return <SnapshotTable label={props.label} data={props.data} />;
}

function DiffTable({ label, entries }: { label?: string; entries: FrontmatterDiffEntry[] }) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <TableFrame label={label} keyWidth="w-1/5" headings={['Before', 'After']}>
      {entries.map((entry) => (
        <KeyDiffRow key={entry.key} entry={entry} />
      ))}
    </TableFrame>
  );
}

function SnapshotTable({ label, data }: { label?: string; data: Record<string, unknown> }) {
  const entries = Object.entries(data);
  if (entries.length === 0) {
    return null;
  }

  return (
    <TableFrame label={label} keyWidth="w-1/3" headings={['Value']}>
      {entries.map(([key, value]) => (
        <tr key={key} className="border-b border-github-border">
          <td className={`${CELL_CLASS} font-mono align-top`}>{key}</td>
          <td className={CELL_CLASS}>{renderValue(value, 0)}</td>
        </tr>
      ))}
    </TableFrame>
  );
}

type TableFrameProps = {
  label?: string;
  keyWidth: string;
  headings: string[];
  children: ReactNode;
};

function TableFrame({ label, keyWidth, headings, children }: TableFrameProps) {
  return (
    <div className="overflow-x-auto mb-4">
      {label && <div className="text-sm text-github-text-muted mb-1">{label}</div>}
      <table className="w-full border-collapse text-sm border border-github-border">
        <thead className="bg-github-bg-secondary">
          <tr className="border-b border-github-border">
            <th className={`${CELL_CLASS} text-left font-semibold ${keyWidth}`}>Key</th>
            {headings.map((heading) => (
              <th key={heading} className={`${CELL_CLASS} text-left font-semibold`}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function KeyDiffRow({ entry }: { entry: FrontmatterDiffEntry }) {
  const hasBefore = entry.status !== 'added';
  const hasAfter = entry.status !== 'removed';
  const isChanged = entry.status !== 'unchanged';
  const beforeClass = hasBefore && isChanged ? 'bg-diff-deletion-bg' : '';
  const afterClass = hasAfter && isChanged ? 'bg-diff-addition-bg' : '';

  return (
    <tr className="border-b border-github-border">
      <td className={`${CELL_CLASS} font-mono align-top`}>{entry.key}</td>
      <td className={`${CELL_CLASS} align-top ${beforeClass}`}>
        {hasBefore && renderValue(entry.oldValue, 0)}
      </td>
      <td className={`${CELL_CLASS} align-top ${afterClass}`}>
        {hasAfter && renderValue(entry.newValue, 0)}
      </td>
    </tr>
  );
}

function renderValue(value: unknown, depth: number): ReactNode {
  if (value === '') {
    return <span className="text-github-text-muted italic">&quot;&quot;</span>;
  }
  if (value === null || value === undefined) {
    return <span className="text-github-text-muted italic">{String(value)}</span>;
  }
  if (value instanceof Date) {
    return <span>{value.toISOString()}</span>;
  }
  if (typeof value !== 'object') {
    return <span>{String(value)}</span>;
  }
  if (Array.isArray(value)) {
    return <pre className="whitespace-pre-wrap text-xs font-mono">{JSON.stringify(value)}</pre>;
  }
  if (depth > 0) {
    return (
      <pre className="whitespace-pre-wrap text-xs font-mono">{JSON.stringify(value, null, 2)}</pre>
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
