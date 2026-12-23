#!/usr/bin/env -S npx tsx
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PduCatalogSchema } from '../packages/core/src/data/catalogSchema';

interface NormalizedPduProfile {
  id: string;
  vendor: string;
  model: string;
  slugs: string[];
  capacity_kva: number;
  rated_amps: number;
  neutral_rating_a: number;
  breaker_tech: 'hydraulic-magnetic' | 'thermal-magnetic';
  phase_layout: 'alternating' | 'banked';
  input_plug: string;
  datasheet_url: string;
  breakers: Array<{ id: string; leg: 'L1' | 'L2' | 'L3'; rating_a: number }>;
  outlet_map: Array<{ index: number; name: string; breaker_id: string; leg: 'L1' | 'L2' | 'L3'; socket_type: string }>;
}

const SLUG_ALIASES: Record<string, string[]> = {
  'raritan-px4': ['raritan-px4', 'px4-55a7i2-c8e7v2', 'raritan-px3', 'px3-'],
  'apc-apdu11450me': ['apc-apdu11450me', 'apdu11450me', 'apc-netshelter-rack-pdu'],
  'legacy-banked-60a': ['legacy-banked-60a', 'banked-60a'],
  'eaton-emab23': ['eaton-emab23', 'emab23', 'eaton-epdu-g3'],
  'servertech-pro4x': ['servertech-pro4x', 'pro4x', 'server-technology-pro4x'],
  'vertiv-geist-gu30009l': ['vertiv-geist-gu30009l', 'gu30009l', 'geist-gu30009l', 'vertiv-geist'],
  'legrand-pxg-3p32a': ['legrand-pxg-3p32a', 'legrand-xerus', 'xerus-pxg'],
};

function buildProfiles(pduDir: string): { schema_version: string; license: string; profiles: NormalizedPduProfile[] } {
  const files = fs.readdirSync(pduDir).filter((f) => f.endsWith('.json')).sort();
  const profiles: NormalizedPduProfile[] = files.map((file) => {
    const raw = JSON.parse(fs.readFileSync(path.join(pduDir, file), 'utf8'));
    const pdu = PduCatalogSchema.parse(raw);

    let outletIdx = 1;
    const outlet_map: NormalizedPduProfile['outlet_map'] = [];
    for (const branch of pdu.branches) {
      for (const socketType of branch.outletTypes) {
        outlet_map.push({
          index: outletIdx,
          name: `Outlet ${outletIdx}`,
          breaker_id: branch.id,
          leg: branch.phase,
          socket_type: socketType,
        });
        outletIdx++;
      }
    }

    return {
      id: pdu.id,
      vendor: pdu.vendor,
      model: pdu.model,
      slugs: SLUG_ALIASES[pdu.id] ?? [pdu.id],
      capacity_kva: pdu.capacityKva,
      rated_amps: pdu.ratedAmps,
      neutral_rating_a: pdu.neutralRatedAmps,
      breaker_tech: pdu.breakerTech,
      phase_layout: pdu.phaseLayout,
      input_plug: pdu.inputPlug,
      datasheet_url: pdu.datasheet_url,
      breakers: pdu.branches.map((b) => ({
        id: b.id,
        leg: b.phase,
        rating_a: b.ratedAmps,
      })),
      outlet_map,
    };
  });

  return {
    schema_version: '1.0',
    license: 'CDLA-Permissive-2.0',
    profiles,
  };
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pduDir = path.join(repoRoot, 'catalog', 'pdus');
const payload = buildProfiles(pduDir);
const json = `${JSON.stringify(payload, null, 2)}\n`;

const outFlagIdx = process.argv.indexOf('--out');
if (outFlagIdx !== -1 && process.argv[outFlagIdx + 1]) {
  const target = path.resolve(process.cwd(), process.argv[outFlagIdx + 1]);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, json, 'utf8');
  console.log(`Exported ${payload.profiles.length} PDU vendor profiles -> ${target}`);
} else {
  process.stdout.write(json);
}
