import type { ComponentType } from 'react';
import type { SiteCompany } from '@/lib/site-company';
import { B2B_TERMS_VERSION } from '@/lib/b2b-buyer';
import Terms20270205 from './2027-02-05';

export type ArchivedTerms = {
  version: string;
  /** ISO date shown as "Last updated"; equals the version. */
  updated: string;
  sha256: string;
  Body: ComponentType<{ company: SiteCompany }>;
};

/**
 * Every B2B terms version buyers have accepted, newest first. Add a new file and entry for new
 * wording; never edit an archived file (its hash is stored with each acceptance).
 */
export const TERMS_ARCHIVE: readonly ArchivedTerms[] = [
  {
    version: '2027-02-05',
    updated: '2027-02-05',
    sha256: '61218eedd819445b5a6c1bb333a2550d9989f7769bd82ee814dfb0f028164376',
    Body: Terms20270205,
  },
];

export function archivedTerms(version: string): ArchivedTerms | undefined {
  return TERMS_ARCHIVE.find((t) => t.version === version);
}

export function currentTerms(): ArchivedTerms {
  const current = archivedTerms(B2B_TERMS_VERSION);
  if (!current) throw new Error(`B2B terms ${B2B_TERMS_VERSION} missing from TERMS_ARCHIVE`);
  return current;
}
