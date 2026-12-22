import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoBalanceRow,
  autoPatchDevice,
  createInitialRowRacks,
  createTemplateRack,
  evaluateRow,
  formatTemperature,
  reevaluateSingleRackInRow,
} from './rowEngine';
import { getDeviceSpec } from './powerEngine';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  parseWorkspaceJson,
  serializeWorkspaceJson,
} from '../utils/workspaceJson';
import { computeCableStrokeWidth, PHASE_VISUAL } from '../utils/phaseStyle';
import { useRackStore } from '../store/useRackStore';

test('evaluateRow aggregates Busway A/B kW, phase amps, neutral current, and unbalance across multiple racks', () => {
  const racks = createInitialRowRacks();
  const rowEval = evaluateRow(racks, { buswayAOnline: true, buswayBOnline: true });

  assert.equal(rowEval.rackCount, racks.length);
  assert.ok(rowEval.totalActiveWatts > 30000, 'Seed row should draw > 30 kW combined');
  assert.ok(rowEval.totalApparentKva > 30, 'Seed row should report > 30 kVA combined');

  const sumRackKw = Object.values(rowEval.rackEvaluations).reduce(
    (sum, ev) => sum + ev.totalActiveWatts,
    0
  );
  assert.ok(
    Math.abs(sumRackKw - rowEval.totalActiveWatts) < 0.01,
    'Row total active watts must equal sum of rack active watts'
  );

  const sumBusAL1 = Object.values(rowEval.rackEvaluations).reduce(
    (sum, ev) => sum + ev.pduA.phaseAmps.L1,
    0
  );
  assert.ok(
    Math.abs(sumBusAL1 - rowEval.buswayA.phaseAmps.L1) < 0.05,
    'Busway A L1 amps must equal sum of per-rack PDU A L1 amps'
  );
  assert.ok(rowEval.buswayA.totalNeutralAmps >= 0);
  assert.ok(rowEval.buswayB.totalNeutralAmps >= 0);
});

test('Busway A Offline fault propagates across every rack in the row', () => {
  const racks = createInitialRowRacks();
  const rowFault = evaluateRow(racks, { buswayAOnline: false, buswayBOnline: true });

  assert.equal(rowFault.buswayA.online, false);
  assert.equal(rowFault.buswayB.online, true);
  for (const rack of racks) {
    const ev = rowFault.rackEvaluations[rack.id];
    assert.equal(ev.feedAOnline, false);
    assert.equal(ev.pduA.online, false);
  }
  assert.ok(
    rowFault.totalTrippedBranches > 0 || rowFault.totalHardShutdowns > 0,
    'Losing Busway A across the unbalanced demo row should trigger branch trips or shutdowns'
  );
});

test('reevaluateSingleRackInRow matches full evaluateRow and scales smoothly to 54 racks', () => {
  const base = createInitialRowRacks();
  const largeRow = [...base];
  for (let i = 0; i < 50; i++) {
    largeRow.push(
      createTemplateRack({
        index: base.length + i + 1,
        role: i % 2 === 0 ? 'AI Compute' : 'Storage',
        location: `Row B · Pod ${Math.floor(i / 10) + 1}`,
      })
    );
  }

  assert.equal(largeRow.length, 54);
  const busway = { buswayAOnline: true, buswayBOnline: true };
  const fullBefore = evaluateRow(largeRow, busway);

  const mutatedRack = {
    ...largeRow[1],
    config: {
      ...largeRow[1].config,
      ambientTempC: 55,
    },
  };
  const updatedList = largeRow.map((r) => (r.id === mutatedRack.id ? mutatedRack : r));

  const t0 = performance.now();
  const incremental = reevaluateSingleRackInRow(
    updatedList,
    fullBefore,
    mutatedRack.id,
    busway
  );
  const elapsedMs = performance.now() - t0;

  const fullAfter = evaluateRow(updatedList, busway);
  assert.ok(
    Math.abs(incremental.totalActiveWatts - fullAfter.totalActiveWatts) < 0.01,
    'Incremental evaluation totalActiveWatts must match full row evaluation'
  );
  assert.ok(
    Math.abs(incremental.buswayA.phaseAmps.L1 - fullAfter.buswayA.phaseAmps.L1) < 0.01,
    'Incremental evaluation Busway A L1 must match full row evaluation'
  );
  assert.ok(
    Math.abs(incremental.rowUnbalancePct - fullAfter.rowUnbalancePct) < 0.01,
    'Incremental evaluation row unbalance must match full row evaluation'
  );
  assert.ok(
    elapsedMs < 250,
    `Expected incremental single-rack update < 250ms, took ${elapsedMs.toFixed(1)}ms`
  );
});

test('autoBalanceRow reduces row-wide upstream Busway unbalance with zero tripped branches and zero socket collisions', () => {
  const racks = createInitialRowRacks();
  const result = autoBalanceRow(racks, { buswayAOnline: true, buswayBOnline: true });

  assert.ok(
    result.afterRowEval.rowUnbalancePct <= result.beforeRowEval.rowUnbalancePct,
    `Expected row unbalance to improve or stay optimal (${result.beforeRowEval.rowUnbalancePct.toFixed(1)}% -> ${result.afterRowEval.rowUnbalancePct.toFixed(1)}%)`
  );
  assert.ok(
    result.afterRowEval.rowUnbalancePct < 10,
    `Expected balanced row unbalance < 10%, got ${result.afterRowEval.rowUnbalancePct.toFixed(1)}%`
  );
  assert.equal(result.afterRowEval.totalTrippedBranches, 0);
  assert.equal(result.afterRowEval.totalHardShutdowns, 0);

  // Verify zero socket collisions within every rack
  for (const rack of result.racks) {
    const seen = new Set<string>();
    for (const dev of rack.devices) {
      for (const cord of [...dev.feedA, ...dev.feedB]) {
        const key = `${cord.pduSide}:${cord.branchId}:${cord.outletIndex}`;
        assert.equal(seen.has(key), false, `Duplicate socket assignment ${key} in ${rack.name}`);
        seen.add(key);
      }
    }
  }
});

test('autoPatchDevice (O) routes detached PSUs to nearest compatible, unoccupied, phase-balanced sockets', () => {
  const racks = createInitialRowRacks();
  const rack = racks[0];
  const target = rack.devices[0];
  const spec = getDeviceSpec(target.catalogId);

  // Simulate Move (M) detaching all cables on the first server
  const detachedDevices = rack.devices.map((d) =>
    d.instanceId === target.instanceId ? { ...d, feedA: [], feedB: [] } : d
  );

  const patched = autoPatchDevice(detachedDevices, target.instanceId, rack.config);
  assert.equal(patched.patchedCords, spec.psuCount);

  const updated = patched.devices.find((d) => d.instanceId === target.instanceId)!;
  assert.equal(updated.feedA.length + updated.feedB.length, spec.psuCount);

  // Ensure no collisions with other servers in the rack
  const seen = new Set<string>();
  for (const dev of patched.devices) {
    for (const cord of [...dev.feedA, ...dev.feedB]) {
      const key = `${cord.pduSide}:${cord.branchId}:${cord.outletIndex}`;
      assert.equal(seen.has(key), false, `Auto-patch caused collision on ${key}`);
      seen.add(key);
    }
  }
});

test('workspaceJson serializes and parses full multi-rack workspace + settings losslessly', () => {
  const racks = createInitialRowRacks();
  const settings = {
    ...DEFAULT_WORKSPACE_SETTINGS,
    theme: 'dark' as const,
    faultRedAccent: true,
    cableStyle: 'orthogonal' as const,
    uNumbering: 'top-down' as const,
    tempUnit: 'F' as const,
  };

  const json = serializeWorkspaceJson({
    racks,
    activeRackId: racks[1].id,
    buswayAOnline: false,
    buswayBOnline: true,
    settings,
    customSpecs: [],
  });

  const parsed = parseWorkspaceJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.workspace.schema, 'wyesim-workspace/v1');
    assert.equal(parsed.workspace.racks.length, racks.length);
    assert.equal(parsed.workspace.activeRackId, racks[1].id);
    assert.equal(parsed.workspace.buswayAOnline, false);
    assert.equal(parsed.workspace.buswayBOnline, true);
    assert.equal(parsed.workspace.settings.theme, 'dark');
    assert.equal(parsed.workspace.settings.faultRedAccent, true);
    assert.equal(parsed.workspace.settings.cableStyle, 'orthogonal');
    assert.equal(parsed.workspace.settings.uNumbering, 'top-down');
    assert.equal(parsed.workspace.settings.tempUnit, 'F');
  }

  const invalid = parseWorkspaceJson('{"schema":"wrong","racks":[]}');
  assert.equal(invalid.ok, false);
});

test('Monochrome phase line patterns, amperage-scaled stroke width, and temperature formatting', () => {
  assert.equal(PHASE_VISUAL.L1.dashArray, undefined, 'L1 must be solid');
  assert.ok(PHASE_VISUAL.L2.dashArray && PHASE_VISUAL.L2.dashArray.includes(' '), 'L2 must be dashed');
  assert.ok(
    PHASE_VISUAL.L3.dashArray && PHASE_VISUAL.L3.dashArray !== PHASE_VISUAL.L2.dashArray,
    'L3 must be dotted and distinct from L2'
  );

  assert.equal(computeCableStrokeWidth(0), 1.25);
  assert.ok(computeCableStrokeWidth(10) > computeCableStrokeWidth(2));
  assert.equal(computeCableStrokeWidth(40), 3.2, 'Resting stroke width caps cleanly at 3.2px');
  assert.equal(computeCableStrokeWidth(40, { tripped: true }), 3.5, 'Tripped stroke width caps at 3.5px');

  assert.equal(formatTemperature(25, 'C'), '25°C');
  assert.equal(formatTemperature(25, 'F'), '77°F');
});

test('useRackStore defaults to Monochrome + Signal Red on Faults and supports Grab/Move detach, Auto-Patch, and cross-rack server migration', () => {
  const store = useRackStore.getState();

  assert.equal(store.faultRedAccent, true, 'Calibrated Signal Red on Faults must be default (faultRedAccent === true)');
  store.setFaultRedAccent(false);
  assert.equal(useRackStore.getState().faultRedAccent, false, 'Pure grayscale opt-out works');
  store.setFaultRedAccent(true);
  assert.equal(store.moveMode, 'grab');

  const initialCount = store.racks.length;
  store.addRack({
    name: 'T99 · Test Cabinet',
    role: 'Network',
    location: 'Row Z · Lab',
  });
  assert.equal(useRackStore.getState().racks.length, initialCount + 1);

  const newRackId = useRackStore.getState().racks[initialCount].id;
  const sourceRackId = useRackStore.getState().racks[0].id;
  useRackStore.getState().setActiveRack(sourceRackId, false);

  const firstDevice = useRackStore.getState().devices[0];
  const firstSpec = getDeviceSpec(firstDevice.catalogId);

  // Move mode detaches cables
  useRackStore.getState().moveDeviceUStart(firstDevice.instanceId, 38, true);
  const movedDetached = useRackStore
    .getState()
    .devices.find((d) => d.instanceId === firstDevice.instanceId)!;
  assert.equal(movedDetached.feedA.length, 0);
  assert.equal(movedDetached.feedB.length, 0);

  // Auto-Patch (O) re-attaches cables
  useRackStore.getState().selectEntity({ kind: 'device', instanceId: firstDevice.instanceId });
  useRackStore.getState().autoPatchSelectedDevice();
  const rePatched = useRackStore
    .getState()
    .devices.find((d) => d.instanceId === firstDevice.instanceId)!;
  assert.equal(rePatched.feedA.length + rePatched.feedB.length, firstSpec.psuCount);

  // Move server across racks
  useRackStore.getState().moveDeviceToRack(firstDevice.instanceId, newRackId);
  const destRack = useRackStore.getState().racks.find((r) => r.id === newRackId)!;
  assert.ok(
    destRack.devices.some((d) => d.instanceId === firstDevice.instanceId),
    'Moved server must appear in destination rack'
  );

  // Clean up test rack
  useRackStore.getState().deleteRack(newRackId);
  assert.equal(useRackStore.getState().racks.length, initialCount);
});
