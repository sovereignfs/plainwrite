import type { Read } from '../config/env';

/** The operator's limits (DESIGN.md §17), each a setting with a default. Whatever would pass one is refused where it is made. */
export interface Limits {
  /** Projects a person owns. */
  readonly projectsPerPerson: number;
  /** Members of a project, its owner included. */
  readonly projectMembers: number;
  /** Megabytes of one uploaded file. */
  readonly mediaFileMegabytes: number;
  /** Kilobytes of a draft's body. */
  readonly draftBodyKilobytes: number;
  /** Drafts a project holds. */
  readonly projectDrafts: number;
  /** Files one publish writes. */
  readonly publishFiles: number;
}

const LARGEST = 1_000_000;

const LIMITS: readonly { key: keyof Limits; name: string; fallback: number }[] = [
  { key: 'projectsPerPerson', name: 'PLAINWRITE_LIMIT_PROJECTS_PER_PERSON', fallback: 20 },
  { key: 'projectMembers', name: 'PLAINWRITE_LIMIT_PROJECT_MEMBERS', fallback: 50 },
  { key: 'mediaFileMegabytes', name: 'PLAINWRITE_LIMIT_MEDIA_FILE_MB', fallback: 10 },
  { key: 'draftBodyKilobytes', name: 'PLAINWRITE_LIMIT_DRAFT_BODY_KB', fallback: 1024 },
  { key: 'projectDrafts', name: 'PLAINWRITE_LIMIT_PROJECT_DRAFTS', fallback: 1000 },
  { key: 'publishFiles', name: 'PLAINWRITE_LIMIT_PUBLISH_FILES', fallback: 100 },
];

/** The limits, with the defaults where a setting is not given; a wrong one is a problem and keeps its default here. */
export function resolveLimits(read: Read, problems: string[]): Limits {
  const out = {} as { -readonly [K in keyof Limits]: number };
  for (const { key, name, fallback } of LIMITS) {
    const raw = read(name);
    out[key] = fallback;
    if (raw === undefined) continue;
    const parsed = Number(raw);
    if (!/^\d+$/.test(raw) || parsed < 1 || parsed > LARGEST) {
      problems.push(`${name} is a whole number from 1 to ${LARGEST}.`);
    } else out[key] = parsed;
  }
  return out;
}
