import { IntermediateTopology, IntermediateTopologySchema } from '@wyesim/core';

export async function fetchRackTopology(
  apiUrl: string,
  includePlanned: boolean,
  signal?: AbortSignal
): Promise<IntermediateTopology> {
  const sep = apiUrl.includes('?') ? '&' : '?';
  const url = `${apiUrl}${sep}include_planned=${includePlanned ? 'true' : 'false'}`;

  const response = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Topology API returned HTTP ${response.status} ${response.statusText}`);
  }

  const json: unknown = await response.json();
  return IntermediateTopologySchema.parse(json);
}
