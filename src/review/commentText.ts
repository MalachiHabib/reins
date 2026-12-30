import { hasSuggestionBlock, parseSuggestionBlocks } from '@/utils/suggestionUtils';

import { formatPlace } from '@/review/comments';
import type { Comment } from '@/review/model';

export const isPlanPath = (path: string): boolean => path.startsWith('plan:');

function formatCommentHeading(comment: Comment): string {
  const { on, code } = comment;
  if (on === 'review') {
    return 'General';
  }
  const place = `${formatPlace({ on })}${on.side === 'old' ? ' (old)' : ''}`;
  return isPlanPath(on.file) && code ? `${place}\n${code.replaceAll(/^/gm, '> ')}` : place;
}

function formatCommentContent(body: string, codeContent?: string): string {
  if (hasSuggestionBlock(body)) {
    const suggestions = parseSuggestionBlocks(body);
    if (suggestions.length > 0) {
      let result = '';
      let lastIndex = 0;

      for (const suggestion of suggestions) {
        const textBefore = body.slice(lastIndex, suggestion.startIndex).trim();
        if (textBefore) {
          result += `${result ? '\n' : ''}${textBefore}`;
        }

        if (codeContent) {
          result += `${result ? '\n' : ''}ORIGINAL:\n\`\`\`\n${codeContent}\n\`\`\``;
        }
        result += `${result ? '\n' : ''}SUGGESTED:\n\`\`\`\n${suggestion.suggestedCode}\n\`\`\``;
        lastIndex = suggestion.endIndex;
      }

      const textAfter = body.slice(lastIndex).trim();
      if (textAfter) {
        result += `${result ? '\n' : ''}${textAfter}`;
      }

      return result;
    }
  }

  return body;
}

export const formatComment = (comment: Comment): string =>
  [
    formatCommentHeading(comment),
    ...comment.messages.flatMap(({ author, body }, index) => [
      ...(index > 0 ? [`Reply ${index} (${author?.trim() || 'Unknown'})`] : []),
      formatCommentContent(body, comment.code),
    ]),
  ].join('\n');

export const formatCommentsOutput = (comments: Comment[]): string =>
  [
    '\n📝 Comments from review session:',
    '='.repeat(50),
    comments.map(formatComment).join('\n=====\n'),
    '='.repeat(50),
    `Total comments: ${comments.length}\n`,
  ].join('\n');
