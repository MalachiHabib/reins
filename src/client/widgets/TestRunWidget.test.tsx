import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TestRunWidget } from '@/client/widgets/TestRunWidget';

function renderReport(source: string): void {
  render(<TestRunWidget source={source} files={[]} onOpenFile={() => {}} />);
}

describe('TestRunWidget', () => {
  it('shows the counts, the duration and each failed test with its message', () => {
    renderReport(`<testsuites time="75">
      <testsuite name="api">
        <testcase classname="api.test.ts" name="lists reviews" />
        <testcase classname="api.test.ts" name="opens a review"><failure message="404" /></testcase>
      </testsuite>
    </testsuites>`);

    const summary = screen.getByLabelText('Test run summary');
    expect(summary).toHaveTextContent('1 passed');
    expect(summary).toHaveTextContent('1 failed');
    expect(summary).toHaveTextContent('0 skipped');
    expect(summary).toHaveTextContent('1m 15s');
    expect(screen.getByLabelText('Failed tests')).toHaveTextContent('opens a review');
    expect(screen.getByText('404')).toBeInTheDocument();
  });

  it('shows no failure list when every test passed', () => {
    renderReport('<testsuite name="api"><testcase name="lists reviews" /></testsuite>');

    expect(screen.getByLabelText('Test run summary')).toHaveTextContent('1 passed');
    expect(screen.queryByLabelText('Failed tests')).not.toBeInTheDocument();
  });

  it('says so when the file is not a JUnit report', () => {
    renderReport('<project />');

    expect(screen.getByText("This file isn't a JUnit test report.")).toBeInTheDocument();
  });
});
