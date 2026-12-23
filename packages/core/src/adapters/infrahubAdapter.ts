import {
  IntermediateDevice,
  IntermediateFeed,
  IntermediatePdu,
  IntermediateTopology,
  IntermediateTopologySchema,
} from '../schema/intermediateSchema';
import { ComplianceProfile } from '../types/power';

export const INFRAHUB_RACK_GRAPHQL_QUERY = `
query WyesimInfrahubRack($rackName: String!) {
  InfraRack(name__value: $rackName) {
    edges {
      node {
        id
        name { value }
        power_feeds {
          edges {
            node {
              id
              name { value }
              supply { value }
              phase { value }
              voltage { value }
              amperage { value }
              feed_group { value }
              status { value }
            }
          }
        }
        pdus {
          edges {
            node {
              id
              name { value }
              feed_id { value }
              rated_amps { value }
              status { value }
              outlets {
                edges {
                  node {
                    name { value }
                    leg { value }
                    breaker_id { value }
                    rating_a { value }
                  }
                }
              }
            }
          }
        }
        devices {
          edges {
            node {
              id
              name { value }
              status { value }
              u_position { value }
              u_height { value }
              power_ports {
                edges {
                  node {
                    name { value }
                    pdu_id { value }
                    outlet_name { value }
                    draw_w { value }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
`.trim();

interface Val<T> {
  value?: T | null;
}

function unwrap<T>(field: Val<T> | T | null | undefined, fallback: T): T {
  if (field && typeof field === 'object' && 'value' in field) {
    const v = (field as Val<T>).value;
    return v !== undefined && v !== null ? v : fallback;
  }
  return field !== undefined && field !== null ? (field as T) : fallback;
}

interface InfrahubRawResponse {
  data?: {
    InfraRack?: {
      edges?: Array<{
        node?: {
          id?: string;
          name?: Val<string> | string;
          power_feeds?: {
            edges?: Array<{
              node: {
                id: string;
                name?: Val<string> | string;
                supply?: Val<string> | string;
                phase?: Val<string> | string;
                voltage?: Val<number> | number;
                amperage?: Val<number> | number;
                feed_group?: Val<string> | string;
                status?: Val<string> | string;
              };
            }>;
          };
          pdus?: {
            edges?: Array<{
              node: {
                id: string;
                name?: Val<string> | string;
                feed_id?: Val<string> | string;
                rated_amps?: Val<number> | number;
                status?: Val<string> | string;
                outlets?: {
                  edges?: Array<{
                    node: {
                      name?: Val<string> | string;
                      leg?: Val<string> | string;
                      breaker_id?: Val<string> | string;
                      rating_a?: Val<number> | number;
                    };
                  }>;
                };
              };
            }>;
          };
          devices?: {
            edges?: Array<{
              node: {
                id: string;
                name?: Val<string> | string;
                status?: Val<string> | string;
                u_position?: Val<number | null> | number | null;
                u_height?: Val<number> | number;
                power_ports?: {
                  edges?: Array<{
                    node: {
                      name?: Val<string> | string;
                      pdu_id?: Val<string> | string;
                      outlet_name?: Val<string> | string;
                      draw_w?: Val<number> | number;
                    };
                  }>;
                };
              };
            }>;
          };
        };
      }>;
    };
  };
}

function normStatus(raw: string): 'active' | 'planned' | 'offline' | 'decommissioning' {
  const s = raw.toLowerCase();
  if (s === 'planned' || s === 'offline' || s === 'decommissioning') return s;
  return 'active';
}

function normLeg(raw: string, topo: IntermediateFeed['topology']): 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC' {
  if (topo === 'DC') return 'DC';
  const u = raw.toUpperCase();
  if (u === 'L1' || u === 'L2' || u === 'L3' || u === 'L12' || u === 'L23' || u === 'L31') return u;
  if (topo === '3P_DELTA') return u === 'B' ? 'L23' : u === 'C' ? 'L31' : 'L12';
  return u === 'B' ? 'L2' : u === 'C' ? 'L3' : 'L1';
}

export function infrahubGraphqlToIntermediate(
  raw: InfrahubRawResponse,
  options: { branch?: string; complianceProfile?: ComplianceProfile; includePlanned?: boolean } = {}
): IntermediateTopology {
  const rackNode = raw.data?.InfraRack?.edges?.[0]?.node;
  if (!rackNode) {
    throw new Error('Infrahub GraphQL response is missing data.InfraRack.edges[0].node.');
  }

  const feeds: IntermediateFeed[] = (rackNode.power_feeds?.edges ?? []).map(({ node }, idx) => {
    const supply = unwrap(node.supply, 'AC').toUpperCase() === 'DC' ? 'DC' : 'AC';
    const voltageV = Math.abs(Number(unwrap(node.voltage, 415)));
    const phase = unwrap(node.phase, 'three-phase').toLowerCase();
    const topology: IntermediateFeed['topology'] =
      supply === 'DC'
        ? 'DC'
        : phase.includes('single')
        ? '1P_AC'
        : voltageV >= 190 && voltageV <= 250
        ? '3P_DELTA'
        : '3P_WYE';
    return {
      id: `feed-${node.id}`,
      name: unwrap(node.name, `feed-${node.id}`),
      supply,
      topology,
      topology_source: 'inferred',
      voltage_v: voltageV,
      amperage_a: Math.max(1, Number(unwrap(node.amperage, 60))),
      neutral_rating_a: Math.max(0, Number(unwrap(node.amperage, 60))),
      max_utilization_pct: 80,
      feed_group: unwrap(node.feed_group, (['A', 'B', 'C'] as const)[idx % 3]).toUpperCase(),
      status: normStatus(unwrap(node.status, 'active')),
    };
  });

  const feedMap = new Map(feeds.map((f) => [f.id, f]));

  const pdus: IntermediatePdu[] = (rackNode.pdus?.edges ?? []).map(({ node }) => {
    const rawFeedId = unwrap(node.feed_id, '');
    const upstreamId = rawFeedId ? `feed-${rawFeedId}` : null;
    const feedTopo = upstreamId ? feedMap.get(upstreamId)?.topology ?? '3P_WYE' : '3P_WYE';
    const breakers = new Map<string, { id: string; leg: 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC'; rating_a: number }>();
    const outlets = (node.outlets?.edges ?? []).map(({ node: o }, i) => {
      const leg = normLeg(unwrap(o.leg, 'A'), feedTopo);
      const brId = unwrap(o.breaker_id, `B${(i % 6) + 1}`);
      if (!breakers.has(brId)) {
        breakers.set(brId, { id: brId, leg, rating_a: Math.max(1, Number(unwrap(o.rating_a, 20))) });
      }
      return {
        name: unwrap(o.name, `Outlet ${i + 1}`),
        leg,
        breaker_id: brId,
        socket_type: 'C13/C15/C19/C21',
      };
    });
    const ratedAmps = Math.max(1, Number(unwrap(node.rated_amps, 60)));
    return {
      id: `pdu-${node.id}`,
      name: unwrap(node.name, `pdu-${node.id}`),
      upstream_type: 'feed',
      upstream_id: upstreamId,
      upstream_outlet_name: null,
      upstream_breaker_id: null,
      vendor_profile: null,
      breaker_tech: 'hydraulic-magnetic',
      neutral_rating_a: ratedAmps,
      rated_amps: ratedAmps,
      status: normStatus(unwrap(node.status, 'active')),
      breakers: Array.from(breakers.values()),
      outlets,
    };
  });

  const pduMap = new Map(pdus.map((p) => [p.id, p]));
  const devices: IntermediateDevice[] = (rackNode.devices?.edges ?? []).map(({ node }) => {
    const psus = (node.power_ports?.edges ?? []).map(({ node: pp }) => {
      const rawPdu = unwrap(pp.pdu_id, '');
      const pduId = rawPdu ? `pdu-${rawPdu}` : null;
      const outletName = unwrap(pp.outlet_name, '') || null;
      const matchedOut = pduId && outletName ? pduMap.get(pduId)?.outlets.find((o) => o.name === outletName) : undefined;
      return {
        port_id: unwrap(pp.name, 'PS1'),
        pdu_id: pduId,
        outlet_name: outletName,
        leg: matchedOut?.leg ?? 'L1',
        breaker_id: matchedOut?.breaker_id ?? null,
        draw_w: Math.max(0, Number(unwrap(pp.draw_w, 300))),
        power_factor: 0.95,
        third_harmonic_ratio: 0.15,
        draw_source: 'allocated_draw' as const,
      };
    });
    return {
      id: `dev-${node.id}`,
      name: unwrap(node.name, `dev-${node.id}`),
      status: normStatus(unwrap(node.status, 'active')),
      u_position: unwrap<number | null>(node.u_position, null),
      u_height: Math.max(0, Math.min(42, Number(unwrap(node.u_height, 1)))),
      failover_behavior: 'seamless',
      min_psus_required: 1,
      failover_load_factor: 1.0,
      plug_type: null,
      psus,
    };
  });

  return IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: {
      platform: 'infrahub',
      version: options.branch ? `graph@branch:${options.branch}` : 'graph@main',
      rack_id: rackNode.id ?? unwrap(rackNode.name, 'rack-1'),
      rack_name: unwrap(rackNode.name, 'infrahub-rack'),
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
