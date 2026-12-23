import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import {
  decodeRackState,
  encodeRackState,
  encodeRackStateCompressedSync,
} from '../utils/urlState';
import { buildDiagnosticZipBytes } from '../utils/diagnosticZip';
import {
  CatalogEntrySchema,
  generateCatalogJsonSchema,
} from '../data/catalogSchema';
import { getVerifiedDatasheetUrl } from '../data/catalogLoader';
import {
  exportToNetboxYaml,
  parseNetboxYaml,
  SAMPLE_NETBOX_RACK_YAML,
} from './netboxBridge';
import {
  DmtfRedfishTelemetryAdapter,
  parseAnyTelemetryPayload,
  SAMPLE_RARITAN_TELEMETRY_CSV,
  SAMPLE_REDFISH_TELEMETRY_JSON,
  SAMPLE_SNMP_WALK_TEXT,
  SnmpPduWalkAdapter,
  validateTelemetryWebSocketUrl,
} from './telemetryAdapter';
import { DEMO_UNBALANCED_PRESET } from '../data/presets';
import { useRackStore } from '../store/useRackStore';

test('fflate URL state compresses with z1. prefix and decodes legacy uncompressed v1 links', () => {
  const config = structuredClone(DEMO_UNBALANCED_PRESET.config);
  const devices = structuredClone(DEMO_UNBALANCED_PRESET.devices);
  const payload = { v: 1 as const, config, devices };

  const plain = encodeRackState(payload);
  const compressed = encodeRackStateCompressedSync(payload);

  assert.equal(compressed.startsWith('z1.'), true);
  assert.ok(
    compressed.length < plain.length * 0.65,
    `Expected fflate token (${compressed.length}) to be significantly shorter than plain (${plain.length})`
  );

  const decodedCompressed = decodeRackState(compressed);
  assert.ok(decodedCompressed);
  assert.equal(decodedCompressed.devices.length, devices.length);
  assert.equal(decodedCompressed.config.voltageStandard, config.voltageStandard);

  const decodedLegacy = decodeRackState(plain);
  assert.ok(decodedLegacy);
  assert.equal(decodedLegacy.devices.length, devices.length);
  assert.equal(decodedLegacy.config.pduAModelId, config.pduAModelId);
});

test('Diagnostic ZIP archive packages all 4 commissioning & failover files cleanly', () => {
  const config = structuredClone(DEMO_UNBALANCED_PRESET.config);
  const devices = structuredClone(DEMO_UNBALANCED_PRESET.devices);
  const zipBytes = buildDiagnosticZipBytes(devices, config);

  assert.ok(zipBytes.byteLength > 200);
  const extracted = unzipSync(zipBytes);
  const names = Object.keys(extracted).sort();

  assert.deepEqual(names, [
    'commissioning-sheet.csv',
    'n1-failover-report.txt',
    'netbox-rack.yaml',
    'rack-config.json',
  ]);

  const csv = strFromU8(extracted['commissioning-sheet.csv']);
  assert.ok(csv.includes('"U-Slot","Device","Model"'));
  assert.ok(csv.includes('DGX H100'));

  const report = strFromU8(extracted['n1-failover-report.txt']);
  assert.ok(report.includes('N-1 Fault: Utility Feed A Loss'));
  assert.ok(report.includes('N-1 Fault: Utility Feed B Loss'));

  const netbox = strFromU8(extracted['netbox-rack.yaml']);
  assert.ok(netbox.includes('devices:'));
  assert.ok(netbox.includes('DGX H100'));

  const rackJson = JSON.parse(strFromU8(extracted['rack-config.json'])) as {
    v: number;
    devices: unknown[];
  };
  assert.equal(rackJson.v, 1);
  assert.equal(rackJson.devices.length, devices.length);
});

test('Zod CatalogEntrySchema validates hardware SKUs and rejects malformed entries', () => {
  const validServer = {
    schemaVersion: '1.0',
    kind: 'server',
    id: 'test-gpu-node',
    model: 'Test GPU 8U',
    vendor: 'Acme Compute',
    datasheet_url: 'https://example.com/datasheet.pdf',
    category: 'compute',
    uHeight: 8,
    maxWatts: 10000,
    typicalWatts: 7500,
    powerFactor: 0.98,
    psuCount: 6,
    psusPerFeed: 3,
    minPsusRequired: 3,
    plug: 'C19',
    failoverBehavior: 'gpu-power-brake',
    failoverLoadFactor: 0.5,
    defaultThirdHarmonicRatio: 0.15,
    notes: 'Test node',
  };

  assert.equal(CatalogEntrySchema.safeParse(validServer).success, true);

  // Reject missing https datasheet_url
  assert.equal(
    CatalogEntrySchema.safeParse({ ...validServer, datasheet_url: 'http://insecure.example' })
      .success,
    false
  );

  // Reject typicalWatts > maxWatts
  assert.equal(
    CatalogEntrySchema.safeParse({ ...validServer, typicalWatts: 12000 }).success,
    false
  );

  // Reject PDU branch outletTypes length mismatch
  const badPdu = {
    schemaVersion: '1.0',
    kind: 'pdu',
    id: 'test-pdu',
    model: 'Test PDU 3P',
    vendor: 'Acme Power',
    datasheet_url: 'https://example.com/pdu.pdf',
    capacityKva: 22,
    ratedAmps: 32,
    neutralRatedAmps: 32,
    phaseLayout: 'alternating',
    breakerTech: 'hydraulic-magnetic',
    inputPlug: 'IEC 60309 32A',
    outletSummary: '18x C19',
    branches: [
      { id: 'B1', label: 'Branch 1', phase: 'L1', ratedAmps: 20, outletCount: 2, outletTypes: ['C19'] },
      { id: 'B2', label: 'Branch 2', phase: 'L2', ratedAmps: 20, outletCount: 1, outletTypes: ['C19'] },
      { id: 'B3', label: 'Branch 3', phase: 'L3', ratedAmps: 20, outletCount: 1, outletTypes: ['C19'] },
    ],
  };
  assert.equal(CatalogEntrySchema.safeParse(badPdu).success, false);

  const jsonSchema = generateCatalogJsonSchema();
  assert.equal(jsonSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
});

test('NetBox YAML bridge parses sample rack and round-trips cleanly', () => {
  const baseConfig = structuredClone(DEMO_UNBALANCED_PRESET.config);
  const parsed = parseNetboxYaml(SAMPLE_NETBOX_RACK_YAML, baseConfig);

  assert.equal(parsed.rackName, 'HALL-B-R04-C12');
  assert.equal(parsed.matchedCount, 6);
  assert.equal(parsed.skippedDevices.length, 0);
  assert.equal(parsed.configPatch.voltageStandard, '415V-NA');
  assert.equal(parsed.configPatch.ambientTempC, 32);

  const exportedYaml = exportToNetboxYaml(parsed.devices, {
    ...baseConfig,
    ...parsed.configPatch,
  });
  assert.ok(exportedYaml.includes('power_ports:'));
  assert.ok(exportedYaml.includes('PSU-A1'));

  const reparsed = parseNetboxYaml(exportedYaml, baseConfig);
  assert.equal(reparsed.matchedCount, 6);
  assert.deepEqual(
    reparsed.devices.map((d) => d.uStart).sort((a, b) => a - b),
    parsed.devices.map((d) => d.uStart).sort((a, b) => a - b)
  );
});

test('DMTF Redfish, SNMP walk, Raritan CSV, and WebSocket URL validator work accurately', () => {
  const redfish = new DmtfRedfishTelemetryAdapter().parseSnapshot(
    SAMPLE_REDFISH_TELEMETRY_JSON
  );
  assert.equal(redfish.ambientTempC, 46);
  assert.equal(redfish.voltageStandard, '415V-NA');
  assert.equal(redfish.deviceReadings.length, 4);
  assert.equal(redfish.deviceReadings[0].watts, 10150);

  const snmp = new SnmpPduWalkAdapter().parseSnapshot(SAMPLE_SNMP_WALK_TEXT);
  assert.equal(snmp.ambientTempC, 49);
  assert.equal(snmp.deviceReadings.length, 6);
  assert.equal(snmp.deviceReadings[0].matchQuery, 'DGX H100');

  // Auto-detection routes all three formats accurately
  assert.equal(
    parseAnyTelemetryPayload(SAMPLE_REDFISH_TELEMETRY_JSON).sourceLabel,
    'DMTF Redfish Telemetry'
  );
  assert.equal(parseAnyTelemetryPayload(SAMPLE_SNMP_WALK_TEXT).sourceLabel, 'SNMP PDU Walk');
  assert.equal(
    parseAnyTelemetryPayload(SAMPLE_RARITAN_TELEMETRY_CSV).sourceLabel,
    'Raritan PX4 / APC CSV Snapshot'
  );

  // Strict ws:// / wss:// validation
  assert.equal(validateTelemetryWebSocketUrl('wss://dcim.internal/redfish/ws').ok, true);
  assert.equal(validateTelemetryWebSocketUrl('ws://127.0.0.1:8080/pdu').ok, true);
  assert.equal(validateTelemetryWebSocketUrl('https://dcim.internal/ws').ok, false);
  assert.equal(validateTelemetryWebSocketUrl('javascript:alert(1)').ok, false);
  assert.equal(validateTelemetryWebSocketUrl('').ok, false);
});

test('Zustand sliced store executes voltage switch, undo/redo, NetBox import, and telemetry apply', () => {
  const store = useRackStore.getState();

  store.setVoltageStandard('208V-DELTA');
  assert.equal(useRackStore.getState().config.voltageStandard, '208V-DELTA');
  assert.equal(useRackStore.getState().evaluation.pduA.totalNeutralAmps, 0);
  assert.equal(useRackStore.getState().canUndo, true);

  store.undo();
  assert.equal(useRackStore.getState().config.voltageStandard, '415V-NA');
  assert.equal(useRackStore.getState().canRedo, true);

  store.redo();
  assert.equal(useRackStore.getState().config.voltageStandard, '208V-DELTA');

  // Import NetBox YAML
  const parsed = parseNetboxYaml(SAMPLE_NETBOX_RACK_YAML, useRackStore.getState().config);
  useRackStore.getState().importNetboxRack(parsed, true);
  assert.equal(useRackStore.getState().devices.length, 6);
  assert.equal(useRackStore.getState().config.voltageStandard, '415V-NA');

  // Apply Redfish telemetry snapshot
  const redfishSnap = parseAnyTelemetryPayload(SAMPLE_REDFISH_TELEMETRY_JSON);
  useRackStore.getState().applyTelemetrySnapshot(redfishSnap);
  assert.equal(useRackStore.getState().config.ambientTempC, 46);
  const dgx = useRackStore
    .getState()
    .devices.find((d) => d.catalogId === 'dgx-h100');
  assert.equal(dgx?.customWatts, 10150);
});

test('getVerifiedDatasheetUrl only allows compile-time catalog https URLs', () => {
  const valid = getVerifiedDatasheetUrl('dgx-h100');
  assert.ok(valid && valid.startsWith('https://'));
  assert.equal(getVerifiedDatasheetUrl('custom-evil'), null);
  assert.equal(getVerifiedDatasheetUrl('nonexistent-id'), null);
});
