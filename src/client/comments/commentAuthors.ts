type Authored = { author?: string };

export function hasMultipleCommentAuthors(comments: Authored[]): boolean {
  return getUniqueCommentAuthors(comments).length >= 2;
}

export function getUniqueCommentAuthors(comments: Authored[]): string[] {
  const authors = comments.map(authorName).filter((name) => name !== '');
  return [...new Set(authors)];
}

function authorName(comment: Authored): string {
  if (comment.author === undefined) {
    return '';
  }
  return comment.author.trim();
}
