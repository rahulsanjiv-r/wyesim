import { getDeviceSpec, getPduSpec } from '../engine/powerEngine';
import {
  isPlugCompatible,
  OutletAssignment,
  PduSpec,
  PlugType,
  RackDeviceInstance,
} from '../types/power';

export interface ParsedBomItem {
  catalogId: string;
  quantity: number;
  label?: string;
  loadMode: 'max' | 'typical';
  confidence: 'high' | 'medium';
  sourceLine?: string;
}

const MATCH_RULES: Array<{ catalogId: string; patterns: RegExp[] }> = [
  {
    catalogId: 'dgx-h100',
    patterns: [/\bdgx[\s_-]*h100\b/i, /\bh100\s+dgx\b/i],
  },
  {
    catalogId: 'dell-xe9680',
    patterns: [/\bxe[\s_-]*9680\b/i, /poweredge\s+xe9680/i],
  },
  {
    catalogId: 'sm-8125gs',
    patterns: [/\b8125\s*gs\b/i, /as[\s_-]*8125gs/i, /supermicro.*tnhr/i],
  },
  {
    catalogId: 'dell-r760xa',
    patterns: [/\br[\s_-]*760\s*xa\b/i, /poweredge\s+r760/i],
  },
  {
    catalogId: 'dell-f710',
    patterns: [/\bf[\s_-]*710\b/i, /powerscale\s+f710/i],
  },
  {
    catalogId: 'nv-qm9700',
    patterns: [/\bqm[\s_-]*9700\b/i, /infiniband.*9700/i],
  },
  {
    catalogId: 'nv-sn5600',
    patterns: [/\bsn[\s_-]*5600\b/i, /spectrum.*5600/i],
  },
];

/**
 * 100% deterministic fallback BOM parser.
 * Parses messy CSV / tab-separated / plain-text lines into verified catalog IDs
 * locally using deterministic pattern matching.
 */
export function parseBomDeterministic(rawText: string): ParsedBomItem[] {
  const lines = rawText
    .split(/[\r\n;]+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const items: ParsedBomItem[] = [];

  for (const line of lines) {
    let matchedId: string | null = null;
    for (const rule of MATCH_RULES) {
      if (rule.patterns.some((p) => p.test(line))) {
        matchedId = rule.catalogId;
        break;
      }
    }
    if (!matchedId) continue;

    // Detect quantity like "2x", "x2", "qty: 3", or leading/CSV integer column
    let quantity = 1;
    const qtyPrefix = line.match(/(?:^|[,\t\s])(\d{1,2})\s*[x×]\b/i);
    const qtySuffix = line.match(/\b[x×]\s*(\d{1,2})\b/i);
    const qtyLabel = line.match(/\bqty\s*[:=]?\s*(\d{1,2})\b/i);
    const csvFirstCol = line.match(/^\s*(\d{1,2})\s*[,\t|]/);

    if (qtyPrefix) quantity = Number(qtyPrefix[1]);
    else if (qtySuffix) quantity = Number(qtySuffix[1]);
    else if (qtyLabel) quantity = Number(qtyLabel[1]);
    else if (csvFirstCol) quantity = Number(csvFirstCol[1]);

    quantity = Math.max(1, Math.min(8, Number.isFinite(quantity) ? quantity : 1));
    const loadMode: 'max' | 'typical' = /\b(typ|typical|nominal|avg|average)\b/i.test(line)
      ? 'typical'
      : 'max';

    items.push({
      catalogId: matchedId,
      quantity,
      loadMode,
      confidence: 'high',
      sourceLine: line.slice(0, 120),
    });
  }

  return items;
}

export function allocateFreeOutlet(
  pduSpec: PduSpec,
  side: 'A' | 'B' | 'C',
  plug: PlugType,
  occupied: Set<string>,
  preferredBranchStart = 0
): OutletAssignment {
  const branches = pduSpec.branches;
  // Pass 1: find a free, plug-compatible socket across branches
  for (let offset = 0; offset < branches.length; offset++) {
    const br = branches[(preferredBranchStart + offset) % branches.length];
    for (let oi = 0; oi < br.outletTypes.length; oi++) {
      const key = `${side}:${br.id}:${oi}`;
      if (!occupied.has(key) && isPlugCompatible(plug, br.outletTypes[oi])) {
        occupied.add(key);
        return { pduSide: side, branchId: br.id, outletIndex: oi };
      }
    }
  }
  // Pass 2: if no compatible socket is free, pick any free socket (surfaces plug mismatch alert)
  for (let offset = 0; offset < branches.length; offset++) {
    const br = branches[(preferredBranchStart + offset) % branches.length];
    for (let oi = 0; oi < br.outletTypes.length; oi++) {
      const key = `${side}:${br.id}:${oi}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        return { pduSide: side, branchId: br.id, outletIndex: oi };
      }
    }
  }
  // Pass 3: PDU physically full — return first outlet (powerEngine flags explicit outletCollision)
  return { pduSide: side, branchId: branches[0].id, outletIndex: 0 };
}

/**
 * Convert parsed BOM items into RackDeviceInstance objects with collision-free
 * initial A/B outlet assignments against the active PDU specs.
 */
export function instantiateBomDevices(
  items: ParsedBomItem[],
  startIndex = 1,
  pduAModelId = 'apc-apdu11450me',
  pduBModelId = 'apc-apdu11450me',
  existingDevices: RackDeviceInstance[] = []
): RackDeviceInstance[] {
  const pduASpec = getPduSpec(pduAModelId);
  const pduBSpec = getPduSpec(pduBModelId);
  const occupied = new Set<string>();

  for (const d of existingDevices) {
    for (const c of d.feedA) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
    for (const c of d.feedB) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
  }

  const instances: RackDeviceInstance[] = [];
  let uCursor = existingDevices.reduce(
    (max, d) => Math.max(max, d.uStart + getDeviceSpec(d.catalogId).uHeight),
    1
  );
  let counter = startIndex;
  let branchCursor = 0;

  for (const item of items) {
    const spec = getDeviceSpec(item.catalogId);
    for (let i = 0; i < item.quantity; i++) {
      const feedA: OutletAssignment[] = [];
      const feedB: OutletAssignment[] = [];

      for (let c = 0; c < spec.psusPerFeed; c++) {
        feedA.push(allocateFreeOutlet(pduASpec, 'A', spec.plug, occupied, branchCursor));
        feedB.push(allocateFreeOutlet(pduBSpec, 'B', spec.plug, occupied, branchCursor));
        branchCursor++;
      }

      const shortModel = spec.model
        .replace('PowerEdge ', '')
        .replace('NVIDIA ', '')
        .replace('Supermicro ', '')
        .replace(' (InfiniBand)', ' IB')
        .replace(' (Ethernet)', ' Eth');

      instances.push({
        instanceId: `bom-${item.catalogId}-${Date.now()}-${counter}`,
        catalogId: item.catalogId,
        label: item.label && item.quantity === 1 ? item.label : `${shortModel} #${counter}`,
        uStart: Math.min(42 - spec.uHeight + 1, uCursor),
        loadMode: item.loadMode,
        thirdHarmonicRatio: spec.defaultThirdHarmonicRatio,
        feedA,
        feedB,
      });

      uCursor = Math.min(42, uCursor + spec.uHeight + 1);
      counter++;
    }
  }

  return instances;
}
