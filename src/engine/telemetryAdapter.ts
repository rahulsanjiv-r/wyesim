import { VoltageStandard } from '../types/power';

export interface TelemetryDeviceReading {
  matchQuery: string; // matches device label or catalogId (case-insensitive)
  watts: number;
  thirdHarmonicRatio?: number;
}

export interface TelemetrySnapshotResult {
  sourceLabel: string;
  capturedAt?: string;
  ambientTempC?: number;
  voltageStandard?: VoltageStandard;
  nemaVoltageUnbalancePct?: number;
  thirdHarmonicOverride?: number | null;
  deviceReadings: TelemetryDeviceReading[];
  warnings: string[];
}

export type WebSocketStreamStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface LiveTelemetryStreamHandle {
  disconnect: () => void;
}

/**
 * Abstract TelemetryAdapter bridge for offline CSV/JSON/Redfish/SNMP snapshots
 * and live WebSocket DCIM telemetry streams.
 */
export interface TelemetryAdapter {
  readonly id: string;
  readonly name: string;
  readonly protocol: 'csv-snapshot' | 'json-snapshot' | 'redfish-json' | 'snmp-walk' | 'redfish-websocket';
  parseSnapshot(raw: string): TelemetrySnapshotResult;
}

export const SAMPLE_RARITAN_TELEMETRY_CSV = `# Raritan PX4-55A7I2 Snapshot — Hall B Row 04 Rack 12
# captured_at=2026-12-21T14:20:00Z
# ambient_c=48
# voltage_standard=415V-NA
# nema_v_unbalance_pct=1.4
device,active_watts,h3_pct
DGX H100,9800,16
XE9680,10400,18
Supermicro,11100,20
PowerScale F710,820,22
QM9700,1380,18
SN5600,1150,18`;

export const SAMPLE_REDFISH_TELEMETRY_JSON = JSON.stringify(
  {
    '@odata.type': '#PowerDistributionMetrics.v1_3_0.PowerDistributionMetrics',
    Id: 'Rack12-PDU-Metrics',
    Name: 'Hall B Row 04 Rack 12 Redfish Telemetry',
    Timestamp: '2026-12-22T03:30:00Z',
    VoltageStandard: '415V-NA',
    EnvironmentMetrics: {
      TemperatureCelsius: { Reading: 46 },
    },
    Members: [
      {
        Name: 'DGX H100',
        PowerSubsystem: { PowerConsumedWatts: 10150 },
        Harmonics: { ThirdHarmonicPercent: 17 },
      },
      {
        Name: 'XE9680',
        PowerSubsystem: { PowerConsumedWatts: 9650 },
        Harmonics: { ThirdHarmonicPercent: 18 },
      },
      {
        Name: 'Supermicro',
        PowerSubsystem: { PowerConsumedWatts: 11200 },
        Harmonics: { ThirdHarmonicPercent: 21 },
      },
      {
        Name: 'PowerScale F710',
        PowerSubsystem: { PowerConsumedWatts: 790 },
        Harmonics: { ThirdHarmonicPercent: 22 },
      },
    ],
  },
  null,
  2
);

export const SAMPLE_SNMP_WALK_TEXT = `# SNMPv3 Walk — PDU2-MIB / PowerNet-MIB (Rack 12)
PDU2-MIB::externalSensorValue.1.temperature = INTEGER: 49
PDU2-MIB::inletVoltageStandard.1 = STRING: "415V-NA"
PDU2-MIB::outletActivePower."DGX H100" = Gauge32: 9950
PDU2-MIB::outletActivePower."XE9680" = Gauge32: 10200
PDU2-MIB::outletActivePower."Supermicro" = Gauge32: 11350
PDU2-MIB::outletActivePower."PowerScale F710" = Gauge32: 810
PowerNet-MIB::rPDUOutletActivePower."QM9700" = Gauge32: 1410
PowerNet-MIB::rPDUOutletActivePower."SN5600" = Gauge32: 1190`;

function parseVoltage(val: unknown): VoltageStandard | undefined {
  if (typeof val !== 'string') return undefined;
  const v = val.trim().toUpperCase();
  if (v === '400V-IEC' || v === '400V') return '400V-IEC';
  if (v === '415V-NA' || v === '415V') return '415V-NA';
  if (v === '208V-DELTA' || v === '208V') return '208V-DELTA';
  return undefined;
}

/**
 * Parses Raritan PX4 / APC metered PDU CSV or generic JSON telemetry exports
 * into structured SimulationConfig + per-device wattage/harmonic overrides.
 */
export class RaritanCsvTelemetryAdapter implements TelemetryAdapter {
  readonly id = 'raritan-csv';
  readonly name = 'Raritan PX4 / APC CSV & JSON Snapshot Adapter';
  readonly protocol = 'csv-snapshot' as const;

  parseSnapshot(raw: string): TelemetrySnapshotResult {
    const trimmed = raw.trim();
    if (!trimmed) {
      return {
        sourceLabel: this.name,
        deviceReadings: [],
        warnings: ['Snapshot input is empty.'],
      };
    }

    if (trimmed.startsWith('{')) {
      return this.parseJsonSnapshot(trimmed);
    }

    return this.parseCsvSnapshot(trimmed);
  }

  private parseJsonSnapshot(raw: string): TelemetrySnapshotResult {
    const warnings: string[] = [];
    try {
      const parsed = JSON.parse(raw) as {
        capturedAt?: string;
        ambientTempC?: number;
        voltageStandard?: string;
        nemaVoltageUnbalancePct?: number;
        thirdHarmonicOverride?: number | null;
        deviceReadings?: Array<{
          device?: string;
          matchQuery?: string;
          watts?: number;
          activeWatts?: number;
          thirdHarmonicRatio?: number;
          h3Pct?: number;
        }>;
      };

      const readings: TelemetryDeviceReading[] = [];
      for (const r of parsed.deviceReadings ?? []) {
        const query = (r.matchQuery ?? r.device ?? '').trim();
        const watts = Number(r.watts ?? r.activeWatts);
        if (!query || !Number.isFinite(watts) || watts < 0) continue;
        const h3 =
          r.thirdHarmonicRatio !== undefined
            ? Math.max(0, Math.min(0.6, Number(r.thirdHarmonicRatio)))
            : r.h3Pct !== undefined
            ? Math.max(0, Math.min(0.6, Number(r.h3Pct) / 100))
            : undefined;
        readings.push({ matchQuery: query, watts, thirdHarmonicRatio: h3 });
      }

      return {
        sourceLabel: 'JSON Telemetry Snapshot',
        capturedAt: parsed.capturedAt,
        ambientTempC:
          typeof parsed.ambientTempC === 'number' && Number.isFinite(parsed.ambientTempC)
            ? Math.max(20, Math.min(65, Math.round(parsed.ambientTempC)))
            : undefined,
        voltageStandard: parseVoltage(parsed.voltageStandard),
        nemaVoltageUnbalancePct:
          typeof parsed.nemaVoltageUnbalancePct === 'number' &&
          Number.isFinite(parsed.nemaVoltageUnbalancePct)
            ? Math.max(0, Math.min(5, parsed.nemaVoltageUnbalancePct))
            : undefined,
        thirdHarmonicOverride:
          parsed.thirdHarmonicOverride === null
            ? null
            : typeof parsed.thirdHarmonicOverride === 'number'
            ? Math.max(0, Math.min(0.6, parsed.thirdHarmonicOverride))
            : undefined,
        deviceReadings: readings,
        warnings,
      };
    } catch (err) {
      return {
        sourceLabel: 'JSON Telemetry Snapshot',
        deviceReadings: [],
        warnings: [
          `Invalid JSON snapshot: ${err instanceof Error ? err.message : 'parse error'}`,
        ],
      };
    }
  }

  private parseCsvSnapshot(raw: string): TelemetrySnapshotResult {
    const warnings: string[] = [];
    const deviceReadings: TelemetryDeviceReading[] = [];
    let capturedAt: string | undefined;
    let ambientTempC: number | undefined;
    let voltageStandard: VoltageStandard | undefined;
    let nemaVoltageUnbalancePct: number | undefined;

    const lines = raw.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('#')) {
        const kvMatch = line.slice(1).trim().match(/^([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
        if (kvMatch) {
          const [, key, val] = kvMatch;
          const k = key.toLowerCase();
          const v = val.trim();
          if (k === 'captured_at') capturedAt = v;
          else if (k === 'ambient_c' || k === 'ambient_temp_c') {
            const num = Number(v);
            if (Number.isFinite(num)) ambientTempC = Math.max(20, Math.min(65, Math.round(num)));
          } else if (k === 'voltage_standard') {
            voltageStandard = parseVoltage(v);
          } else if (k === 'nema_v_unbalance_pct') {
            const num = Number(v);
            if (Number.isFinite(num)) nemaVoltageUnbalancePct = Math.max(0, Math.min(5, num));
          }
        }
        continue;
      }

      if (/^(device|label|hostname|model)\s*,/i.test(line)) {
        continue;
      }

      const cols = line.split(',').map((c) => c.trim());
      if (cols.length < 2) {
        warnings.push(`Skipped malformed CSV row: "${line}"`);
        continue;
      }

      const matchQuery = cols[0];
      const watts = Number(cols[1]);
      if (!matchQuery || !Number.isFinite(watts) || watts < 0) {
        warnings.push(`Invalid wattage on row: "${line}"`);
        continue;
      }

      let thirdHarmonicRatio: number | undefined;
      if (cols[2] !== undefined && cols[2] !== '') {
        const h3Raw = Number(cols[2]);
        if (Number.isFinite(h3Raw)) {
          thirdHarmonicRatio = Math.max(0, Math.min(0.6, h3Raw > 1 ? h3Raw / 100 : h3Raw));
        }
      }

      deviceReadings.push({ matchQuery, watts, thirdHarmonicRatio });
    }

    return {
      sourceLabel: 'Raritan PX4 / APC CSV Snapshot',
      capturedAt,
      ambientTempC,
      voltageStandard,
      nemaVoltageUnbalancePct,
      deviceReadings,
      warnings,
    };
  }
}

/**
 * Parses DMTF Redfish PowerSubsystem / PowerDistributionMetrics / Chassis JSON payloads.
 */
export class DmtfRedfishTelemetryAdapter implements TelemetryAdapter {
  readonly id = 'dmtf-redfish';
  readonly name = 'DMTF Redfish PowerSubsystem / Metrics Adapter';
  readonly protocol = 'redfish-json' as const;

  parseSnapshot(raw: string): TelemetrySnapshotResult {
    const warnings: string[] = [];
    try {
      const data = JSON.parse(raw) as Record<string, unknown>;
      const readings: TelemetryDeviceReading[] = [];

      const envMetrics = data.EnvironmentMetrics as Record<string, unknown> | undefined;
      const tempObj = envMetrics?.TemperatureCelsius as Record<string, unknown> | undefined;
      const tempReading = Number(tempObj?.Reading ?? data.TemperatureCelsius);
      const ambientTempC =
        Number.isFinite(tempReading) && tempReading >= 15 && tempReading <= 70
          ? Math.max(20, Math.min(65, Math.round(tempReading)))
          : undefined;

      const extractMember = (m: Record<string, unknown>) => {
        const name = String(m.Name ?? m.Id ?? m.Model ?? '').trim();
        const ps = (m.PowerSubsystem ?? m.PowerMetrics ?? m.Metrics ?? {}) as Record<string, unknown>;
        const powerWattsObj = ps.PowerWatts as Record<string, unknown> | undefined;
        const watts = Number(
          ps.PowerConsumedWatts ??
            powerWattsObj?.Reading ??
            m.PowerConsumedWatts ??
            m.Reading
        );
        if (!name || !Number.isFinite(watts) || watts < 0) return;

        const harmonics = m.Harmonics as Record<string, unknown> | undefined;
        const h3Raw = Number(harmonics?.ThirdHarmonicPercent ?? harmonics?.ThirdHarmonicRatio);
        let thirdHarmonicRatio: number | undefined;
        if (Number.isFinite(h3Raw)) {
          thirdHarmonicRatio = Math.max(0, Math.min(0.6, h3Raw > 1 ? h3Raw / 100 : h3Raw));
        }

        readings.push({ matchQuery: name, watts: Math.round(watts), thirdHarmonicRatio });
      };

      if (Array.isArray(data.Members)) {
        for (const member of data.Members) {
          if (member && typeof member === 'object') {
            extractMember(member as Record<string, unknown>);
          }
        }
      } else {
        extractMember(data);
      }

      if (readings.length === 0 && ambientTempC === undefined) {
        warnings.push('No Redfish PowerConsumedWatts or EnvironmentMetrics readings recognized.');
      }

      return {
        sourceLabel: 'DMTF Redfish Telemetry',
        capturedAt: typeof data.Timestamp === 'string' ? data.Timestamp : undefined,
        ambientTempC,
        voltageStandard: parseVoltage(data.VoltageStandard),
        deviceReadings: readings,
        warnings,
      };
    } catch (err) {
      return {
        sourceLabel: 'DMTF Redfish Telemetry',
        deviceReadings: [],
        warnings: [
          `Invalid Redfish JSON: ${err instanceof Error ? err.message : 'parse error'}`,
        ],
      };
    }
  }
}

/**
 * Parses SNMP PDU Walk / MIB text (Raritan PDU2-MIB & APC PowerNet-MIB).
 */
export class SnmpPduWalkAdapter implements TelemetryAdapter {
  readonly id = 'snmp-walk';
  readonly name = 'SNMP PDU Walk (PDU2-MIB / PowerNet-MIB) Adapter';
  readonly protocol = 'snmp-walk' as const;

  parseSnapshot(raw: string): TelemetrySnapshotResult {
    const warnings: string[] = [];
    const deviceReadings: TelemetryDeviceReading[] = [];
    let ambientTempC: number | undefined;
    let voltageStandard: VoltageStandard | undefined;

    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const tempMatch = line.match(/temperature[^=]*=\s*(?:INTEGER|Gauge32|STRING):\s*"?([0-9.]+)"?/i);
      if (tempMatch) {
        const t = Number(tempMatch[1]);
        if (Number.isFinite(t)) {
          ambientTempC = Math.max(20, Math.min(65, Math.round(t > 120 ? t / 10 : t)));
        }
        continue;
      }

      const voltMatch = line.match(/voltage(?:Standard)?[^=]*=\s*STRING:\s*"([^"]+)"/i);
      if (voltMatch) {
        voltageStandard = parseVoltage(voltMatch[1]);
        continue;
      }

      // Match PDU2-MIB::outletActivePower."DGX H100" = Gauge32: 9950
      const outletMatch = line.match(
        /(?:outletActivePower|rPDUOutletActivePower|outletPower)\."([^"]+)"\s*=\s*(?:Gauge32|INTEGER|Unsigned32):\s*([0-9.]+)/i
      );
      if (outletMatch) {
        const matchQuery = outletMatch[1].trim();
        const watts = Number(outletMatch[2]);
        if (matchQuery && Number.isFinite(watts) && watts >= 0) {
          deviceReadings.push({ matchQuery, watts: Math.round(watts) });
        }
      }
    }

    if (deviceReadings.length === 0 && ambientTempC === undefined) {
      warnings.push('No PDU2-MIB / PowerNet-MIB outlet power or temperature OIDs matched.');
    }

    return {
      sourceLabel: 'SNMP PDU Walk',
      ambientTempC,
      voltageStandard,
      deviceReadings,
      warnings,
    };
  }
}

/**
 * Auto-detects telemetry format (DMTF Redfish JSON, generic JSON, SNMP MIB walk,
 * or Raritan/APC CSV) and routes to the appropriate adapter.
 */
export function parseAnyTelemetryPayload(raw: string): TelemetrySnapshotResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      sourceLabel: 'Telemetry Parser',
      deviceReadings: [],
      warnings: ['Telemetry input is empty.'],
    };
  }

  if (trimmed.startsWith('{')) {
    if (
      trimmed.includes('@odata.type') ||
      trimmed.includes('PowerSubsystem') ||
      trimmed.includes('PowerDistributionMetrics') ||
      trimmed.includes('PowerConsumedWatts') ||
      trimmed.includes('"Members"')
    ) {
      return new DmtfRedfishTelemetryAdapter().parseSnapshot(trimmed);
    }
    return new RaritanCsvTelemetryAdapter().parseSnapshot(trimmed);
  }

  if (/(?:PDU2-MIB|PowerNet-MIB)::[^\s]+/i.test(trimmed)) {
    return new SnmpPduWalkAdapter().parseSnapshot(trimmed);
  }

  return new RaritanCsvTelemetryAdapter().parseSnapshot(trimmed);
}

/**
 * Validates a browser WebSocket telemetry URL (strictly ws:// or wss://).
 */
export function validateTelemetryWebSocketUrl(rawUrl: string): {
  ok: boolean;
  url?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a WebSocket URL (ws:// or wss://).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return {
        ok: false,
        error: 'Telemetry stream URL must use the ws:// or wss:// protocol.',
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Invalid WebSocket URL format.' };
  }
}

/**
 * Live WebSocket telemetry client for streaming Redfish, SNMP-bridge, or JSON
 * power frames directly into the wyesim simulation store.
 */
export class RedfishWebSocketAdapter implements TelemetryAdapter {
  readonly id = 'redfish-ws';
  readonly name = 'DMTF Redfish / SNMP Live WebSocket Adapter';
  readonly protocol = 'redfish-websocket' as const;

  parseSnapshot(raw: string): TelemetrySnapshotResult {
    return parseAnyTelemetryPayload(raw);
  }

  connect(
    wsUrl: string,
    callbacks: {
      onSnapshot: (snapshot: TelemetrySnapshotResult) => void;
      onStatus: (status: WebSocketStreamStatus, detail?: string) => void;
    }
  ): LiveTelemetryStreamHandle {
    const validation = validateTelemetryWebSocketUrl(wsUrl);
    if (!validation.ok || !validation.url) {
      callbacks.onStatus('error', validation.error ?? 'Invalid WebSocket URL.');
      return { disconnect: () => undefined };
    }

    if (typeof WebSocket === 'undefined') {
      callbacks.onStatus('error', 'WebSocket API is unavailable in this environment.');
      return { disconnect: () => undefined };
    }

    callbacks.onStatus('connecting', `Connecting to ${validation.url}`);
    let closedByUser = false;
    const socket = new WebSocket(validation.url);

    socket.onopen = () => {
      callbacks.onStatus('connected', `Streaming from ${validation.url}`);
    };

    socket.onmessage = (event) => {
      const payload = typeof event.data === 'string' ? event.data : '';
      if (!payload.trim()) return;
      const parsed = this.parseSnapshot(payload);
      if (parsed.deviceReadings.length > 0 || parsed.ambientTempC !== undefined) {
        callbacks.onSnapshot({
          ...parsed,
          sourceLabel: `Live WS (${parsed.sourceLabel})`,
          capturedAt: parsed.capturedAt ?? new Date().toISOString(),
        });
      }
    };

    socket.onerror = () => {
      if (!closedByUser) {
        callbacks.onStatus(
          'error',
          `WebSocket connection to ${validation.url} failed or was refused.`
        );
      }
    };

    socket.onclose = () => {
      if (closedByUser) {
        callbacks.onStatus('disconnected', 'Telemetry stream closed.');
      } else {
        callbacks.onStatus('disconnected', 'Remote telemetry stream disconnected.');
      }
    };

    return {
      disconnect: () => {
        closedByUser = true;
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      },
    };
  }
}

export const defaultTelemetryAdapter = new RaritanCsvTelemetryAdapter();
export const redfishTelemetryAdapter = new DmtfRedfishTelemetryAdapter();
export const snmpTelemetryAdapter = new SnmpPduWalkAdapter();
export const liveWebSocketTelemetryAdapter = new RedfishWebSocketAdapter();
