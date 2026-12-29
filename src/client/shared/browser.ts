const OTHER_BROWSERS = /chrome|chromium|crios|fxios|edg\/|android/i;

export function isSafariBrowser(userAgent: string): boolean {
  return /safari/i.test(userAgent) && !OTHER_BROWSERS.test(userAgent);
}
