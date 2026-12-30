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
  if (!normalizedPattern) {
    return false;
  }

  const pathSegments = splitPathSegments(filePath);
  if (normalizedPattern.includes('/')) {
    const wholePath = splitPathSegments(normalizedPattern).map(folderPattern).join('');
    return matchesWhole(`/${pathSegments.join('/')}`, wholePath);
  }

  const fileName = pathSegments.at(-1) || '';
  return matchesWhole(fileName, segmentPattern(normalizedPattern));
}

export function matchesAutoViewedPatterns(filePath: string, patterns: string[]): boolean {
  return normalizeAutoViewedPatterns(patterns).some((pattern) =>
    matchesAutoViewedPattern(filePath, pattern),
  );
}

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\/+/, '');
}

function escapeRegex(value: string): string {
  return value.replaceAll(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function normalizePatterns(patterns: string[]): string[] {
  const normalized = patterns
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern !== '')
    .map(normalizePath);
  return [...new Set(normalized)];
}

function splitPathSegments(value: string): string[] {
  return normalizePath(value).split('/').filter(Boolean);
}

function folderPattern(segment: string): string {
  if (segment === '**') {
    return '(?:/[^/]+)*';
  }
  return `/${segmentPattern(segment)}`;
}

function segmentPattern(segment: string): string {
  return escapeRegex(segment)
    .replaceAll(String.raw`\?`, '[^/]')
    .replaceAll('*', '[^/]*');
}

function matchesWhole(text: string, pattern: string): boolean {
  return new RegExp(`^${pattern}$`).test(text);
}
