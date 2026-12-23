import { z } from 'zod';

export const IntermediateSupplySchema = z.enum(['AC', 'DC']);
export const IntermediateFeedTopologySchema = z.enum(['3P_WYE', '3P_DELTA', '1P_AC', 'DC']);
export const TopologySourceSchema = z.enum(['explicit', 'inferred', 'override']);
export const ObjectStatusSchema = z.enum(['active', 'planned', 'offline', 'decommissioning']);
export const ComplianceProfileSchema = z.enum(['NEC_80', 'IEC_100', 'BS7671', 'IS732']);
export const IntermediateBreakerTechSchema = z.enum(['hydraulic-magnetic', 'thermal-magnetic']);
export const IntermediateFailoverBehaviorSchema = z.enum([
  'seamless',
  'cold-redundancy',
  'hard-shutdown',
  'gpu-power-brake',
]);
export const IntermediateDrawSourceSchema = z.enum([
  'allocated_draw',
  'maximum_draw',
  'config_context',
  'catalog_match',
  'fallback_assumption',
  'virtual',
]);
export const IntermediateLegSchema = z.enum(['L1', 'L2', 'L3', 'L12', 'L23', 'L31', 'A', 'B', 'C', 'DC']);

export const IntermediateSourceMetaSchema = z.object({
  platform: z.string().min(1),
  version: z.string().min(1).optional(),
  branch: z.string().min(1).optional(),
  rack_id: z.union([z.number().int(), z.string()]).optional(),
  rack_name: z.string().min(1),
  include_planned: z.boolean().default(true),
});

export const IntermediateFeedSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  supply: IntermediateSupplySchema,
  topology: IntermediateFeedTopologySchema,
  topology_source: TopologySourceSchema.default('inferred'),
  voltage_v: z.number().finite(),
  amperage_a: z.number().finite().positive(),
  neutral_rating_a: z.number().finite().nonnegative().optional(),
  max_utilization_pct: z.number().finite().positive().max(100).default(80),
  feed_group: z.string().min(1).default('A'),
  status: ObjectStatusSchema.default('active'),
  transfer_switch_type: z.enum(['ATS', 'STS', 'NONE']).optional(),
});

export const IntermediateBreakerSchema = z.object({
  id: z.string().min(1),
  leg: IntermediateLegSchema,
  rating_a: z.number().finite().positive(),
});

export const IntermediateOutletSchema = z.object({
  name: z.string().min(1),
  leg: IntermediateLegSchema,
  breaker_id: z.string().min(1).nullable().optional(),
  socket_type: z.string().min(1).default('C13/C15/C19/C21'),
});

export const IntermediatePduSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  upstream_type: z.enum(['feed', 'pdu', 'virtual']).default('feed'),
  upstream_id: z.string().min(1).nullable().optional(),
  upstream_outlet_name: z.string().min(1).nullable().optional(),
  upstream_breaker_id: z.string().min(1).nullable().optional(),
  vendor_profile: z.string().min(1).nullable().optional(),
  breaker_tech: IntermediateBreakerTechSchema.default('hydraulic-magnetic'),
  neutral_rating_a: z.number().finite().nonnegative().optional(),
  rated_amps: z.number().finite().positive(),
  status: ObjectStatusSchema.default('active'),
  breakers: z.array(IntermediateBreakerSchema).default([]),
  outlets: z.array(IntermediateOutletSchema).default([]),
});

export const IntermediatePsuSchema = z.object({
  port_id: z.string().min(1),
  pdu_id: z.string().min(1).nullable().optional(),
  outlet_name: z.string().min(1).nullable().optional(),
  leg: IntermediateLegSchema.nullable().optional(),
  breaker_id: z.string().min(1).nullable().optional(),
  draw_w: z.number().finite().nonnegative(),
  power_factor: z.number().finite().min(0.5).max(1.0).default(0.95),
  third_harmonic_ratio: z.number().finite().min(0).max(0.6).default(0.15),
  draw_source: IntermediateDrawSourceSchema.default('allocated_draw'),
});

export const IntermediateDeviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: ObjectStatusSchema.default('active'),
  u_position: z.number().int().min(1).max(60).nullable().optional(),
  u_height: z.number().int().min(0).max(42).default(1),
  failover_behavior: IntermediateFailoverBehaviorSchema.default('seamless'),
  min_psus_required: z.number().int().min(1).default(1),
  failover_load_factor: z.number().finite().min(0).max(1.0).default(1.0),
  plug_type: z.enum(['C13', 'C15', 'C19', 'C21']).nullable().optional(),
  psus: z.array(IntermediatePsuSchema).default([]),
});

export const IntermediateUnmodeledNodeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.string().min(1),
  reason: z.string().min(1),
  remediation_hint: z.string().optional(),
});

export const IntermediateNoticeSchema = z.object({
  code: z.string().min(1),
  severity: z.enum(['info', 'warning', 'error']).default('warning'),
  message: z.string().min(1),
  node_id: z.string().optional(),
});

export const IntermediatePduTelemetrySchema = z.object({
  pdu_id: z.string().min(1),
  source: z.enum(['diode', 'assurance', 'snmp', 'redfish', 'prometheus', 'manual']).default('diode'),
  captured_at: z.string().min(1),
  phase_amps: z
    .object({
      L1: z.number().finite().nonnegative().optional(),
      L2: z.number().finite().nonnegative().optional(),
      L3: z.number().finite().nonnegative().optional(),
      neutral: z.number().finite().nonnegative().optional(),
      DC: z.number().finite().nonnegative().optional(),
    })
    .default({}),
  total_active_w: z.number().finite().nonnegative().optional(),
  outlet_watts: z.record(z.string(), z.number().finite().nonnegative()).optional(),
});

export const IntermediateOrv3PowerShelfSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  feed_group: z.string().min(1).default('A'),
  rated_kw: z.number().finite().positive(),
  efficiency: z.number().finite().min(0.5).max(1.0).default(0.96),
  redundancy: z.enum(['N+1', 'N+N']).default('N+1'),
  bbu_shelf_kw: z.number().finite().nonnegative().optional(),
  bbu_runtime_sec: z.number().finite().nonnegative().optional(),
  status: ObjectStatusSchema.default('active'),
});

export const IntermediateOrv3BusbarSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nominal_voltage_v: z.number().finite().positive().default(50),
  rated_amps: z.number().finite().min(600).max(1400),
  busbar_zones: z.number().int().min(1).default(1),
  power_shelves: z.array(IntermediateOrv3PowerShelfSchema).default([]),
  it_gear_loads: z
    .array(
      z.object({
        device_id: z.string().min(1),
        name: z.string().min(1),
        draw_w: z.number().finite().nonnegative(),
        busbar_zone: z.number().int().min(1).optional(),
      })
    )
    .default([]),
});

export const IntermediateCoolingCduSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rated_cooling_kw: z.number().finite().positive(),
  pump_power_w: z.number().finite().nonnegative().default(0),
  dual_fed: z.boolean().default(false),
  feed_groups: z.array(z.string().min(1)).default([]),
  thermal_ride_through_sec: z.number().finite().nonnegative().default(30),
  ups_backed: z.boolean().default(false),
  served_rack_ids: z.array(z.string().min(1)).default([]),
});

export const IntermediateTopologySchema = z.object({
  schema_version: z.literal('1.0'),
  source: IntermediateSourceMetaSchema,
  compliance_profile: ComplianceProfileSchema.default('NEC_80'),
  ambient_temp_c: z.number().finite().min(-10).max(85).default(35),
  cable_derating_factor: z.number().finite().min(0.5).max(1.0).default(1.0),
  feeds: z.array(IntermediateFeedSchema).default([]),
  pdus: z.array(IntermediatePduSchema).default([]),
  devices: z.array(IntermediateDeviceSchema).default([]),
  unmodeled_nodes: z.array(IntermediateUnmodeledNodeSchema).default([]),
  warnings: z.array(IntermediateNoticeSchema).default([]),
  advisories: z.array(IntermediateNoticeSchema).default([]),
  telemetry: z.array(IntermediatePduTelemetrySchema).default([]),
  orv3_busbars: z.array(IntermediateOrv3BusbarSchema).default([]),
  cooling_cdus: z.array(IntermediateCoolingCduSchema).default([]),
});

export type IntermediateTopology = z.infer<typeof IntermediateTopologySchema>;
export type IntermediateFeed = z.infer<typeof IntermediateFeedSchema>;
export type IntermediatePdu = z.infer<typeof IntermediatePduSchema>;
export type IntermediateDevice = z.infer<typeof IntermediateDeviceSchema>;
export type IntermediatePsu = z.infer<typeof IntermediatePsuSchema>;
export type IntermediateLeg = z.infer<typeof IntermediateLegSchema>;
export type IntermediateNotice = z.infer<typeof IntermediateNoticeSchema>;
export type IntermediateUnmodeledNode = z.infer<typeof IntermediateUnmodeledNodeSchema>;
export type IntermediatePduTelemetry = z.infer<typeof IntermediatePduTelemetrySchema>;
export type IntermediateOrv3PowerShelf = z.infer<typeof IntermediateOrv3PowerShelfSchema>;
export type IntermediateOrv3Busbar = z.infer<typeof IntermediateOrv3BusbarSchema>;
export type IntermediateCoolingCdu = z.infer<typeof IntermediateCoolingCduSchema>;

export function parseIntermediateTopology(raw: unknown): IntermediateTopology {
  return IntermediateTopologySchema.parse(raw);
}
