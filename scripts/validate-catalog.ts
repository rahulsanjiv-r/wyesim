import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  CatalogEntrySchema,
  generateCatalogJsonSchema,
} from '../src/data/catalogSchema';

export interface ValidationIssue {
  file: string;
  message: string;
}

export function validateCatalogEntry(
  data: unknown,
  fileLabel: string
): ValidationIssue[] {
  const result = CatalogEntrySchema.safeParse(data);
  if (result.success) {
    return [];
  }
  return result.error.issues.map((issue) => {
    const fieldPath = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    return {
      file: fileLabel,
      message: `${fieldPath}${issue.message}`,
    };
  });
}

export function validateCatalogDirectory(catalogRoot: string): {
  checkedFiles: number;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  let checkedFiles = 0;

  for (const sub of ['servers', 'pdus']) {
    const dir = path.join(catalogRoot, sub);
    if (!fs.existsSync(dir)) {
      issues.push({ file: dir, message: 'Missing required catalog subdirectory.' });
      continue;
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const rel = path.relative(catalogRoot, fullPath);
      checkedFiles++;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        issues.push(...validateCatalogEntry(parsed, rel));
      } catch (err) {
        issues.push({
          file: rel,
          message: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  return { checkedFiles, issues };
}

export function writeCompiledCatalogJsonSchema(catalogRoot: string): string {
  const outPath = path.join(catalogRoot, 'schema.json');
  const schema = generateCatalogJsonSchema();
  fs.writeFileSync(outPath, `${JSON.stringify(schema, null, 2)}\n`, 'utf8');
  return outPath;
}

const isCliEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'catalog');
  if (process.argv.includes('--emit-schema')) {
    const written = writeCompiledCatalogJsonSchema(root);
    console.log(`Generated JSON Schema from Zod contract -> ${path.relative(process.cwd(), written)}`);
  }

  const { checkedFiles, issues } = validateCatalogDirectory(root);
  if (issues.length > 0) {
    console.error(`Catalog validation FAILED (${issues.length} issue(s) across ${checkedFiles} files):`);
    for (const issue of issues) {
      console.error(`  - [${issue.file}] ${issue.message}`);
    }
    process.exit(1);
  }
  console.log(`Catalog validation PASSED via Zod (${checkedFiles} verified hardware SKUs, schemaVersion 1.0).`);
}
