/**
 * The one line of the demo's boot script that calls home, written by
 * `bootScript.render` and read back by the simulated Hetzner, which sees
 * only the script: one format in one place, so the two can't drift. It is
 * the core's example line: a POST of `{"token": …}` as JSON to the booted
 * URL, which carries no query (the token never goes in a URL, which logs
 * record).
 */

const BOOT_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The cloud-init `runcmd` entry that POSTs the token to the booted URL, once. */
export function bootLine(bootedUrl: string, bootToken: string): string {
  const body = JSON.stringify({ token: bootToken });
  return `  - [curl, -fsS, -X, POST, -H, "content-type: application/json", -d, ${JSON.stringify(body)}, ${JSON.stringify(bootedUrl)}]`;
}

/**
 * The booted URL and token in a script's call-home line, or `null` when it
 * has none, or when the line is anything but `bootLine`'s exact format with
 * a well-formed token.
 */
export function parseBootLine(
  script: string,
): { url: string; token: string } | null {
  for (const line of script.split("\n")) {
    const m =
      /^ {2}- \[curl, -fsS, -X, POST, -H, "content-type: application\/json", -d, ("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*")\]$/.exec(
        line,
      );
    if (!m) continue;
    try {
      const body: unknown = JSON.parse(JSON.parse(m[1] as string));
      const url: unknown = JSON.parse(m[2] as string);
      const token =
        typeof body === "object" && body !== null && "token" in body
          ? body.token
          : undefined;
      if (typeof url !== "string" || typeof token !== "string") continue;
      if (!BOOT_TOKEN.test(token)) continue;
      if (bootLine(url, token) !== line) continue;
      return { url, token };
    } catch {
      // Not our line.
    }
  }
  return null;
}
