/** When to keep an earlier version, and which old ones to let go. No file access here. */
import type { EditorSnapshot, JSONContent } from '@/editor';
import type { VersionKind, VersionSummary } from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Editing within this time of the last version belongs to it. */
const SPACING = 10 * MINUTE;

/** `20261230T201530123Z-auto`: sorts by time and is a valid file name. A conflict adds its tab. */
const VERSION_ID = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z-(auto|restored|conflict|named)(?:-[0-9a-f-]{36})?$/;

export function versionId(at: Date, kind: VersionKind, tab?: string): string {
  return `${at.toISOString().replace(/[-:.]/g, '')}-${kind}${tab ? `-${tab}` : ''}`;
}

export function parseVersionId(id: string): VersionSummary | null {
  const match = VERSION_ID.exec(id);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, ms, kind] = match;
  return { id, savedAt: `${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`, kind: kind as VersionKind };
}

export function shouldKeep(before: EditorSnapshot, after: EditorSnapshot, lastKeptAt: string, now: Date): boolean {
  if (isBlank(before.doc)) return false;
  return now.getTime() - Date.parse(lastKeptAt) >= SPACING || isMostlyReplaced(before.doc, after.doc);
}

function isBlank(node: JSONContent): boolean {
  if (node.text?.trim() || ['figure', 'inlineMath', 'blockMath'].includes(node.type ?? '')) return false;
  return (node.content ?? []).every(isBlank);
}

/** True when an import, or deleting everything, left less than half of the blocks. */
function isMostlyReplaced(before: JSONContent, after: JSONContent): boolean {
  const blocks = before.content ?? [];
  const kept = new Set((after.content ?? []).map((block) => JSON.stringify(block)));
  return blocks.length > 1 && blocks.filter((block) => kept.has(JSON.stringify(block))).length < blocks.length / 2;
}

/** Automatic versions thin out with age: all for a day, one an hour for a week, then one a day. */
export function expired(versions: readonly VersionSummary[], now: Date): VersionSummary[] {
  const seen = new Set<string>();
  return versions
    .filter(({ kind }) => kind === 'auto')
    .sort((a, b) => b.id.localeCompare(a.id))
    .filter(({ savedAt }) => {
      const at = Date.parse(savedAt);
      const age = now.getTime() - at;
      if (age < DAY) return false;
      const slot = age < 7 * DAY ? `h${Math.floor(at / HOUR)}` : `d${Math.floor(at / DAY)}`;
      if (seen.has(slot)) return true;
      seen.add(slot);
      return false;
    });
}
