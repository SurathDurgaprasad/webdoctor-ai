import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BROKEN_SITE = path.join(ROOT, 'fixtures', 'broken-site');
export const CLEAN_SITE = path.join(ROOT, 'fixtures', 'clean-site');
