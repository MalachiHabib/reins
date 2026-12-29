const SPECIAL_TARGETS = new Set(['working', 'staged', '.']);

const REVISION_SUFFIX = /(?:[~^]\d*)+$/;

const NOT_IN_A_REF_NAME = [
  /^-/,
  /\.$/,
  /\.\./,
  /@\{/,
  /[~^:?*[\\\x00-\x20\x7F]/,
  /(?:^|\/)(?:\/|$)/,
  /(?:^|\/)\./,
  /\.lock(?:\/|$)/,
];

export function validateCommitish(commitish: string): boolean {
  if (typeof commitish !== 'string') {
    return false;
  }

  const trimmed = commitish.trim();
  if (SPECIAL_TARGETS.has(trimmed)) {
    return true;
  }

  const name = trimmed.replace(REVISION_SUFFIX, '');
  const isForbidden = NOT_IN_A_REF_NAME.some((pattern) => pattern.test(name));
  return !isForbidden;
}

export function shortHash(hash: string): string {
  return hash.substring(0, 7);
}

export function validateDiffArguments(
  targetCommitish: string,
  baseCommitish?: string,
): { valid: boolean; error?: string } {
  if (!validateCommitish(targetCommitish)) {
    return { valid: false, error: 'Invalid target commit-ish format' };
  }

  if (baseCommitish !== undefined && !validateCommitish(baseCommitish)) {
    return { valid: false, error: 'Invalid base commit-ish format' };
  }

  const isUnstagedDiff = baseCommitish === 'staged' && targetCommitish === 'working';
  if (baseCommitish && SPECIAL_TARGETS.has(baseCommitish) && !isUnstagedDiff) {
    return {
      valid: false,
      error: `Special arguments (working, staged, .) are only allowed as target, not base. Got base: ${baseCommitish}`,
    };
  }

  if (targetCommitish === baseCommitish) {
    return {
      valid: false,
      error: `Cannot compare ${targetCommitish} with itself`,
    };
  }

  if (targetCommitish === 'working' && baseCommitish && baseCommitish !== 'staged') {
    return {
      valid: false,
      error:
        '"working" shows unstaged changes and cannot be compared with another commit. Use "." instead to compare all uncommitted changes with a specific commit.',
    };
  }

  return { valid: true };
}
