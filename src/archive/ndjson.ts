export type TraceEvent = Record<string, unknown> & { type: string; timestamp?: number };

/** Parses Playwright's newline-delimited trace event files with line-aware errors. */
export function parseNdjson(text: string, source = '<memory>'): TraceEvent[] {
  const result: TraceEvent[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new Error(`${source}:${i + 1}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
    }
    if (value === null || Array.isArray(value) || typeof value !== 'object') throw new Error(`${source}:${i + 1}: expected a JSON object`);
    if (typeof (value as Record<string, unknown>).type !== 'string') throw new Error(`${source}:${i + 1}: event is missing string field "type"`);
    result.push(value as TraceEvent);
  }
  return result;
}
