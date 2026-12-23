import { IntermediateNotice, IntermediateTopology, IntermediateTopologySchema } from '@wyesim/core';

export interface RollupTopologyResponse {
  scope: 'power_panel' | 'site';
  scope_id: number | string;
  scope_name: string;
  include_planned: boolean;
  racks: IntermediateTopology[];
  total_racks?: number;
  next_cursor?: number | null;
  has_more?: boolean;
  warnings: IntermediateNotice[];
}

export type TopologyApiResponse = IntermediateTopology | RollupTopologyResponse;

export function isRollupResponse(data: TopologyApiResponse): data is RollupTopologyResponse {
  return (
    'scope' in data &&
    (data.scope === 'power_panel' || data.scope === 'site') &&
    Array.isArray(data.racks)
  );
}

/**
 * Resolves the active netbox-branching schema identifier from explicit prop/dataset
 * or optional <meta name="netbox-branch"> / <meta name="x-netbox-branch"> tags.
 */
export function resolveActiveNetboxBranch(explicitBranch?: string | null): string | null {
  const trimmed = explicitBranch?.trim();
  if (trimmed) return trimmed;
  if (typeof document !== 'undefined') {
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="netbox-branch"], meta[name="x-netbox-branch"]'
    );
    const content = meta?.content?.trim();
    if (content) return content;
  }
  return null;
}

export async function fetchRackTopology(
  apiUrl: string,
  includePlanned: boolean,
  signal?: AbortSignal,
  cursor?: number | null,
  netboxBranch?: string | null
): Promise<TopologyApiResponse> {
  const sep = apiUrl.includes('?') ? '&' : '?';
  const cursorParam =
    cursor !== undefined && cursor !== null ? `&cursor=${encodeURIComponent(String(cursor))}` : '';
  const url = `${apiUrl}${sep}include_planned=${includePlanned ? 'true' : 'false'}${cursorParam}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  const activeBranch = resolveActiveNetboxBranch(netboxBranch);
  if (activeBranch) {
    headers['X-NetBox-Branch'] = activeBranch;
  }

  const response = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers,
    signal,
  });

  if (!response.ok) {
    throw new Error(`Topology API returned HTTP ${response.status} ${response.statusText}`);
  }

  const json = (await response.json()) as Record<string, unknown>;
  if ((json.scope === 'power_panel' || json.scope === 'site') && Array.isArray(json.racks)) {
    return {
      scope: json.scope,
      scope_id: json.scope_id as number | string,
      scope_name: String(json.scope_name ?? json.scope_id ?? 'Roll-Up'),
      include_planned: Boolean(json.include_planned ?? includePlanned),
      racks: json.racks.map((r) => IntermediateTopologySchema.parse(r)),
      total_racks: typeof json.total_racks === 'number' ? json.total_racks : undefined,
      next_cursor: typeof json.next_cursor === 'number' ? json.next_cursor : null,
      has_more: typeof json.has_more === 'boolean' ? json.has_more : false,
      warnings: Array.isArray(json.warnings) ? (json.warnings as IntermediateNotice[]) : [],
    };
  }
  return IntermediateTopologySchema.parse(json);
}
