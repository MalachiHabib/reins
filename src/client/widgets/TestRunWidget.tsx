import type { WidgetProps } from '@/client/widgets/registry';
import {
  countByOutcome,
  readTestRun,
  type OutcomeCounts,
  type TestCase,
  TestOutcome,
} from '@/client/widgets/testRun';

export function TestRunWidget({ source }: WidgetProps) {
  const run = readTestRun(source);
  if (run === null) {
    return (
      <div className="p-4 text-sm text-github-danger">This file isn't a JUnit test report.</div>
    );
  }

  const failures = run.cases.filter((c) => c.outcome === TestOutcome.Failed);
  return (
    <div className="mx-auto max-w-4xl space-y-4 px-8 py-6 text-[15px] text-github-text-primary">
      <TestRunSummary counts={countByOutcome(run.cases)} seconds={run.seconds} />
      {failures.length > 0 && <FailureList failures={failures} />}
    </div>
  );
}

const OUTCOME_STYLES: Record<TestOutcome, string> = {
  [TestOutcome.Passed]: 'text-diff-addition-text',
  [TestOutcome.Failed]: 'text-github-danger',
  [TestOutcome.Skipped]: 'text-github-text-secondary',
};

const SUMMARY_ORDER = [TestOutcome.Passed, TestOutcome.Failed, TestOutcome.Skipped];

function TestRunSummary({ counts, seconds }: { counts: OutcomeCounts; seconds: number | null }) {
  return (
    <p aria-label="Test run summary" className="flex flex-wrap gap-4 font-medium">
      {SUMMARY_ORDER.map((outcome) => (
        <span key={outcome} className={OUTCOME_STYLES[outcome]}>
          {`${counts[outcome]} ${outcome}`}
        </span>
      ))}
      {seconds !== null && (
        <span className="text-github-text-secondary">{formatSeconds(seconds)}</span>
      )}
    </p>
  );
}

function FailureList({ failures }: { failures: TestCase[] }) {
  return (
    <ul aria-label="Failed tests" className="space-y-3">
      {failures.map((f, index) => (
        <li key={index} className="border-l-2 border-github-danger pl-3">
          <div className="font-medium">{f.name}</div>
          <div className="text-sm text-github-text-secondary">{f.suite}</div>
          {f.message !== null && (
            <pre className="mt-1 whitespace-pre-wrap font-mono text-[13px] text-github-danger">
              {f.message}
            </pre>
          )}
        </li>
      ))}
    </ul>
  );
}

const SECONDS_PER_MINUTE = 60;

function formatSeconds(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = Math.round(seconds % SECONDS_PER_MINUTE);
  return `${minutes}m ${rest}s`;
}
