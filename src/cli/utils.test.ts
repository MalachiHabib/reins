import { describe, it, expect } from 'vitest';

import { detectStdinSource, parseCommentJson } from '@/cli/utils';

describe('CLI Utils', () => {
  describe('stdin detection', () => {
    it('detects pipe from stdin stat', () => {
      expect(
        detectStdinSource({
          isFIFO: () => true,
          isFile: () => false,
          isSocket: () => false,
        }),
      ).toBe('pipe');
    });

    it('detects tty for character device stdin stat', () => {
      expect(
        detectStdinSource({
          isFIFO: () => false,
          isFile: () => false,
          isSocket: () => false,
        }),
      ).toBe('tty');
    });
  });

  it('reads one comment or a list from JSON', () => {
    expect(parseCommentJson('{"body":"a"}')).toEqual([{ body: 'a' }]);
    expect(parseCommentJson('[1,2]')).toEqual([1, 2]);
    expect(() => parseCommentJson('{')).toThrow('Invalid comment JSON');
  });
});
