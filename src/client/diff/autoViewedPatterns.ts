function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\/+/, '');
}

function escapeRegex(value: string): string {
  return value.replaceAll(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

const normalizePatterns = (patterns: string[]): string[] => [
  ...new Set(
    patterns
      .map((pattern) => pattern.trim())
      .filter(Boolean)
      .map(normalizePath),
  ),
];

const splitPathSegments = (value: string): string[] =>
  normalizePath(value).split('/').filter(Boolean);

const segmentPattern = (segment: string): string =>
  escapeRegex(segment)
    .replaceAll(String.raw`\?`, '[^/]')
    .replaceAll('*', '[^/]*');

const matchesWhole = (text: string, pattern: string): boolean =>
  new RegExp(`^${pattern}$`).test(text);

export function normalizeAutoViewedPatterns(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return normalizePatterns(
    value.filter((pattern): pattern is string => typeof pattern === 'string'),
  );
}

export function parseAutoViewedPatterns(input: string): string[] {
  return normalizePatterns(input.split(/\r?\n/));
}

export function formatAutoViewedPatterns(patterns: string[]): string {
  return normalizeAutoViewedPatterns(patterns).join('\n');
}

export function matchesAutoViewedPattern(filePath: string, pattern: string): boolean {
  const normalizedPattern = normalizePath(pattern.trim());
  if (!normalizedPattern) return false;

  const pathSegments = splitPathSegments(filePath);
  if (!normalizedPattern.includes('/')) {
    return matchesWhole(pathSegments.at(-1) ?? '', segmentPattern(normalizedPattern));
  }

  const wholePath = splitPathSegments(normalizedPattern)
    .map((segment) => (segment === '**' ? '(?:/[^/]+)*' : `/${segmentPattern(segment)}`))
    .join('');
  return matchesWhole(`/${pathSegments.join('/')}`, wholePath);
}

export function matchesAutoViewedPatterns(filePath: string, patterns: string[]): boolean {
  return normalizeAutoViewedPatterns(patterns).some((pattern) =>
    matchesAutoViewedPattern(filePath, pattern),
  );
}
