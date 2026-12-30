import { describe, expect, it } from 'vitest';

import { countByOutcome, readTestRun, TestOutcome } from '@/client/widgets/testRun';

const VITEST_REPORT = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="4" failures="1" errors="0" time="2.5">
  <testsuite name="src/review/review.test.ts" tests="4" time="2.1">
    <testcase classname="src/review/review.test.ts" name="saves a round" time="0.1" />
    <testcase classname="src/review/review.test.ts" name="takes the lock" time="0.2">
      <failure message="expected 2 to be 3" type="AssertionError">AssertionError: expected 2 to be 3
    at review.test.ts:12:5</failure>
    </testcase>
    <testcase classname="src/review/review.test.ts" name="todo later" time="0">
      <skipped />
    </testcase>
    <testcase classname="src/review/review.test.ts" name="reads files" time="0.3" />
  </testsuite>
</testsuites>`;

describe('readTestRun', () => {
  it('reads every test case and its outcome from a JUnit report', () => {
    const run = readTestRun(VITEST_REPORT);

    expect(run?.seconds).toBe(2.5);
    expect(run?.cases).toEqual([
      {
        suite: 'src/review/review.test.ts',
        name: 'saves a round',
        outcome: TestOutcome.Passed,
        message: null,
      },
      {
        suite: 'src/review/review.test.ts',
        name: 'takes the lock',
        outcome: TestOutcome.Failed,
        message: 'expected 2 to be 3',
      },
      {
        suite: 'src/review/review.test.ts',
        name: 'todo later',
        outcome: TestOutcome.Skipped,
        message: null,
      },
      {
        suite: 'src/review/review.test.ts',
        name: 'reads files',
        outcome: TestOutcome.Passed,
        message: null,
      },
    ]);
  });

  it('counts cases itself rather than trusting the report totals', () => {
    const run = readTestRun(VITEST_REPORT.replace('failures="1"', 'failures="0"'));

    expect(countByOutcome(run?.cases ?? [])).toEqual({
      [TestOutcome.Passed]: 2,
      [TestOutcome.Failed]: 1,
      [TestOutcome.Skipped]: 1,
    });
  });

  it('takes the suite name and the first line of an error when a case has no classname or message', () => {
    const run = readTestRun(`<testsuite name="checkout" time="nope">
      <testcase name="pays"><error>Timeout after 5000ms
        at pay.ts:3</error></testcase>
    </testsuite>`);

    expect(run?.seconds).toBeNull();
    expect(run?.cases).toEqual([
      {
        suite: 'checkout',
        name: 'pays',
        outcome: TestOutcome.Failed,
        message: 'Timeout after 5000ms',
      },
    ]);
  });

  it('returns null for XML that is not a test report', () => {
    expect(readTestRun('<project><name>x</name></project>')).toBeNull();
  });
});
