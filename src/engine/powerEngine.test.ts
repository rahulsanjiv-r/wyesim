import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDeltaLineCurrents,
  computeWyeNeutralCurrent,
  evaluateRack,
} from './powerEngine';
import { autoBalance } from './autoBalancer';
import { RackDeviceInstance, SimulationConfig } from '../types/power';

const baseConfig = (overrides: Partial<SimulationConfig> = {}): SimulationConfig => ({
  voltageStandard: '415V-NA',
  feedAOnline: true,
  ambientTempC: 25,
  thirdHarmonicOverride: 0,
  nemaVoltageUnbalancePct: 0.5,
  pduAModelId: 'raritan-px4',
  pduBModelId: 'apc-apdu11450me',
  ...overrides,
});

// Test 1: Cascading Branch Trip (N-1)
test('1. Cascading Branch Trip (N-1): passes normal <=8A each, breaches 16A on Feed A loss', () => {
  // Use seamless storage nodes scaled to high draw so Normal mode shares 50/50 cleanly
  const seamlessDevices: RackDeviceInstance[] = [
    {
      instanceId: 's1',
      catalogId: 'dell-f710',
      label: 'High-Draw Load #1',
      uStart: 1,
      loadMode: 'max',
      customWatts: 2256, // 50% = 1128W => 5.0A each; 100% = 10.0A
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
    {
      instanceId: 's2',
      catalogId: 'dell-f710',
      label: 'High-Draw Load #2',
      uStart: 2,
      loadMode: 'max',
      customWatts: 2256, // 50% = 1128W => 5.0A each; 100% = 10.0A
      feedA: [{ pduSide: 'A', branchId: 'B2', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 1 }],
    },
  ];

  const normalEval = evaluateRack(seamlessDevices, baseConfig({ feedAOnline: true }));
  const b1Normal = normalEval.pduB.branches.find((b) => b.branchId === 'B1')!;
  assert.equal(normalEval.trippedBranchCount, 0);
  assert.ok(b1Normal.totalAmps <= 10.05 && b1Normal.totalAmps > 9.9, `expected ~10A, got ${b1Normal.totalAmps}`);
  assert.equal(b1Normal.tripped, false);

  const failoverEval = evaluateRack(seamlessDevices, baseConfig({ feedAOnline: false }));
  const b1Fail = failoverEval.pduB.branches.find((b) => b.branchId === 'B1')!;
  assert.equal(b1Fail.tripped, true);
  assert.equal(b1Fail.severity, 'critical');
  assert.ok(b1Fail.totalAmps > 16.0, `expected >16A on N-1, got ${b1Fail.totalAmps}`);
});

// Test 2: DGX H100 4-PSU Hard Shutdown
test('2. DGX H100 4-PSU Hard Shutdown: healthy in Normal, HARD_SHUTDOWN on Feed A loss', () => {
  const dgx: RackDeviceInstance = {
    instanceId: 'dgx-1',
    catalogId: 'dgx-h100',
    label: 'DGX H100',
    uStart: 1,
    loadMode: 'max',
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B3', outletIndex: 3 },
    ],
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B3', outletIndex: 3 },
    ],
  };

  const normalEval = evaluateRack([dgx], baseConfig({ feedAOnline: true }));
  assert.equal(normalEval.devices[0].status, 'ONLINE');
  assert.equal(normalEval.devices[0].energizedPsus, 6);
  assert.equal(normalEval.hardShutdownCount, 0);

  const failEval = evaluateRack([dgx], baseConfig({ feedAOnline: false }));
  assert.equal(failEval.devices[0].status, 'HARD_SHUTDOWN');
  assert.equal(failEval.devices[0].activeWatts, 0);
  assert.equal(failEval.devices[0].feedBAmps, 0);
  assert.equal(failEval.devices[0].energizedPsus, 3);
  assert.equal(failEval.hardShutdownCount, 1);
});

// Test 3: Dell XE9680 GPU Power Brake
test('3. Dell XE9680 GPU Power Brake: throttles to failoverLoadFactor without false branch overload', () => {
  const xe: RackDeviceInstance = {
    instanceId: 'xe-1',
    catalogId: 'dell-xe9680',
    label: 'Dell XE9680',
    uStart: 1,
    loadMode: 'max',
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
      { pduSide: 'A', branchId: 'B1', outletIndex: 5 },
    ],
    // Place all 3 Feed B cords on one 20A branch: full 11.5kW would be ~50A (trip!),
    // but 35% throttled draw = 4.025kW => ~17.5A across 3 cords; split across 2 branches: ~11.6A / ~5.8A
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
      { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
    ],
  };

  const failEval = evaluateRack([xe], baseConfig({ feedAOnline: false }));
  const dev = failEval.devices[0];
  assert.equal(dev.status, 'THROTTLED');
  assert.equal(Math.round(dev.activeWatts), Math.round(11500 * 0.35));
  assert.equal(failEval.trippedBranchCount, 0);
  assert.equal(failEval.throttledCount, 1);
});

// Test 4: Wye Neutral Current + 3rd Harmonics
test('4. Wye Neutral Current + 3rd Harmonics: Ia=22, Ib=39, Ic=46 + balanced 10A 3rd harmonics', () => {
  const linearOnly = computeWyeNeutralCurrent(22, 39, 46, 0, 0, 0);
  assert.ok(
    Math.abs(linearOnly.fundamentalNeutralAmps - 21.38) < 0.01,
    `expected I_F ≈ 21.38A, got ${linearOnly.fundamentalNeutralAmps}`
  );
  assert.equal(linearOnly.triplenHarmonicNeutralAmps, 0);

  const withHarmonics = computeWyeNeutralCurrent(22, 39, 46, 10, 10, 10);
  assert.ok(
    Math.abs(withHarmonics.fundamentalNeutralAmps - 21.38) < 0.01,
    `expected I_F ≈ 21.38A, got ${withHarmonics.fundamentalNeutralAmps}`
  );
  assert.equal(withHarmonics.triplenHarmonicNeutralAmps, 30);
  assert.ok(
    Math.abs(withHarmonics.totalNeutralAmps - 36.84) < 0.01,
    `expected I_N ≈ 36.84A, got ${withHarmonics.totalNeutralAmps}`
  );
});

// Test 5: Thermal-Magnetic Hot-Aisle Derating
test('5. Thermal-Magnetic Hot-Aisle Derating: 14.5A at 55°C passes hydraulic-magnetic, trips thermal-magnetic', () => {
  // Choose watts such that active current on Feed B B1 = 14.5A @ 240V, PF 0.94
  const targetWatts = 14.5 * 240 * 0.94;
  const device: RackDeviceInstance = {
    instanceId: 'hot-1',
    catalogId: 'dell-f710',
    label: 'Test Load 14.5A',
    uStart: 1,
    loadMode: 'max',
    customWatts: targetWatts,
    feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
    feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
  };

  const hydraulic = evaluateRack(
    [device],
    baseConfig({
      feedAOnline: false,
      ambientTempC: 55,
      pduBModelId: 'raritan-px4', // hydraulic-magnetic
    })
  );
  const hydBranch = hydraulic.pduB.branches.find((b) => b.branchId === 'B1')!;
  assert.equal(hydBranch.deratingFactor, 1.0);
  assert.equal(hydBranch.effectiveTripAmps, 16.0);
  assert.equal(hydBranch.tripped, false);

  const thermal = evaluateRack(
    [device],
    baseConfig({
      feedAOnline: false,
      ambientTempC: 55,
      pduBModelId: 'legacy-banked-60a', // thermal-magnetic
    })
  );
  const thBranch = thermal.pduB.branches.find((b) => b.branchId === 'B1')!;
  assert.ok(Math.abs(thBranch.deratingFactor - 0.85) < 1e-6);
  assert.ok(Math.abs(thBranch.effectiveTripAmps - 13.6) < 1e-6);
  assert.equal(thBranch.tripped, true);
});

// Test 6: CSP Auto-Balance Verification
test('6. CSP Auto-Balance: resolves N-1 trip with 0 tripped branches and <=10% unbalance in <50ms', () => {
  const unbalancedRack: RackDeviceInstance[] = [
    {
      instanceId: 'sm-1',
      catalogId: 'sm-8125gs',
      label: 'Supermicro #1',
      uStart: 1,
      loadMode: 'typical', // 9.5kW => 3 cords @ 13.74A each
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B1', outletIndex: 5 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 5 },
      ],
    },
    {
      instanceId: 'xe-1',
      catalogId: 'dell-xe9680',
      label: 'Dell XE9680 #1',
      uStart: 10,
      loadMode: 'typical', // Throttles to 35% = 3.22kW => 3 cords @ 4.66A each on N-1
      feedA: [
        { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 5 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 6 },
        { pduSide: 'B', branchId: 'B4', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B4', outletIndex: 4 },
      ],
    },
    {
      instanceId: 'f710-1',
      catalogId: 'dell-f710',
      label: 'PowerScale F710',
      uStart: 17,
      loadMode: 'max', // 887W => 3.93A on N-1
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
    {
      instanceId: 'qm-1',
      catalogId: 'nv-qm9700',
      label: 'NVIDIA QM9700',
      uStart: 19,
      loadMode: 'typical', // 747W => 3.28A on N-1
      feedA: [{ pduSide: 'A', branchId: 'B4', outletIndex: 3 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 0 }],
    },
    {
      instanceId: 'sn-1',
      catalogId: 'nv-sn5600',
      label: 'NVIDIA SN5600',
      uStart: 21,
      loadMode: 'typical', // 940W => 4.12A on N-1
      feedA: [{ pduSide: 'A', branchId: 'B4', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 1 }],
    },
  ];

  const cfg = baseConfig({
    feedAOnline: false,
    ambientTempC: 35,
    pduAModelId: 'apc-apdu11450me',
    pduBModelId: 'apc-apdu11450me',
  });
  const before = evaluateRack(unbalancedRack, cfg);
  assert.ok(before.trippedBranchCount > 0, 'precondition: unbalanced rack must trip B1');

  const result = autoBalance(unbalancedRack, cfg);
  assert.equal(result.solved, true, `solver failed: ${result.message}`);
  assert.equal(result.afterEval.trippedBranchCount, 0);
  assert.equal(result.afterEval.plugMismatchCount, 0);
  assert.equal(result.afterEval.samePduViolationCount, 0);
  assert.equal(result.afterEval.outletCollisionCount, 0);
  assert.ok(
    result.afterEval.pduB.currentUnbalancePct <= 10,
    `expected <= 10% unbalance, got ${result.afterEval.pduB.currentUnbalancePct}%`
  );
  assert.ok(
    result.solveTimeMs < 50,
    `expected < 50 ms solve time, got ${result.solveTimeMs} ms`
  );
});

// Test 7: Raritan PX4 rejects C21 & double-plugged outlet collision detection
test('7. Raritan PX4 rejects C21 plugs and engine flags double-plugged socket collisions', () => {
  const collidedRack: RackDeviceInstance[] = [
    {
      instanceId: 'xe-c21',
      catalogId: 'dell-xe9680',
      label: 'Dell XE9680 (C21)',
      uStart: 1,
      loadMode: 'typical',
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 }, // C13/C15/C19 on Raritan => mismatch!
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 }, // Double-plugged => collision!
        { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 3 }, // C13/C15/C19/C21 on APC => OK
        { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 5 },
      ],
    },
  ];

  const evalRes = evaluateRack(
    collidedRack,
    baseConfig({
      pduAModelId: 'raritan-px4',
      pduBModelId: 'apc-apdu11450me',
      feedAOnline: true,
    })
  );
  assert.equal(evalRes.plugMismatchCount, 3, 'all 3 C21 cords on Raritan PX4 must flag mismatch');
  assert.equal(evalRes.outletCollisionCount, 1, 'duplicate outletIndex on B1 must flag collision');
  assert.equal(evalRes.devices[0].hasOutletCollision, true);
  assert.equal(evalRes.overallStatus, 'critical');
});

// Test 8: Symmetric N-1 Auto-Balance (both Feed A loss AND Feed B loss)
test('8. Symmetric N-1 Auto-Balance: 0 tripped branches under BOTH Feed A loss and Feed B loss', () => {
  const symmetricRack: RackDeviceInstance[] = [
    {
      instanceId: 'sm-sym',
      catalogId: 'sm-8125gs',
      label: 'Supermicro #1',
      uStart: 1,
      loadMode: 'typical',
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B1', outletIndex: 5 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 5 },
      ],
    },
    {
      instanceId: 'xe-sym',
      catalogId: 'dell-xe9680',
      label: 'Dell XE9680 #1',
      uStart: 10,
      loadMode: 'typical',
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 6 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 4 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 6 },
        { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B2', outletIndex: 4 },
      ],
    },
    {
      instanceId: 'f710-sym',
      catalogId: 'dell-f710',
      label: 'PowerScale F710',
      uStart: 18,
      loadMode: 'max',
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
  ];

  const cfg = baseConfig({
    feedAOnline: true,
    feedBOnline: true,
    ambientTempC: 35,
    pduAModelId: 'apc-apdu11450me',
    pduBModelId: 'apc-apdu11450me',
  });

  const res = autoBalance(symmetricRack, cfg);
  assert.equal(res.solved, true, `symmetric solver failed: ${res.message}`);

  const evalFailA = evaluateRack(res.devices, { ...cfg, feedAOnline: false, feedBOnline: true });
  const evalFailB = evaluateRack(res.devices, { ...cfg, feedAOnline: true, feedBOnline: false });
  assert.equal(evalFailA.trippedBranchCount, 0, 'Feed A loss must have 0 trips');
  assert.equal(evalFailB.trippedBranchCount, 0, 'Feed B loss must have 0 trips');
  assert.ok(
    evalFailA.pduB.currentUnbalancePct <= 15,
    `Expected PDU B unbalance <= 15%, got ${evalFailA.pduB.currentUnbalancePct.toFixed(1)}%`
  );
  assert.ok(
    evalFailB.pduA.currentUnbalancePct <= 15,
    `Expected PDU A unbalance <= 15%, got ${evalFailB.pduA.currentUnbalancePct.toFixed(1)}%`
  );
});

// Test 9: 3-Feed N+1 topology saves DGX H100 & Single-Branch Trip override works
test('9. 3-Feed N+1 keeps DGX H100 online on feed loss & single-branch trip opens specific breaker', () => {
  const dgx: RackDeviceInstance = {
    instanceId: 'dgx-n1',
    catalogId: 'dgx-h100',
    label: 'DGX H100',
    uStart: 1,
    loadMode: 'typical',
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B3', outletIndex: 3 },
    ],
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B3', outletIndex: 3 },
    ],
  };

  const eval3Feed = evaluateRack(
    [dgx],
    baseConfig({
      feedAOnline: false,
      feedBOnline: true,
      topologyMode: '3-feed-N+1',
      pduAModelId: 'apc-apdu11450me',
      pduBModelId: 'apc-apdu11450me',
    })
  );
  assert.equal(eval3Feed.devices[0].status, 'ONLINE');
  assert.equal(eval3Feed.devices[0].energizedPsus, 4);
  assert.equal(eval3Feed.hardShutdownCount, 0);

  const evalBranchTrip = evaluateRack(
    [dgx],
    baseConfig({
      feedAOnline: true,
      feedBOnline: true,
      trippedBranchOverrides: ['A:B1'],
      pduAModelId: 'apc-apdu11450me',
      pduBModelId: 'apc-apdu11450me',
    })
  );
  const b1A = evalBranchTrip.pduA.branches.find((b) => b.branchId === 'B1')!;
  assert.equal(b1A.manuallyTripped, true);
  assert.equal(b1A.tripped, true);
  assert.equal(b1A.totalAmps, 0);
  assert.equal(evalBranchTrip.devices[0].energizedPsus, 5);
  assert.equal(evalBranchTrip.devices[0].status, 'ONLINE');
});

// Test 10: Custom Hardware Builder registration + evaluation + CSP balancing
test('10. Custom Hardware Builder spec registers, evaluates apparent current, and auto-balances cleanly', async () => {
  const { registerCustomDeviceSpec, clearCustomDeviceSpecs } = await import('./powerEngine');
  registerCustomDeviceSpec({
    id: 'custom-hgx-4u',
    model: 'Custom 4U HGX Node',
    vendor: 'Custom Lab',
    category: 'compute',
    uHeight: 4,
    maxWatts: 6400,
    typicalWatts: 4800,
    powerFactor: 0.96,
    psuCount: 4,
    psusPerFeed: 2,
    minPsusRequired: 2,
    plug: 'C19',
    failoverBehavior: 'seamless',
    failoverLoadFactor: 1.0,
    defaultThirdHarmonicRatio: 0.14,
    notes: 'User-configured 2+2 C19 compute chassis.',
  });

  const dev: RackDeviceInstance = {
    instanceId: 'cust-1',
    catalogId: 'custom-hgx-4u',
    label: 'Custom 4U HGX Node #1',
    uStart: 1,
    loadMode: 'typical', // 4800W => 2400W per cord on N-1 => 2400 / (240 * 0.96) = 10.42A per cord
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
    ],
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
    ],
  };

  const cfg = baseConfig({ feedAOnline: false, pduAModelId: 'apc-apdu11450me', pduBModelId: 'apc-apdu11450me' });
  const before = evaluateRack([dev], cfg);
  assert.equal(before.trippedBranchCount, 1, '2 cords @ 10.42A on B1 must exceed 16A limit');

  const bal = autoBalance([dev], cfg);
  assert.equal(bal.solved, true);
  assert.equal(bal.afterEval.trippedBranchCount, 0);
  clearCustomDeviceSpecs();
});

// Test 11: TelemetryAdapter CSV and JSON snapshot parsing
test('11. RaritanCsvTelemetryAdapter parses CSV metadata, device watts, and JSON snapshots', async () => {
  const { defaultTelemetryAdapter, SAMPLE_RARITAN_TELEMETRY_CSV } = await import(
    './telemetryAdapter'
  );
  const csvRes = defaultTelemetryAdapter.parseSnapshot(SAMPLE_RARITAN_TELEMETRY_CSV);
  assert.equal(csvRes.ambientTempC, 48);
  assert.equal(csvRes.voltageStandard, '415V-NA');
  assert.equal(csvRes.nemaVoltageUnbalancePct, 1.4);
  assert.equal(csvRes.deviceReadings.length, 6);
  assert.equal(csvRes.deviceReadings[0].watts, 9800);
  assert.ok(Math.abs((csvRes.deviceReadings[0].thirdHarmonicRatio ?? 0) - 0.16) < 1e-6);

  const jsonRes = defaultTelemetryAdapter.parseSnapshot(
    JSON.stringify({
      ambientTempC: 55,
      voltageStandard: '400V-IEC',
      deviceReadings: [{ device: 'DGX H100', watts: 9100, h3Pct: 18 }],
    })
  );
  assert.equal(jsonRes.ambientTempC, 55);
  assert.equal(jsonRes.voltageStandard, '400V-IEC');
  assert.equal(jsonRes.deviceReadings.length, 1);
  assert.equal(jsonRes.deviceReadings[0].watts, 9100);
});

// Test 12: Community /catalog schema & datasheet_url enforcement
test('12. Hardware /catalog directory validates schemaVersion 1.0 and mandatory datasheet_url', async () => {
  const path = await import('path');
  const { validateCatalogDirectory, validateCatalogEntry } = await import(
    '../../scripts/validate-catalog'
  );
  const catalogDir = path.resolve(process.cwd(), 'catalog');
  const { checkedFiles, issues } = validateCatalogDirectory(catalogDir);
  assert.ok(checkedFiles >= 10, `expected >= 10 catalog JSON files, found ${checkedFiles}`);
  assert.equal(issues.length, 0, `unexpected catalog issues: ${JSON.stringify(issues)}`);

  const badIssues = validateCatalogEntry({ kind: 'server', id: 'no-cite', model: 'Bad' }, 'bad.json');
  assert.ok(
    badIssues.some((i) => i.message.includes('datasheet_url')),
    'validator must reject entries missing datasheet_url'
  );
  assert.ok(
    badIssues.some((i) => i.message.includes('schemaVersion')),
    'validator must reject entries missing schemaVersion'
  );
});

// Test 13: 208V 3-Phase Delta topology physics (208V L-L cord draw + 0A neutral)
test('13. 208V-DELTA increases cord current by 240/208 (1.1538x) and zeros neutral conductor current', () => {
  const dev: RackDeviceInstance = {
    instanceId: 'sm-delta',
    catalogId: 'sm-8125gs',
    label: 'Supermicro #1',
    uStart: 1,
    loadMode: 'typical',
    customWatts: 4500, // Cold-redundancy puts 4500W on Feed A => 1500W/cord (6.51A @ 240V, 7.51A @ 208V; 2 on B1 <= 16A)
    // Place 2 cords on B1 (L1) and 1 cord on B4 (L1) so all load stays on L1 without tripping 16A breakers at 208V
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
      { pduSide: 'A', branchId: 'B4', outletIndex: 3 },
    ],
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
      { pduSide: 'B', branchId: 'B4', outletIndex: 3 },
    ],
  };

  const wyeEval = evaluateRack(
    [dev],
    baseConfig({
      voltageStandard: '415V-NA',
      feedAOnline: true,
      feedBOnline: true,
      thirdHarmonicOverride: 0.4,
    })
  );
  const deltaEval = evaluateRack(
    [dev],
    baseConfig({
      voltageStandard: '208V-DELTA',
      feedAOnline: true,
      feedBOnline: true,
      thirdHarmonicOverride: 0.4,
    })
  );

  assert.equal(wyeEval.isDeltaTopology, false);
  assert.equal(deltaEval.isDeltaTopology, true);
  assert.equal(deltaEval.vLN, 208);

  // Under 208V-DELTA, each cord draws 1500 / (208 * 0.96) = 7.512A vs 1500 / (240 * 0.96) = 6.510A
  const wyeCordAmps = wyeEval.devices[0].cords[0].amps;
  const deltaCordAmps = deltaEval.devices[0].cords[0].amps;
  assert.ok(
    Math.abs(deltaCordAmps / wyeCordAmps - 240 / 208) < 1e-6,
    `Expected exact 240/208 ratio, got ${deltaCordAmps / wyeCordAmps}`
  );

  // Neutral conductor does not exist in Delta: I_F = 0, I_3N = 0, I_N = 0, neutralWarning = false
  assert.ok(wyeEval.pduA.totalNeutralAmps > 15, 'precondition: unbalanced Wye has non-zero neutral');
  assert.equal(deltaEval.pduA.isDeltaTopology, true);
  assert.equal(deltaEval.pduA.fundamentalNeutralAmps, 0);
  assert.equal(deltaEval.pduA.triplenHarmonicNeutralAmps, 0);
  assert.equal(deltaEval.pduA.totalNeutralAmps, 0);
  assert.equal(deltaEval.pduA.neutralWarning, false);
});

// Test 14: Shareable Base64 URL state roundtrip (config + devices + customSpecs)
test('14. urlState encodes and decodes rack state cleanly via URL-safe Base64', async () => {
  const { encodeRackState, decodeRackState, decodeRackStateFromSearch } = await import(
    '../utils/urlState'
  );
  const samplePayload = {
    v: 1 as const,
    config: baseConfig({
      voltageStandard: '208V-DELTA',
      ambientTempC: 48,
      topologyMode: '3-feed-N+1',
      trippedBranchOverrides: ['A:B2'],
    }),
    devices: [
      {
        instanceId: 'dev-share-1',
        catalogId: 'sm-8125gs',
        label: 'GPU Node α-1',
        uStart: 1,
        loadMode: 'max' as const,
        feedA: [
          { pduSide: 'A' as const, branchId: 'B1', outletIndex: 3 },
          { pduSide: 'A' as const, branchId: 'B2', outletIndex: 3 },
          { pduSide: 'A' as const, branchId: 'B3', outletIndex: 3 },
        ],
        feedB: [
          { pduSide: 'B' as const, branchId: 'B1', outletIndex: 3 },
          { pduSide: 'B' as const, branchId: 'B2', outletIndex: 3 },
          { pduSide: 'B' as const, branchId: 'B3', outletIndex: 3 },
        ],
      },
    ],
  };

  const token = encodeRackState(samplePayload);
  assert.ok(!/[+/=]/.test(token), 'token must be URL-safe Base64 without +, /, or =');

  const decoded = decodeRackState(token);
  assert.ok(decoded !== null, 'decoded payload must not be null');
  assert.equal(decoded!.config.voltageStandard, '208V-DELTA');
  assert.equal(decoded!.config.ambientTempC, 48);
  assert.equal(decoded!.devices[0].label, 'GPU Node α-1');
  assert.deepEqual(decoded!.config.trippedBranchOverrides, ['A:B2']);

  const fromSearch = decodeRackStateFromSearch(`?autostart=1&state=${token}`);
  assert.ok(fromSearch !== null);
  assert.equal(fromSearch!.devices.length, 1);

  assert.equal(decodeRackState('not-valid-base64!!!'), null);
});

// Test 15: Multi-wave iterative cascading breaker trip convergence
test('15. Iterative cascading trip loop propagates Wave 1 (A:B1) -> Wave 2 (B:B2) -> convergence', () => {
  // Each server draws 2707.2W => 12.0A total @ 240V PF 0.94 (6.0A/cord normally, 12.0A on N-1)
  const w12A = 12.0 * 240 * 0.94;
  const cascadeDevices: RackDeviceInstance[] = [
    {
      instanceId: 'c1',
      catalogId: 'dell-f710',
      label: 'Cascade Node #1',
      uStart: 1,
      loadMode: 'max',
      customWatts: w12A,
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 0 }],
    },
    {
      instanceId: 'c2',
      catalogId: 'dell-f710',
      label: 'Cascade Node #2',
      uStart: 2,
      loadMode: 'max',
      customWatts: w12A,
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 1 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 1 }],
    },
    {
      instanceId: 'c3',
      catalogId: 'dell-f710',
      label: 'Survivor Node #3',
      uStart: 3,
      loadMode: 'max',
      customWatts: w12A,
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 2 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
  ];

  const ev = evaluateRack(cascadeDevices, baseConfig({ feedAOnline: true, feedBOnline: true }));

  assert.equal(ev.cascadeWaves.length, 2, `expected 2 cascade waves, got ${ev.cascadeWaves.length}`);
  assert.deepEqual(ev.cascadeWaves[0].trippedBranches, ['A:B1']);
  assert.deepEqual(ev.cascadeWaves[1].trippedBranches, ['B:B2']);

  const b1A = ev.pduA.branches.find((b) => b.branchId === 'B1')!;
  const b2B = ev.pduB.branches.find((b) => b.branchId === 'B2')!;
  const b1B = ev.pduB.branches.find((b) => b.branchId === 'B1')!;

  assert.equal(b1A.tripped, true);
  assert.equal(b1A.trippedWave, 1);
  assert.ok(b1A.totalAmps > 16.0, `expected A:B1 fault peak >16A, got ${b1A.totalAmps}`);
  assert.equal(b1A.postTripAmps, 0);

  assert.equal(b2B.tripped, true);
  assert.equal(b2B.trippedWave, 2);
  assert.ok(b2B.totalAmps > 16.0, `expected B:B2 fault peak >16A, got ${b2B.totalAmps}`);
  assert.equal(b2B.postTripAmps, 0);

  assert.equal(b1B.tripped, false);
  assert.ok(Math.abs(b1B.totalAmps - 12.0) < 0.05, `expected B:B1 survivor ~12A, got ${b1B.totalAmps}`);

  const devC1 = ev.devices.find((d) => d.instanceId === 'c1')!;
  const devC2 = ev.devices.find((d) => d.instanceId === 'c2')!;
  const devC3 = ev.devices.find((d) => d.instanceId === 'c3')!;
  assert.equal(devC1.status, 'HARD_SHUTDOWN');
  assert.equal(devC2.status, 'HARD_SHUTDOWN');
  assert.equal(devC3.status, 'ONLINE');
  assert.equal(ev.hardShutdownCount, 2);
});

// Test 16: Exact 208V 3-Phase Delta line-to-line phasor sums (not naive sqrt(3))
test('16. 208V Delta phasor math: exact sqrt(3) on balanced loads, exact KCL on unbalanced legs', () => {
  const balanced = computeDeltaLineCurrents(10, 10, 10);
  const expectedBalanced = 10 * Math.sqrt(3);
  assert.ok(Math.abs(balanced.L1 - expectedBalanced) < 1e-6);
  assert.ok(Math.abs(balanced.L2 - expectedBalanced) < 1e-6);
  assert.ok(Math.abs(balanced.L3 - expectedBalanced) < 1e-6);

  // Single-leg load on L1-L2 (I_AB = 10A, I_BC = 0, I_CA = 0) => L1=10A, L2=10A, L3=0A
  const singleLeg = computeDeltaLineCurrents(10, 0, 0);
  assert.ok(Math.abs(singleLeg.L1 - 10) < 1e-6);
  assert.ok(Math.abs(singleLeg.L2 - 10) < 1e-6);
  assert.ok(Math.abs(singleLeg.L3 - 0) < 1e-6);

  // Two-leg unbalanced (I_AB = 10A, I_BC = 5A, I_CA = 0A) => L2 = sqrt(100+25+50) = sqrt(175)
  const twoLeg = computeDeltaLineCurrents(10, 5, 0);
  assert.ok(Math.abs(twoLeg.L1 - 10) < 1e-6);
  assert.ok(Math.abs(twoLeg.L2 - Math.sqrt(175)) < 1e-6);
  assert.ok(Math.abs(twoLeg.L3 - 5) < 1e-6);

  // End-to-end rack evaluation check: single cord on A:B1 (L1-L2) must produce L1=I_cord, L2=I_cord, L3=0
  const singleCordDev: RackDeviceInstance = {
    instanceId: 'delta-kcl-1',
    catalogId: 'dell-f710',
    label: 'Single Leg Load',
    uStart: 1,
    loadMode: 'max',
    customWatts: 2080, // 1040W per feed => 1040 / (208 * 0.94) = 5.31915A
    feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
    feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
  };
  const ev = evaluateRack(
    [singleCordDev],
    baseConfig({ voltageStandard: '208V-DELTA', feedAOnline: true, feedBOnline: true })
  );
  const b1Amps = ev.pduA.branches.find((b) => b.branchId === 'B1')!.totalAmps;
  assert.ok(Math.abs(ev.pduA.phaseAmps.L1 - b1Amps) < 1e-6);
  assert.ok(Math.abs(ev.pduA.phaseAmps.L2 - b1Amps) < 1e-6);
  assert.ok(Math.abs(ev.pduA.phaseAmps.L3 - 0) < 1e-6);
  assert.equal(ev.pduA.totalNeutralAmps, 0);
});

// Test 17: Real physical 3-Feed N+1 (PDU C, 2+2+2 wiring) failover modeling
test('17. Physical 3-Feed N+1 models PDU C (2+2+2): survives A, B, or C loss; shuts down on double loss', () => {
  const dgx: RackDeviceInstance = {
    instanceId: 'dgx-3feed',
    catalogId: 'dgx-h100',
    label: 'DGX H100 (3-Feed)',
    uStart: 1,
    loadMode: 'typical',
    feedA: [
      { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'A', branchId: 'B3', outletIndex: 3 },
    ],
    feedB: [
      { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
      { pduSide: 'B', branchId: 'B3', outletIndex: 3 },
    ],
  };

  const cfg3 = baseConfig({
    topologyMode: '3-feed-N+1',
    pduAModelId: 'apc-apdu11450me',
    pduBModelId: 'apc-apdu11450me',
    pduCModelId: 'apc-apdu11450me',
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
  });

  const normal = evaluateRack([dgx], cfg3);
  assert.ok(normal.pduC !== undefined, 'evaluation.pduC must be present in 3-feed-N+1');
  assert.equal(normal.devices[0].status, 'ONLINE');
  assert.equal(normal.devices[0].energizedPsus, 6);
  assert.ok(
    Math.abs(normal.devices[0].feedAAmps - normal.devices[0].feedCAmps) < 0.05,
    'Normal 2+2+2 should split current equally across PDUs A, B, C'
  );

  // Survives Feed A loss, Feed B loss, and Feed C loss independently (4/6 PSUs)
  const lossA = evaluateRack([dgx], { ...cfg3, feedAOnline: false });
  const lossB = evaluateRack([dgx], { ...cfg3, feedBOnline: false });
  const lossC = evaluateRack([dgx], { ...cfg3, feedCOnline: false });
  for (const res of [lossA, lossB, lossC]) {
    assert.equal(res.devices[0].status, 'ONLINE');
    assert.equal(res.devices[0].energizedPsus, 4);
    assert.equal(res.hardShutdownCount, 0);
  }
  assert.equal(lossC.devices[0].feedCAmps, 0);
  assert.equal(lossC.pduC!.online, false);

  // Double feed loss (A + C offline => only 2/6 PSUs < 4 required) must trigger HARD_SHUTDOWN
  const doubleLoss = evaluateRack([dgx], { ...cfg3, feedAOnline: false, feedCOnline: false });
  assert.equal(doubleLoss.devices[0].energizedPsus, 2);
  assert.equal(doubleLoss.devices[0].status, 'HARD_SHUTDOWN');
  assert.equal(doubleLoss.hardShutdownCount, 1);
});

// Test 18: Compressed deflate-raw URL state (z1.) & v1 backward compatibility
test('18. urlState compresses rack snapshots with deflate-raw (z1.) and stays v1-compatible', async () => {
  const {
    encodeRackState,
    encodeRackStateCompressed,
    decodeRackStateAsync,
    decodeRackStateFromSearchAsync,
  } = await import('../utils/urlState');
  const { DEMO_UNBALANCED_PRESET } = await import('../data/presets');

  const payload = {
    v: 1 as const,
    config: DEMO_UNBALANCED_PRESET.config,
    devices: DEMO_UNBALANCED_PRESET.devices,
  };

  const rawToken = encodeRackState(payload);
  const compressedToken = await encodeRackStateCompressed(payload);

  assert.ok(compressedToken.startsWith('z1.'), `expected z1. prefix, got ${compressedToken.slice(0, 8)}`);
  assert.ok(!/[+/=]/.test(compressedToken.slice(3)), 'z1 payload must be URL-safe Base64');
  assert.ok(
    compressedToken.length < rawToken.length * 0.65,
    `expected compressed token (${compressedToken.length}) to be <65% of raw (${rawToken.length})`
  );

  const decodedCompressed = await decodeRackStateAsync(compressedToken);
  assert.ok(decodedCompressed !== null);
  assert.equal(decodedCompressed!.devices.length, payload.devices.length);
  assert.equal(decodedCompressed!.config.voltageStandard, payload.config.voltageStandard);

  const fromSearch = await decodeRackStateFromSearchAsync(`?autostart=1&state=${compressedToken}`);
  assert.ok(fromSearch !== null);
  assert.equal(fromSearch!.devices[0].label, payload.devices[0].label);

  // Backward compatibility: decodeRackStateAsync also handles raw v1 tokens
  const decodedLegacy = await decodeRackStateAsync(rawToken);
  assert.ok(decodedLegacy !== null);
  assert.equal(decodedLegacy!.devices.length, payload.devices.length);
});




