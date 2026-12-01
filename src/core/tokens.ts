/**
 * Rough token count for budgeting when the server can't count for us.
 * English prose runs about 4 characters per token; 3.5 leaves a safety margin.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}
