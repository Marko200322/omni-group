import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { config } from '../../../config';

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Issued and signed contract PDFs on disk (`CONTRACT_DOCUMENTS_DIR`, a persistent volume in
 * production). Stored paths are relative to the root so the volume can move.
 */
export class OrderDocumentStore {
  constructor(private readonly root = () => path.resolve(config.contracts.storageDir)) {}

  async save(userId: string, filename: string, buffer: Buffer): Promise<string> {
    const rel = path.join(safeSegment(userId), safeSegment(filename));
    const abs = this.resolve(rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, buffer, { flag: 'wx' }).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
      const existing = await fs.readFile(abs);
      if (!existing.equals(buffer)) throw new Error(`Refusing to overwrite stored document ${rel}`);
    });
    return rel;
  }

  read(rel: string): Promise<Buffer> {
    return fs.readFile(this.resolve(rel));
  }

  private resolve(rel: string): string {
    const root = this.root();
    const abs = path.resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('Document path escapes the store');
    return abs;
  }
}

function safeSegment(value: string): string {
  const s = value.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 160);
  if (!s) throw new Error('Empty document path segment');
  return s;
}
