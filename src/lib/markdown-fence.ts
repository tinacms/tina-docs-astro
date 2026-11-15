/**
 * A fenced code block. The fence is one backtick longer than the longest run
 * of backticks in the code (at least three), so code that contains a fence
 * can't close it early (CommonMark, "Fenced code blocks").
 */
export function fence(code: string, lang = '') {
  const longest = Math.max(
    0,
    ...(code.match(/`+/g) ?? []).map((run) => run.length)
  );
  const ticks = '`'.repeat(Math.max(3, longest + 1));
  return `${ticks}${lang}\n${code}\n${ticks}`;
}
