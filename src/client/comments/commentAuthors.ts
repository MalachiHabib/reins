type Authored = { author?: string };

export const getUniqueCommentAuthors = (comments: Authored[]): string[] => [
  ...new Set(comments.flatMap(({ author }) => author?.trim() || [])),
];

export const hasMultipleCommentAuthors = (comments: Authored[]): boolean =>
  getUniqueCommentAuthors(comments).length >= 2;
