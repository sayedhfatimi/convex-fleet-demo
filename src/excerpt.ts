const isStart = (line: string) => /^\/\/ #region\b/.test(line.trim());
const isEnd = (line: string) => line.trim() === "// #endregion";

/**
 * The lines between `// #region <region>` and its own `// #endregion`
 * (regions may nest; inner markers are left out), with their common
 * leading indentation removed.
 */
export function excerpt(source: string, region: string): string {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex(
    (line) => line.trim() === `// #region ${region}`,
  );
  let end = -1;
  let depth = 0;
  for (let i = start + 1; start !== -1 && i < lines.length; i++) {
    const line = lines[i] as string;
    if (isStart(line)) depth++;
    else if (isEnd(line)) {
      if (depth === 0) {
        end = i;
        break;
      }
      depth--;
    }
  }
  if (start === -1 || end === -1) throw new Error(`region ${region} not found`);

  const body = lines
    .slice(start + 1, end)
    .filter((line) => !isStart(line) && !isEnd(line));
  const indents = body
    .filter((line) => line.trim() !== "")
    .map((line) => line.length - line.trimStart().length);
  const cut = indents.length > 0 ? Math.min(...indents) : 0;
  return body.map((line) => line.slice(cut)).join("\n");
}
