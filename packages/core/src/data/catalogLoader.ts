import dgxH100Raw from '../../../../catalog/servers/dgx-h100.json';
import dellXe9680Raw from '../../../../catalog/servers/dell-xe9680.json';
import sm8125gsRaw from '../../../../catalog/servers/sm-8125gs.json';
import dellR760xaRaw from '../../../../catalog/servers/dell-r760xa.json';
import dellF710Raw from '../../../../catalog/servers/dell-f710.json';
import nvQm9700Raw from '../../../../catalog/servers/nv-qm9700.json';
import nvSn5600Raw from '../../../../catalog/servers/nv-sn5600.json';

import raritanPx4Raw from '../../../../catalog/pdus/raritan-px4.json';
import apcApdu11450meRaw from '../../../../catalog/pdus/apc-apdu11450me.json';
import legacyBanked60aRaw from '../../../../catalog/pdus/legacy-banked-60a.json';
import eatonEmab23Raw from '../../../../catalog/pdus/eaton-emab23.json';
import servertechPro4xRaw from '../../../../catalog/pdus/servertech-pro4x.json';
import vertivGeistGu30009lRaw from '../../../../catalog/pdus/vertiv-geist-gu30009l.json';
import legrandPxg3p32aRaw from '../../../../catalog/pdus/legrand-pxg-3p32a.json';

import { HardwareDeviceSpec, PduSpec } from '../types/power';
import {
  PduCatalogSchema,
  RawPduCatalogEntry,
  RawServerCatalogEntry,
  ServerCatalogSchema,
} from './catalogSchema';

function normalizeServerEntry(raw: RawServerCatalogEntry): HardwareDeviceSpec {
  return {
    id: raw.id,
    model: raw.model,
    vendor: raw.vendor,
    category: raw.category,
    uHeight: raw.uHeight,
    maxWatts: raw.maxWatts,
    typicalWatts: raw.typicalWatts,
    powerFactor: raw.powerFactor,
    psuCount: raw.psuCount,
    psusPerFeed: raw.psusPerFeed,
    minPsusRequired: raw.minPsusRequired,
    plug: raw.plug,
    failoverBehavior: raw.failoverBehavior,
    failoverLoadFactor: raw.failoverLoadFactor,
    defaultThirdHarmonicRatio: raw.defaultThirdHarmonicRatio,
    schemaVersion: raw.schemaVersion,
    datasheetUrl: raw.datasheet_url,
    notes: raw.notes,
  };
}

function normalizePduEntry(raw: RawPduCatalogEntry): PduSpec {
  return {
    id: raw.id,
    model: raw.model,
    vendor: raw.vendor,
    capacityKva: raw.capacityKva,
    ratedAmps: raw.ratedAmps,
    neutralRatedAmps: raw.neutralRatedAmps,
    phaseLayout: raw.phaseLayout,
    breakerTech: raw.breakerTech,
    inputPlug: raw.inputPlug,
    outletSummary: raw.outletSummary,
    branches: raw.branches,
  };
}

const RAW_SERVER_INPUTS: unknown[] = [
  dgxH100Raw,
  dellXe9680Raw,
  sm8125gsRaw,
  dellR760xaRaw,
  dellF710Raw,
  nvQm9700Raw,
  nvSn5600Raw,
];

const RAW_PDU_INPUTS: unknown[] = [
  raritanPx4Raw,
  apcApdu11450meRaw,
  legacyBanked60aRaw,
  eatonEmab23Raw,
  servertechPro4xRaw,
  vertivGeistGu30009lRaw,
  legrandPxg3p32aRaw,
];

export const LOADED_DEVICE_CATALOG: HardwareDeviceSpec[] = RAW_SERVER_INPUTS.map((entry) =>
  normalizeServerEntry(ServerCatalogSchema.parse(entry))
);

export const LOADED_PDU_CATALOG: PduSpec[] = RAW_PDU_INPUTS.map((entry) =>
  normalizePduEntry(PduCatalogSchema.parse(entry))
);

// Static allowlist derived exclusively from compile-time verified catalog JSONs
// so untrusted custom specs or URL-hash payloads can never inject href values.
const VERIFIED_DATASHEET_URLS = new Map<string, string>(
  LOADED_DEVICE_CATALOG.flatMap((entry) =>
    entry.datasheetUrl && entry.datasheetUrl.startsWith('https://')
      ? [[entry.id, entry.datasheetUrl] as const]
      : []
  )
);

export function getVerifiedDatasheetUrl(specId: string): string | null {
  return VERIFIED_DATASHEET_URLS.get(specId) ?? null;
}
