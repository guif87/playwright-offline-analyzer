import { readFileSync, statSync, readdirSync, mkdirSync } from 'node:fs';
import { resolve, extname, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readZip } from './archive/zip.ts';
import { parseNdjson, type TraceEvent } from './archive/ndjson.ts';

function help(): void {
  console.log(`Playwright Offline Analyzer

Commands:
  index <directory-or-zip> [--db <file>]  Index trace ZIPs into SQLite
  help                                   Show this message

Options:
  --db <file>  SQLite database path (default: ./.data/traces.sqlite)`);
}

function findArchives(input: string): string[] {
  const path = resolve(input);
  const stat = statSync(path);
  if (stat.isFile()) {
    if (extname(path).toLowerCase() !== '.zip') throw new Error(`Expected a .zip file: ${path}`);
    return [path];
  }
  if (!stat.isDirectory()) throw new Error(`Not a file or directory: ${path}`);
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => resolve(entry.parentPath ?? path, entry.name))
    .sort();
}

function eventTimestamp(event: TraceEvent): number | null {
  const value = event.timestamp;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function indexArchive(db: DatabaseSync, archivePath: string): { events: number; error?: string } {
  const stat = statSync(archivePath);
  let parsed: TraceEvent[] = [];
  let error: string | undefined;
  try {
    const entries = readZip(readFileSync(archivePath));
    const eventFiles = entries.filter((entry) => entry.name.endsWith('.ndjson'));
    if (eventFiles.length === 0) throw new Error('No .ndjson event files found in archive');
    for (const entry of eventFiles) parsed.push(...parseNdjson(entry.data.toString('utf8'), entry.name));
  } catch (cause) {
    parsed = [];
    error = cause instanceof Error ? cause.message : String(cause);
  }

  const insertTrace = db.prepare(`INSERT INTO traces(path,file_size,modified_at,event_count,title,error)
    VALUES(?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET file_size=excluded.file_size,
    modified_at=excluded.modified_at,indexed_at=CURRENT_TIMESTAMP,event_count=excluded.event_count,
    title=excluded.title,error=excluded.error`);
  insertTrace.run(archivePath, stat.size, stat.mtime.toISOString(), parsed.length,
    parsed.find((event) => typeof event.title === 'string')?.title as string | undefined ?? null, error ?? null);
  const row = db.prepare('SELECT id FROM traces WHERE path=?').get(archivePath) as { id: number };
  db.prepare('DELETE FROM events WHERE trace_id=?').run(row.id);
  const insertEvent = db.prepare('INSERT INTO events(trace_id,ordinal,event_type,timestamp,payload_json) VALUES(?,?,?,?,?)');
  const insertMany = db.transaction((events: TraceEvent[]) => {
    events.forEach((event, ordinal) => insertEvent.run(row.id, ordinal, event.type, eventTimestamp(event), JSON.stringify(event)));
  });
  insertMany(parsed);
  return { events: parsed.length, ...(error ? { error } : {}) };
}

function main(args: string[]): number {
  const command = args[0] ?? 'help';
  if (command === 'help' || command === '--help' || command === '-h') { help(); return 0; }
  if (command !== 'index') { console.error(`Unknown command: ${command}`); help(); return 2; }
  const input = args[1];
  if (!input) { console.error('index requires a directory or ZIP path'); return 2; }
  const dbFlag = args.indexOf('--db');
  const dbPath = resolve(dbFlag >= 0 ? args[dbFlag + 1] ?? '' : '.data/traces.sqlite');
  if (dbFlag >= 0 && !args[dbFlag + 1]) { console.error('--db requires a path'); return 2; }

  let db: DatabaseSync | undefined;
  try {
    const archives = findArchives(input);
    mkdirSync(dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    db.exec(readFileSync(new URL('./db/schema.sql', import.meta.url), 'utf8'));
    let totalEvents = 0;
    let failed = 0;
    for (const archive of archives) {
      const result = indexArchive(db, archive);
      totalEvents += result.events;
      if (result.error) { failed++; console.error(`ERROR ${archive}: ${result.error}`); }
      else console.log(`Indexed ${archive}: ${result.events} events`);
    }
    console.log(`Done: ${archives.length} archives, ${totalEvents} events, ${failed} unreadable`);
    return failed ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    db?.close();
  }
}

process.exitCode = main(process.argv.slice(2));
