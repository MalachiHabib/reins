export enum TestOutcome {
  Passed = 'passed',
  Failed = 'failed',
  Skipped = 'skipped',
}

export type TestCase = {
  suite: string;
  name: string;
  outcome: TestOutcome;
  message: string | null;
};

export type TestRun = {
  cases: TestCase[];
  seconds: number | null;
};

type OutcomeMarker = {
  element: Element;
  outcome: TestOutcome;
};

export type OutcomeCounts = Record<TestOutcome, number>;

const REPORT_TAGS = new Set(['testsuites', 'testsuite']);

const OUTCOME_TAGS: Record<string, TestOutcome> = {
  failure: TestOutcome.Failed,
  error: TestOutcome.Failed,
  skipped: TestOutcome.Skipped,
};

export function readTestRun(xml: string): TestRun | null {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const root = document.documentElement;
  const isReport = REPORT_TAGS.has(root.tagName);
  if (!isReport) {
    return null;
  }

  const cases = Array.from(root.getElementsByTagName('testcase')).map(readTestCase);
  return { cases, seconds: readSeconds(root) };
}

export function countByOutcome(cases: TestCase[]): OutcomeCounts {
  const counts: OutcomeCounts = {
    [TestOutcome.Passed]: 0,
    [TestOutcome.Failed]: 0,
    [TestOutcome.Skipped]: 0,
  };
  cases.forEach((c) => {
    counts[c.outcome] += 1;
  });
  return counts;
}

function readTestCase(element: Element): TestCase {
  const suite = readSuiteName(element);
  const name = readAttribute(element, 'name');
  const marker = findOutcomeMarker(element);
  if (marker === null) {
    return { suite, name, outcome: TestOutcome.Passed, message: null };
  }
  return { suite, name, outcome: marker.outcome, message: readMessage(marker.element) };
}

function findOutcomeMarker(element: Element): OutcomeMarker | null {
  const markers = Array.from(element.children)
    .map(readOutcomeMarker)
    .filter((m) => m !== null);
  const failure = markers.find((m) => m.outcome === TestOutcome.Failed);
  if (failure !== undefined) {
    return failure;
  }
  const first = markers[0];
  if (first === undefined) {
    return null;
  }
  return first;
}

function readOutcomeMarker(child: Element): OutcomeMarker | null {
  const outcome = OUTCOME_TAGS[child.tagName];
  if (outcome === undefined) {
    return null;
  }
  return { element: child, outcome };
}

function readSuiteName(element: Element): string {
  const className = readAttribute(element, 'classname');
  if (className) {
    return className;
  }
  const parent = element.parentElement;
  if (parent === null) {
    return '';
  }
  return readAttribute(parent, 'name');
}

function readMessage(marker: Element): string | null {
  const message = readAttribute(marker, 'message');
  if (message) {
    return message;
  }
  const text = marker.textContent;
  if (text === null) {
    return null;
  }
  const firstLine = text.trim().split('\n')[0];
  if (firstLine === undefined || firstLine === '') {
    return null;
  }
  return firstLine;
}

function readSeconds(root: Element): number | null {
  const time = root.getAttribute('time');
  if (time === null) {
    return null;
  }
  const seconds = Number(time);
  const isValid = time.trim() !== '' && Number.isFinite(seconds);
  if (!isValid) {
    return null;
  }
  return seconds;
}

function readAttribute(element: Element, name: string): string {
  const value = element.getAttribute(name);
  if (value === null) {
    return '';
  }
  return value.trim();
}
