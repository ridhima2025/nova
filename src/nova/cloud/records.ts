import { defaults, emptyData, type Data, type Journey, type Post, type Profile, type SavedInfo } from '../model';

const tables = ['profiles', 'preferences', 'trusted_contacts', 'journeys', 'check_ins', 'trips',
  'travel_checklist', 'saved_travel_info', 'circle_posts', 'circle_comments', 'circle_reactions',
  'circle_reports', 'circle_blocks'] as const;
type Table = typeof tables[number];
type Row = Record<string, unknown>;
export type Records = Record<Table, Record<string, Row>>;
export type Patch = Partial<Record<Table, Record<string, Row | null>>>;
export type Snapshot = { revision: number; records: Records };

export function emptyRecords(): Records {
  return Object.fromEntries(tables.map(table => [table, Object.create(null)])) as Records;
}
export function project(data: Data): Records {
  const result = emptyRecords();
  if (data.profile) {
    const { name, phone, country } = data.profile;
    result.profiles.profile = { name, phone, country };
  }
  result.preferences.preferences = { ...data.preferences };
  for (const item of data.contacts) result.trusted_contacts[item.id] = { ...item };
  for (const { location: _location, escalationHandoffs: _handoffs, cloudMonitor: _cloudMonitor, checkIns, ...item } of data.journeys) {
    result.journeys[item.id] = item;
    for (const at of checkIns) result.check_ins[JSON.stringify([item.id, at])] = { parentId: item.id, at };
  }
  for (const item of data.trips) result.trips[item.id] = { ...item };
  for (const item of data.checklist) result.travel_checklist[item.id] = { ...item };
  for (const { file: _file, ...item } of data.saved) result.saved_travel_info[item.id] = item;
  for (const { comments, liked, reported, photo: _photo, ...item } of data.posts) {
    result.circle_posts[item.id] = item;
    for (const comment of comments) result.circle_comments[JSON.stringify([item.id, comment.id])] = { ...comment, parentId: item.id };
    if (liked) result.circle_reactions[item.id] = { parentId: item.id };
    if (reported) result.circle_reports[item.id] = { parentId: item.id };
  }
  for (const author of data.blockedAuthors) result.circle_blocks[author] = { author };
  return result;
}

export function restore(rows: Records, local: Data): Data {
  const all = <T,>(table: Table) => Object.values(rows[table]) as T[];
  const profile = rows.profiles.profile as Profile | undefined;
  const contacts = all<Data['contacts'][number]>('trusted_contacts');
  const contactIds = new Set(contacts.map(item => item.id));
  return {
    ...local, contacts, profile: profile ? { ...profile, photo: local.profile?.photo } : null,
    preferences: { ...defaults, ...rows.preferences.preferences },
    journeys: all<Journey>('journeys').map(item => ({
      ...item, location: local.journeys.find(journey => journey.id === item.id)?.location,
      escalationHandoffs: local.journeys.find(journey => journey.id === item.id)?.escalationHandoffs,
      cloudMonitor: local.journeys.find(journey => journey.id === item.id)?.cloudMonitor,
      contactIds: item.contactIds.filter(id => contactIds.has(id)),
      checkIns: all<{ parentId: string; at: number }>('check_ins').filter(row => row.parentId === item.id).map(row => row.at).sort((a, b) => a - b),
    })).sort((a, b) => a.startedAt - b.startedAt),
    trips: all('trips'), checklist: all('travel_checklist'),
    saved: all<SavedInfo>('saved_travel_info').map(item => ({ ...item, file: local.saved.find(saved => saved.id === item.id)?.file })),
    posts: all<Post>('circle_posts').map(item => ({
      ...item, photo: local.posts.find(post => post.id === item.id)?.photo,
      liked: Object.hasOwn(rows.circle_reactions, item.id), reported: Object.hasOwn(rows.circle_reports, item.id),
      comments: all<{ parentId: string; id: string; text: string }>('circle_comments')
        .filter(comment => comment.parentId === item.id).map(({ id, text }) => ({ id, text })),
    })).sort((a, b) => a.createdAt - b.createdAt),
    blockedAuthors: all<{ author: string }>('circle_blocks').map(item => item.author),
  };
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Row, right = b as Row;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && equal(left[key], right[key]));
}

export class SyncConflict extends Error {
  constructor(readonly records: string[]) { super('Cloud and device edits overlap. Both copies are preserved.'); }
}

export function merge(base: Records, local: Records, remote: Records): Records {
  const result = emptyRecords();
  const conflicts: string[] = [];
  for (const table of tables) {
    const ids = new Set([...Object.keys(base[table]), ...Object.keys(local[table]), ...Object.keys(remote[table])]);
    for (const id of ids) {
      const [before, ours, theirs] = [base[table][id], local[table][id], remote[table][id]];
      if (!equal(ours, before) && !equal(theirs, before) && !equal(ours, theirs)) {
        conflicts.push(table + '/' + id);
        continue;
      }
      const next = equal(ours, before) ? theirs : ours;
      if (next !== undefined) result[table][id] = next;
    }
  }
  for (const [child, parent] of [
    ['check_ins', 'journeys'], ['circle_comments', 'circle_posts'],
    ['circle_reactions', 'circle_posts'], ['circle_reports', 'circle_posts'],
  ] as const) {
    for (const [id, row] of Object.entries(result[child])) {
      if (typeof row.parentId !== 'string' || !Object.hasOwn(result[parent], row.parentId)) conflicts.push(child + '/' + id);
    }
  }
  if (conflicts.length) throw new SyncConflict(conflicts);
  return result;
}

export function diff(before: Records, after: Records): Patch {
  const result: Patch = {};
  for (const table of tables) {
    for (const id of new Set([...Object.keys(before[table]), ...Object.keys(after[table])])) {
      if (!equal(before[table][id], after[table][id])) (result[table] ??= Object.create(null))[id] = after[table][id] ?? null;
    }
  }
  return result;
}

// Built-in defaults should not overwrite another device's edits or deletions.
export function withoutDefaults(data: Data) {
  const result = project(data);
  const seeds = project(emptyData());
  for (const table of ['preferences', 'travel_checklist'] as const) {
    for (const id of Object.keys(seeds[table])) if (equal(result[table][id], seeds[table][id])) delete result[table][id];
  }
  return result;
}

export function normalize(snapshot: Snapshot): Snapshot {
  if (!Number.isSafeInteger(snapshot?.revision) || snapshot.revision < 0) throw new Error('Invalid cloud revision.');
  const result = emptyRecords();
  for (const table of tables) {
    const values = snapshot.records?.[table];
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Invalid cloud collection.');
    for (const [id, row] of Object.entries(values)) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid cloud record.');
      result[table][id] = row;
    }
  }
  return { revision: snapshot.revision, records: result };
}
