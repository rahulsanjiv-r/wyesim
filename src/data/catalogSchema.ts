import { z } from 'zod';

export const PlugTypeSchema = z.enum(['C13', 'C15', 'C19', 'C21']);

export const OutletSocketTypeSchema = z.enum([
  'C13',
  'C13/C15',
  'C13/C15/C19',
  'C19',
  'C19/C21',
  'C13/C15/C19/C21',
]);

export const PhaseIdSchema = z.enum(['L1', 'L2', 'L3']);

export const DeviceCategorySchema = z.enum(['compute', 'storage', 'network']);

export const FailoverBehaviorSchema = z.enum([
  'seamless',
  'cold-redundancy',
  'hard-shutdown',
  'gpu-power-brake',
]);

export const PhaseLayoutSchema = z.enum(['alternating', 'banked']);

export const BreakerTechSchema = z.enum(['hydraulic-magnetic', 'thermal-magnetic']);

const BaseCatalogFields = {
  schemaVersion: z
    .string()
    .regex(/^1\.[0-9]+$/, 'schemaVersion must match "1.x" (e.g., "1.0")'),
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'id must be a lowercase alphanumeric/hyphen slug'),
  model: z.string().trim().min(2, 'model must be at least 2 characters'),
  vendor: z.string().trim().min(2, 'vendor must be at least 2 characters'),
  datasheet_url: z
    .string()
    .regex(/^https:\/\/.+/, 'datasheet_url must be a valid https:// URL'),
};

export const ServerCatalogSchema = z
  .object({
    ...BaseCatalogFields,
    kind: z.literal('server'),
    category: DeviceCategorySchema,
    uHeight: z.number().int().min(1).max(42),
    maxWatts: z.number().positive().max(60000),
    typicalWatts: z.number().positive().max(60000),
    powerFactor: z.number().min(0.7).max(1.0),
    psuCount: z.number().int().min(1).max(12),
    psusPerFeed: z.number().int().min(1).max(6),
    minPsusRequired: z.number().int().min(1).max(12),
    plug: PlugTypeSchema,
    failoverBehavior: FailoverBehaviorSchema,
    failoverLoadFactor: z.number().min(0).max(1.0),
    defaultThirdHarmonicRatio: z.number().min(0).max(0.6),
    notes: z.string().min(1),
  })
  .superRefine((data, ctx) => {
    if (data.typicalWatts > data.maxWatts) {
      ctx.addIssue({
        code: 'custom',
        path: ['typicalWatts'],
        message: 'typicalWatts must be <= maxWatts.',
      });
    }
    if (data.minPsusRequired > data.psuCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['minPsusRequired'],
        message: 'minPsusRequired must be <= psuCount.',
      });
    }
  });

export const PduBranchCatalogSchema = z
  .object({
    id: z.string().regex(/^B[0-9]+$/, 'Branch id must match B1..B12'),
    label: z.string().trim().min(1, 'Branch label is required'),
    phase: PhaseIdSchema,
    ratedAmps: z.number().positive().max(100),
    outletCount: z.number().int().min(1).max(24),
    outletTypes: z.array(OutletSocketTypeSchema).min(1),
  })
  .superRefine((branch, ctx) => {
    if (branch.outletTypes.length !== branch.outletCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['outletTypes'],
        message: `Branch ${branch.id} outletTypes length (${branch.outletTypes.length}) must match outletCount (${branch.outletCount}).`,
      });
    }
  });

export const PduCatalogSchema = z.object({
  ...BaseCatalogFields,
  kind: z.literal('pdu'),
  capacityKva: z.number().positive().max(120),
  ratedAmps: z.number().positive().max(200),
  neutralRatedAmps: z.number().positive().max(200),
  phaseLayout: PhaseLayoutSchema,
  breakerTech: BreakerTechSchema,
  inputPlug: z.string().min(2),
  outletSummary: z.string().min(2),
  branches: z.array(PduBranchCatalogSchema).min(3, 'PDU must define at least 3 branches'),
});

export const CatalogEntrySchema = z.discriminatedUnion('kind', [
  ServerCatalogSchema,
  PduCatalogSchema,
]);

export type RawServerCatalogEntry = z.infer<typeof ServerCatalogSchema>;
export type RawPduCatalogEntry = z.infer<typeof PduCatalogSchema>;
export type RawCatalogEntry = z.infer<typeof CatalogEntrySchema>;

/**
 * Generates a standard Draft 2020-12 JSON Schema artifact directly from
 * the authoritative Zod CatalogEntrySchema (single source of truth).
 */
export function generateCatalogJsonSchema(): Record<string, unknown> {
  const generated = z.toJSONSchema(CatalogEntrySchema, {
    target: 'draft-2020-12',
    unrepresentable: 'any',
  }) as Record<string, unknown>;

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://github.com/wyesim/wyesim/blob/main/catalog/schema.json',
    title: 'Wyesim Hardware Catalog Entry (Server or Rack PDU)',
    description:
      'Auto-generated from src/data/catalogSchema.ts (Zod single source of truth). Every hardware contribution must include schemaVersion and a manufacturer https:// datasheet_url.',
    ...generated,
  };
}
