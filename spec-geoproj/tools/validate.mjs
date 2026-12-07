// GeoProj validator CLI. Usage: node validate.mjs <project-folder>
import fs from 'node:fs';
import path from 'node:path';
import { validateManifest } from './validate-core.mjs';
export { validateManifest };
export function validateFolder(dir) {
  const mp = path.join(dir, 'project.json');
  if (!fs.existsSync(mp)) return { errors: ['project.json missing'], warnings: [] };
  let m;
  try { m = JSON.parse(fs.readFileSync(mp, 'utf8')); } catch (e) { return { errors: ['project.json is not valid JSON: ' + e.message], warnings: [] }; }
  const rfs = (p, sizeOnly) => {
    const f = path.join(dir, p);
    if (!fs.existsSync(f)) return null;
    return sizeOnly ? fs.statSync(f).size : JSON.parse(fs.readFileSync(f, 'utf8'));
  };
  return validateManifest(m, rfs);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { errors, warnings } = validateFolder(process.argv[2] || '.');
  warnings.forEach((w) => console.log('WARN ', w));
  errors.forEach((e) => console.log('ERROR', e));
  console.log(errors.length ? `INVALID (${errors.length} errors)` : 'VALID');
  process.exit(errors.length ? 1 : 0);
}
