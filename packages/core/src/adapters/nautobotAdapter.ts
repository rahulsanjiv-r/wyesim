import {
  IntermediateDevice,
  IntermediateFeed,
  IntermediatePdu,
  IntermediateTopology,
  IntermediateTopologySchema,
} from '../schema/intermediateSchema';
import { ComplianceProfile } from '../types/power';

export const NAUTOBOT_RACK_GRAPHQL_QUERY = `
query WyesimRackTopology($rackId: ID!) {
  rack(id: $rackId) {
    id
    name
    status { name }
    power_feeds {
      id
      name
      status { name }
      type
      supply
      phase
      voltage
      amperage
      max_utilization
      power_panel { id name }
    }
    devices {
      id
      name
      position
      status { name }
      role { name }
      device_type { model u_height manufacturer { name } }
      power_ports {
        id
        name
        allocated_draw
        maximum_draw
        connected_endpoint {
          __typename
          ... on PowerOutletType { id name feed_leg device { id name } }
          ... on PowerFeedType { id name }
        }
      }
      power_outlets {
        id
        name
        feed_leg
      }
    }
  }
}
`.trim();

interface NautobotStatus {
  name?: string;
}

interface NautobotRawResponse {
  data?: {
    rack?: {
      id?: string;
      name?: string;
      power_feeds?: Array<{
        id: string;
        name: string;
        status?: NautobotStatus;
        supply?: string;
        phase?: string;
        voltage?: number;
        amperage?: number;
        max_utilization?: number;
        power_panel?: { id?: string; name?: string };
      }>;
      devices?: Array<{
        id: string;
        name: string;
        position?: number | null;
        status?: NautobotStatus;
        role?: { name?: string };
        device_type?: { model?: string; u_height?: number };
        power_ports?: Array<{
          id: string;
          name: string;
          allocated_draw?: number | null;
          maximum_draw?: number | null;
          connected_endpoint?: {
            __typename?: string;
            id?: string;
            name?: string;
            feed_leg?: string | null;
            device?: { id?: string; name?: string };
          } | null;
        }>;
        power_outlets?: Array<{
          id: string;
          name: string;
          feed_leg?: string | null;
        }>;
      }>;
    };
  };
  rack?: NonNullable<NautobotRawResponse['data']>['rack'];
}

function statusFrom(raw?: NautobotStatus): 'active' | 'planned' | 'offline' | 'decommissioning' {
  const s = (raw?.name ?? 'active').toLowerCase();
  if (s === 'planned' || s === 'offline' || s === 'decommissioning') return s;
  return 'active';
}

function mapLeg(raw: string | null | undefined, topo: IntermediateFeed['topology']): 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC' {
  if (topo === 'DC') return 'DC';
  const u = (raw ?? 'A').toUpperCase();
  if (u === 'L1' || u === 'L2' || u === 'L3' || u === 'L12' || u === 'L23' || u === 'L31') return u;
  if (topo === '3P_DELTA') return u === 'B' ? 'L23' : u === 'C' ? 'L31' : 'L12';
  return u === 'B' ? 'L2' : u === 'C' ? 'L3' : 'L1';
}

function inferFeedGroup(name: string, idx: number): string {
  const upper = name.toUpperCase();
  for (const [token, grp] of [
    ['FEED-C', 'C'],
    ['FEED C', 'C'],
    ['PANEL-C', 'C'],
    ['PANEL C', 'C'],
    ['FEED-B', 'B'],
    ['FEED B', 'B'],
    ['PANEL-B', 'B'],
    ['PANEL B', 'B'],
    ['FEED-A', 'A'],
    ['FEED A', 'A'],
    ['PANEL-A', 'A'],
    ['PANEL A', 'A'],
  ] as const) {
    if (upper.includes(token)) return grp;
  }
  if (upper.endsWith('-C') || upper.endsWith(' C')) return 'C';
  if (upper.endsWith('-B') || upper.endsWith(' B')) return 'B';
  if (upper.endsWith('-A') || upper.endsWith(' A')) return 'A';
  return (['A', 'B', 'C'] as const)[idx % 3];
}

export function nautobotGraphqlToIntermediate(
  raw: NautobotRawResponse,
  options: { branch?: string; complianceProfile?: ComplianceProfile; includePlanned?: boolean; version?: string } = {}
): IntermediateTopology {
  const rack = raw.data?.rack ?? raw.rack;
  if (!rack) {
    throw new Error('Nautobot GraphQL response is missing data.rack.');
  }

  const feeds: IntermediateFeed[] = (rack.power_feeds ?? []).map((f, idx) => {
    const supply = (f.supply ?? 'AC').toUpperCase() === 'DC' ? 'DC' : 'AC';
    const voltageV = Math.abs(f.voltage ?? 415);
    const phase = (f.phase ?? 'three-phase').toLowerCase();
    const topology: IntermediateFeed['topology'] =
      supply === 'DC'
        ? 'DC'
        : phase.includes('single')
        ? '1P_AC'
        : voltageV >= 190 && voltageV <= 250
        ? '3P_DELTA'
        : '3P_WYE';
    const fullName = f.power_panel?.name ? `${f.power_panel.name} / ${f.name}` : f.name;
    const feedGroup = inferFeedGroup(fullName, idx);
    return {
      id: `feed-${f.id}`,
      name: fullName,
      supply,
      topology,
      topology_source: 'inferred',
      voltage_v: voltageV,
      amperage_a: Math.max(1, f.amperage ?? 60),
      neutral_rating_a: Math.max(0, f.amperage ?? 60),
      max_utilization_pct: f.max_utilization ?? 80,
      feed_group: feedGroup,
      status: statusFrom(f.status),
    };
  });

  const feedMap = new Map(feeds.map((f) => [f.id, f]));
  const rawDevices = rack.devices ?? [];
  const pduIds = new Set<string>();
  const pdus: IntermediatePdu[] = [];
  const devices: IntermediateDevice[] = [];

  for (const d of rawDevices) {
    const outlets = d.power_outlets ?? [];
    const role = (d.role?.name ?? '').toLowerCase();
    if (outlets.length === 0 && !role.includes('pdu')) continue;
    pduIds.add(d.id);

    let upstreamId: string | null = null;
    let feedTopo: IntermediateFeed['topology'] = '3P_WYE';
    for (const pp of d.power_ports ?? []) {
      const ep = pp.connected_endpoint;
      if (ep?.__typename === 'PowerFeedType' && ep.id) {
        upstreamId = `feed-${ep.id}`;
        feedTopo = feedMap.get(upstreamId)?.topology ?? '3P_WYE';
        break;
      }
    }

    const breakers = new Map<string, { id: string; leg: 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC'; rating_a: number }>();
    const outJson = outlets.map((o, idx) => {
      const leg = mapLeg(o.feed_leg, feedTopo);
      const brId = `B${(idx % 6) + 1}`;
      if (!breakers.has(brId)) breakers.set(brId, { id: brId, leg, rating_a: 20 });
      return { name: o.name, leg, breaker_id: brId, socket_type: 'C13/C15/C19/C21' };
    });

    pdus.push({
      id: `pdu-${d.id}`,
      name: d.name,
      upstream_type: 'feed',
      upstream_id: upstreamId,
      upstream_outlet_name: null,
      upstream_breaker_id: null,
      vendor_profile: null,
      breaker_tech: 'hydraulic-magnetic',
      neutral_rating_a: feedMap.get(upstreamId ?? '')?.amperage_a ?? 60,
      rated_amps: feedMap.get(upstreamId ?? '')?.amperage_a ?? 60,
      status: statusFrom(d.status),
      breakers: Array.from(breakers.values()),
      outlets: outJson,
    });
  }

  for (const d of rawDevices) {
    if (pduIds.has(d.id)) continue;
    const psus = (d.power_ports ?? [])
      .filter((pp) => pp.connected_endpoint?.__typename === 'PowerOutletType' && pp.connected_endpoint.device?.id)
      .map((pp) => {
        const ep = pp.connected_endpoint!;
        const pduId = `pdu-${ep.device!.id}`;
        const pdu = pdus.find((p) => p.id === pduId);
        const out = pdu?.outlets.find((o) => o.name === ep.name);
        return {
          port_id: pp.name,
          pdu_id: pduId,
          outlet_name: ep.name ?? null,
          leg: out?.leg ?? 'L1',
          breaker_id: out?.breaker_id ?? null,
          draw_w: Math.max(0, pp.allocated_draw ?? pp.maximum_draw ?? 300),
          power_factor: 0.95,
          third_harmonic_ratio: 0.15,
          draw_source: (pp.allocated_draw != null ? 'allocated_draw' : pp.maximum_draw != null ? 'maximum_draw' : 'fallback_assumption') as
            | 'allocated_draw'
            | 'maximum_draw'
            | 'fallback_assumption',
        };
      });

    if (psus.length === 0) continue;
    devices.push({
      id: `dev-${d.id}`,
      name: d.name,
      status: statusFrom(d.status),
      u_position: d.position ?? null,
      u_height: d.device_type?.u_height ?? 1,
      failover_behavior: 'seamless',
      min_psus_required: 1,
      failover_load_factor: 1.0,
      plug_type: null,
      psus,
    });
  }

  return IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: {
      platform: 'nautobot',
      version: options.branch ? `${options.version ?? '2.x'}@dolt:${options.branch}` : options.version ?? '2.x',
      rack_id: rack.id ?? rack.name ?? 'rack-1',
      rack_name: rack.name ?? 'nautobot-rack',
      include_planned: options.includePlanned ?? true,
    },
    compliance_profile: options.complianceProfile ?? 'NEC_80',
    ambient_temp_c: 35,
    cable_derating_factor: 1.0,
    feeds,
    pdus,
    devices,
    unmodeled_nodes: [],
    warnings: [],
    advisories: [],
    telemetry: [],
    orv3_busbars: [],
    cooling_cdus: [],
  });
}
