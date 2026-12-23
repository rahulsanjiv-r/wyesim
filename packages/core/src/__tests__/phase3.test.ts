import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  auditTurboBulkStream,
  evaluateCoolingCdus,
  evaluateIntermediateTopology,
  evaluateOrv3Busbars,
  evaluatePreChangeValidation,
  evaluateTelemetryDrift,
  infrahubGraphqlToIntermediate,
  IntermediateTopology,
  nautobotGraphqlToIntermediate,
  normalizeVendorTelemetrySample,
  parseDiodeTelemetryPayload,
} from '../index';

function baseAcRack(): IntermediateTopology {
  return {
    schema_version: '1.0',
    source: { platform: 'netbox', version: '4.7.8', rack_id: 1, rack_name: 'R-TEST', include_planned: true },
    compliance_profile: 'NEC_80',
    ambient_temp_c: 35,
    cable_derating_factor: 1.0,
    feeds: [
      {
        id: 'feed-a',
        name: 'Panel-A / Feed-A',
        supply: 'AC',
        topology: '3P_WYE',
        topology_source: 'inferred',
        voltage_v: 415,
        amperage_a: 60,
        neutral_rating_a: 60,
        max_utilization_pct: 80,
        feed_group: 'A',
        status: 'active',
      },
      {
        id: 'feed-b',
        name: 'Panel-B / Feed-B',
        supply: 'AC',
        topology: '3P_WYE',
        topology_source: 'inferred',
        voltage_v: 415,
        amperage_a: 60,
        neutral_rating_a: 60,
        max_utilization_pct: 80,
        feed_group: 'B',
        status: 'active',
      },
    ],
    pdus: [
      {
        id: 'pdu-a',
        name: 'PDU-A',
        upstream_type: 'feed',
        upstream_id: 'feed-a',
        breaker_tech: 'hydraulic-magnetic',
        rated_amps: 60,
        neutral_rating_a: 60,
        status: 'active',
        breakers: [
          { id: 'B1', leg: 'L1', rating_a: 20 },
          { id: 'B2', leg: 'L2', rating_a: 20 },
          { id: 'B3', leg: 'L3', rating_a: 20 },
        ],
        outlets: [
          { name: 'O1', leg: 'L1', breaker_id: 'B1', socket_type: 'C13/C15/C19' },
          { name: 'O2', leg: 'L2', breaker_id: 'B2', socket_type: 'C13/C15/C19' },
          { name: 'O3', leg: 'L3', breaker_id: 'B3', socket_type: 'C13/C15/C19' },
        ],
      },
      {
        id: 'pdu-b',
        name: 'PDU-B',
        upstream_type: 'feed',
        upstream_id: 'feed-b',
        breaker_tech: 'hydraulic-magnetic',
        rated_amps: 60,
        neutral_rating_a: 60,
        status: 'active',
        breakers: [
          { id: 'B1', leg: 'L1', rating_a: 20 },
          { id: 'B2', leg: 'L2', rating_a: 20 },
          { id: 'B3', leg: 'L3', rating_a: 20 },
        ],
        outlets: [
          { name: 'O1', leg: 'L1', breaker_id: 'B1', socket_type: 'C13/C15/C19' },
          { name: 'O2', leg: 'L2', breaker_id: 'B2', socket_type: 'C13/C15/C19' },
          { name: 'O3', leg: 'L3', breaker_id: 'B3', socket_type: 'C13/C15/C19' },
        ],
      },
    ],
    devices: [
      {
        id: 'd1',
        name: 'srv-1',
        status: 'active',
        u_position: 10,
        u_height: 2,
        failover_behavior: 'seamless',
        min_psus_required: 1,
        failover_load_factor: 1.0,
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
        ],
      },
      {
        id: 'd2',
        name: 'srv-2',
        status: 'active',
        u_position: 12,
        u_height: 2,
        failover_behavior: 'seamless',
        min_psus_required: 1,
        failover_load_factor: 1.0,
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O2', leg: 'L2', breaker_id: 'B2', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O2', leg: 'L2', breaker_id: 'B2', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
        ],
      },
      {
        id: 'd3',
        name: 'srv-3',
        status: 'active',
        u_position: 14,
        u_height: 2,
        failover_behavior: 'seamless',
        min_psus_required: 1,
        failover_load_factor: 1.0,
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O3', leg: 'L3', breaker_id: 'B3', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O3', leg: 'L3', breaker_id: 'B3', draw_w: 1500, power_factor: 0.95, third_harmonic_ratio: 0.15, draw_source: 'allocated_draw' },
        ],
      },
    ],
    unmodeled_nodes: [],
    warnings: [],
    advisories: [],
    telemetry: [],
    orv3_busbars: [],
    cooling_cdus: [],
  };
}

test('Diode telemetry drift detects ghost load, headroom breach, stranded power, leg drift & vendor quirks', () => {
  const vertiv = normalizeVendorTelemetrySample('Vertiv Liebert', {
    voltage_16bit: 4150,
    l1_a: 12,
    l2_a: 11,
    l3_a: 10,
  });
  assert.equal(vertiv.voltageV, 415);
  assert.ok(vertiv.quirksApplied.includes('vertiv_16bit_voltage_decode'));

  const legrand = normalizeVendorTelemetrySample('Legrand', {
    present_status: 0.01,
    unit_exponent: -2,
    L1: 7.5,
  });
  assert.equal(legrand.presentStatusOnline, true);
  assert.ok(legrand.quirksApplied.includes('legrand_unit_exponent_minus2_fix'));

  const topo = baseAcRack();
  const ev = evaluateIntermediateTopology(topo);

  // 1. Ghost load breaching NEC 80% 48A limit on pdu-a + stranded power on pdu-b
  const samples = parseDiodeTelemetryPayload({
    telemetry: [
      {
        pdu_id: 'pdu-a',
        source: 'diode',
        captured_at: '2026-12-23T12:00:00Z',
        phase_amps: { L1: 52.0, L2: 6.5, L3: 6.5 },
        total_active_w: 14800,
      },
      {
        pdu_id: 'pdu-b',
        source: 'assurance',
        captured_at: '2026-12-23T12:00:00Z',
        phase_amps: { L1: 2.0, L2: 2.0, L3: 2.0 },
        total_active_w: 1400,
      },
    ],
  });

  const drift = evaluateTelemetryDrift(topo, ev, {}, samples);
  assert.equal(drift.ghostLoadCount, 1);
  assert.equal(drift.criticalHeadroomBreachCount, 1);
  assert.equal(drift.strandedPowerCount, 1);
  assert.ok(drift.totalStrandedRecoverableKw > 2.5);

  // 2. Phase leg drift (total watts match, L1 <-> L2 swapped)
  const legSwapSamples = parseDiodeTelemetryPayload([
    {
      pdu_id: 'pdu-a',
      source: 'diode',
      captured_at: '2026-12-23T12:05:00Z',
      phase_amps: { L1: 18.0, L2: 1.0, L3: 1.0 },
      total_active_w: 4500,
    },
  ]);
  const swapDrift = evaluateTelemetryDrift(topo, ev, {}, legSwapSamples);
  assert.equal(swapDrift.phaseLegDriftCount, 1);
});

test('OCP ORv3 48V DC busbars (600A-1400A) & liquid-cooling CDU ride-through integrate with evaluator', () => {
  const topo = baseAcRack();
  topo.orv3_busbars = [
    {
      id: 'orv3-bar-1',
      name: 'ORv3 Rack 50V Busbar',
      nominal_voltage_v: 50,
      rated_amps: 1000,
      busbar_zones: 2,
      power_shelves: [
        { id: 'sh-a', name: 'Shelf A', feed_group: 'A', rated_kw: 33, efficiency: 0.96, redundancy: 'N+1', bbu_shelf_kw: 33, bbu_runtime_sec: 180, status: 'active' },
        { id: 'sh-b', name: 'Shelf B', feed_group: 'B', rated_kw: 33, efficiency: 0.96, redundancy: 'N+1', bbu_shelf_kw: 33, bbu_runtime_sec: 180, status: 'active' },
      ],
      it_gear_loads: [
        { device_id: 'gpu-1', name: 'GB200-Tray-1', draw_w: 15000, busbar_zone: 1 },
        { device_id: 'gpu-2', name: 'GB200-Tray-2', draw_w: 15000, busbar_zone: 2 },
      ],
    },
  ];
  topo.cooling_cdus = [
    {
      id: 'cdu-1',
      name: 'CDU-Row1',
      rated_cooling_kw: 120,
      pump_power_w: 2200,
      dual_fed: false,
      feed_groups: ['A'],
      thermal_ride_through_sec: 25,
      ups_backed: false,
      served_rack_ids: ['1'],
    },
  ];

  // Steady-state OK: 30kW / 50V = 600A <= 800A NEC 80% limit of 1000A
  const barsSteady = evaluateOrv3Busbars(topo, new Set(), 'NEC_80');
  assert.equal(barsSteady[0].busbarCurrentAmps, 600);
  assert.equal(barsSteady[0].overloaded, false);
  assert.equal(barsSteady[0].redundancyStatus, 'OK');
  assert.equal(barsSteady[0].bbuCoversLoad, true);

  // Feed A loss degrades shelf redundancy and triggers CDU ride-through risk
  const barsFailA = evaluateOrv3Busbars(topo, new Set(['A']), 'NEC_80');
  assert.equal(barsFailA[0].redundancyStatus, 'DEGRADED');
  const cdusFailA = evaluateCoolingCdus(topo, 39, new Set(['A']));
  assert.equal(cdusFailA[0].rideThroughRisk, true);
  assert.ok(cdusFailA[0].notices.some((n) => n.code === 'CDU_RIDE_THROUGH_RISK'));

  const evFailA = evaluateIntermediateTopology(topo, { failedFeedGroups: ['A'] });
  assert.equal(evFailA.verdict, 'WARNING');
  assert.ok(evFailA.advisories.some((a) => a.code === 'CDU_RIDE_THROUGH_RISK'));
});

test('TurboBulk hyperscale stream audits 10,000 devices across 250 racks rapidly', () => {
  const lines: string[] = [];
  let devPk = 1;
  let portPk = 1;
  let outPk = 1;
  let cablePk = 1;

  const rackCount = 250;
  const serversPerRack = 40; // 250 * 40 = 10,000 devices!

  for (let r = 1; r <= rackCount; r++) {
    lines.push(JSON.stringify({ model: 'dcim.rack', pk: r, name: `AI-R${String(r).padStart(3, '0')}` }));
    const feedPk = r;
    lines.push(
      JSON.stringify({
        model: 'dcim.powerfeed',
        pk: feedPk,
        name: 'Feed-A',
        rack_id: r,
        supply: 'ac',
        phase: 'three-phase',
        voltage: 415,
        amperage: 100,
        max_utilization: 80,
        status: 'active',
      })
    );
    const pduPk = 100000 + r;
    lines.push(JSON.stringify({ model: 'dcim.device', pk: pduPk, name: `PDU-${r}`, rack_id: r, role_slug: 'pdu', rated_amps: 100, status: 'active' }));
    const inPk = 200000 + r;
    lines.push(JSON.stringify({ model: 'dcim.powerport', pk: inPk, name: 'In-1', device_id: pduPk }));
    lines.push(JSON.stringify({ model: 'dcim.cable', pk: cablePk++, a_model: 'dcim.powerfeed', a_id: feedPk, b_model: 'dcim.powerport', b_id: inPk }));

    const legs = ['A', 'B', 'C'];
    const rackOutletPks: number[] = [];
    for (let o = 0; o < serversPerRack; o++) {
      const oPk = outPk++;
      rackOutletPks.push(oPk);
      lines.push(JSON.stringify({ model: 'dcim.poweroutlet', pk: oPk, name: `O${o + 1}`, device_id: pduPk, feed_leg: legs[o % 3], breaker_id: `B${(o % 6) + 1}`, breaker_rating_a: 20 }));
    }

    for (let s = 0; s < serversPerRack; s++) {
      const dPk = devPk++;
      const pPk = portPk++;
      lines.push(JSON.stringify({ model: 'dcim.device', pk: dPk, name: `srv-${r}-${s}`, rack_id: r, role_slug: 'server', position: (s % 40) + 1, u_height: 1, status: 'active' }));
      lines.push(JSON.stringify({ model: 'dcim.powerport', pk: pPk, name: 'PS1', device_id: dPk, allocated_draw: 500 }));
      lines.push(JSON.stringify({ model: 'dcim.cable', pk: cablePk++, a_model: 'dcim.poweroutlet', a_id: rackOutletPks[s], b_model: 'dcim.powerport', b_id: pPk }));
    }
  }

  const jsonl = lines.join('\n');
  const result = auditTurboBulkStream(jsonl, { complianceProfile: 'NEC_80' });
  assert.equal(result.rackCount, 250);
  assert.equal(result.deviceCount, 10000);
  assert.ok(result.racksPerSec > 0);
  assert.ok(result.elapsedMs < 10000, `Expected <10s for 10k devices, got ${result.elapsedMs}ms`);

  // Verify CLI `audit-bulk` subcommand on a single-feed subset (must exit 1 on N-1 FAIL)
  const tmpFile = path.join(os.tmpdir(), `wyesim-bulk-${Date.now()}.jsonl`);
  fs.writeFileSync(tmpFile, lines.slice(0, 200).join('\n'), 'utf8');
  try {
    let stdout = '';
    let exitCode = 0;
    try {
      stdout = execFileSync(
        'npx',
        ['tsx', 'scripts/wyesim-cli.ts', 'audit-bulk', tmpFile],
        { cwd: path.resolve(process.cwd()), encoding: 'utf8' }
      );
    } catch (err) {
      const e = err as { status?: number; stdout?: string };
      exitCode = e.status ?? 2;
      stdout = String(e.stdout ?? '');
    }
    assert.equal(exitCode, 1);
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.mode, 'audit-bulk');
    assert.equal(parsed.overallVerdict, 'FAIL');
    assert.equal(parsed.failCount, 1);
    assert.ok(parsed.rackCount >= 1);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test('Nautobot & Infrahub GraphQL adapters normalize cleanly to Intermediate Schema v1.0', () => {
  const nbTopo = nautobotGraphqlToIntermediate(
    {
      data: {
        rack: {
          id: 'nb-rack-1',
          name: 'NB-R01',
          power_feeds: [
            { id: 'f1', name: 'Feed-A', supply: 'AC', phase: 'three-phase', voltage: 415, amperage: 60, power_panel: { name: 'Panel-A' } },
          ],
          devices: [
            {
              id: 'pdu1',
              name: 'PDU-A',
              role: { name: 'PDU' },
              power_ports: [{ id: 'in1', name: 'In-1', connected_endpoint: { __typename: 'PowerFeedType', id: 'f1', name: 'Feed-A' } }],
              power_outlets: [{ id: 'o1', name: 'Outlet 1', feed_leg: 'A' }],
            },
            {
              id: 'srv1',
              name: 'GPU-1',
              position: 10,
              role: { name: 'Server' },
              device_type: { model: 'R760', u_height: 2 },
              power_ports: [{ id: 'p1', name: 'PS1', allocated_draw: 1200, connected_endpoint: { __typename: 'PowerOutletType', id: 'o1', name: 'Outlet 1', feed_leg: 'A', device: { id: 'pdu1', name: 'PDU-A' } } }],
            },
          ],
        },
      },
    },
    { branch: 'feat-rack' }
  );
  assert.equal(nbTopo.source.platform, 'nautobot');
  assert.ok(nbTopo.source.version?.includes('dolt:feat-rack'));
  const nbVal = evaluatePreChangeValidation(nbTopo);
  assert.ok(nbVal.steadyState.totalActiveKw > 1.0);

  const ihTopo = infrahubGraphqlToIntermediate(
    {
      data: {
        InfraRack: {
          edges: [
            {
              node: {
                id: 'ih-r1',
                name: { value: 'IH-R01' },
                power_feeds: {
                  edges: [{ node: { id: 'f1', name: { value: 'Feed-A' }, supply: { value: 'AC' }, phase: { value: 'three-phase' }, voltage: { value: 415 }, amperage: { value: 60 }, feed_group: { value: 'A' }, status: { value: 'active' } } }],
                },
                pdus: {
                  edges: [{
                    node: {
                      id: 'p1',
                      name: { value: 'PDU-A' },
                      feed_id: { value: 'f1' },
                      rated_amps: { value: 60 },
                      status: { value: 'active' },
                      outlets: { edges: [{ node: { name: { value: 'Outlet 1' }, leg: { value: 'A' }, breaker_id: { value: 'B1' }, rating_a: { value: 20 } } }] },
                    },
                  }],
                },
                devices: {
                  edges: [{
                    node: {
                      id: 's1',
                      name: { value: 'srv-1' },
                      status: { value: 'active' },
                      u_position: { value: 12 },
                      u_height: { value: 2 },
                      power_ports: { edges: [{ node: { name: { value: 'PS1' }, pdu_id: { value: 'p1' }, outlet_name: { value: 'Outlet 1' }, draw_w: { value: 1000 } } }] },
                    },
                  }],
                },
              },
            },
          ],
        },
      },
    },
    { branch: 'proposed-change' }
  );
  assert.equal(ihTopo.source.platform, 'infrahub');
  assert.equal(ihTopo.source.version, 'graph@branch:proposed-change');
  const ihVal = evaluatePreChangeValidation(ihTopo);
  assert.equal(ihVal.steadyState.totalActiveKw, 1.0);
});

test('Regression: pure ORv3/CDU N-1 scenarios, Nautobot feed-group tokens & TurboBulk uncabled rack_id=null feeds', () => {
  // Bug #2: pure ORv3 rack with empty AC feeds[] still generates LOSS_FEED_A / LOSS_FEED_B
  const orv3Only: IntermediateTopology = {
    ...baseAcRack(),
    feeds: [],
    pdus: [],
    devices: [],
    orv3_busbars: [
      {
        id: 'bar-dc',
        name: 'ORv3 DC Rack',
        nominal_voltage_v: 50,
        rated_amps: 800,
        busbar_zones: 1,
        power_shelves: [
          { id: 'sa', name: 'Shelf A', feed_group: 'A', rated_kw: 33, efficiency: 0.96, redundancy: 'N+1', status: 'active' },
          { id: 'sb', name: 'Shelf B', feed_group: 'B', rated_kw: 33, efficiency: 0.96, redundancy: 'N+1', status: 'active' },
        ],
        it_gear_loads: [{ device_id: 'g1', name: 'Tray-1', draw_w: 20000 }],
      },
    ],
    cooling_cdus: [
      {
        id: 'cdu-a',
        name: 'CDU-A',
        rated_cooling_kw: 80,
        pump_power_w: 1000,
        dual_fed: false,
        feed_groups: ['A'],
        thermal_ride_through_sec: 20,
        ups_backed: false,
        served_rack_ids: ['1'],
      },
    ],
  };
  const orv3Val = evaluatePreChangeValidation(orv3Only);
  assert.ok('LOSS_FEED_A' in orv3Val.n1Scenarios);
  assert.ok('LOSS_FEED_B' in orv3Val.n1Scenarios);
  assert.equal(orv3Val.n1Scenarios.LOSS_FEED_A.verdict, 'WARNING');

  // Bug #3: Nautobot feed names containing B/C inside words ("Busway", "Cabinet") stay group A
  const nbTokens = nautobotGraphqlToIntermediate({
    data: {
      rack: {
        id: 'r-tok',
        name: 'R-TOK',
        power_feeds: [
          { id: 'fa1', name: 'Feed-A', supply: 'AC', phase: 'three-phase', voltage: 415, amperage: 60, power_panel: { name: 'Busway-1' } },
          { id: 'fa2', name: 'Feed-A', supply: 'AC', phase: 'three-phase', voltage: 415, amperage: 60, power_panel: { name: 'Cabinet-DC' } },
          { id: 'fb1', name: 'Feed-B', supply: 'AC', phase: 'three-phase', voltage: 415, amperage: 60, power_panel: { name: 'Busway-2' } },
        ],
        devices: [],
      },
    },
  });
  assert.equal(nbTokens.feeds[0].feed_group, 'A');
  assert.equal(nbTokens.feeds[1].feed_group, 'A');
  assert.equal(nbTokens.feeds[2].feed_group, 'B');

  // Bug #4: TurboBulk cabled feed with rack_id: null is still attached into rack feeds[]
  const jsonl = [
    { model: 'dcim.rack', pk: 1, name: 'R-NULL-FEED' },
    { model: 'dcim.powerpanel', pk: 10, name: 'Panel-A' },
    { model: 'dcim.powerfeed', pk: 99, name: 'Feed-A', power_panel_id: 10, rack_id: null, supply: 'ac', phase: 'three-phase', voltage: 415, amperage: 60, status: 'active' },
    { model: 'dcim.device', pk: 50, name: 'PDU-A', rack_id: 1, role_slug: 'pdu', rated_amps: 60, status: 'active' },
    { model: 'dcim.powerport', pk: 60, name: 'In-A', device_id: 50 },
    { model: 'dcim.poweroutlet', pk: 70, name: 'O1', device_id: 50, feed_leg: 'A', breaker_id: 'B1', breaker_rating_a: 20 },
    { model: 'dcim.cable', pk: 80, a_model: 'dcim.powerfeed', a_id: 99, b_model: 'dcim.powerport', b_id: 60 },
    { model: 'dcim.device', pk: 51, name: 'srv-1', rack_id: 1, role_slug: 'server', status: 'active' },
    { model: 'dcim.powerport', pk: 61, name: 'PS1', device_id: 51, allocated_draw: 600 },
    { model: 'dcim.cable', pk: 81, a_model: 'dcim.poweroutlet', a_id: 70, b_model: 'dcim.powerport', b_id: 61 },
  ]
    .map((r) => JSON.stringify(r))
    .join('\n');
  const bulkNullFeed = auditTurboBulkStream(jsonl);
  assert.equal(bulkNullFeed.rackCount, 1);
  assert.equal(bulkNullFeed.deviceCount, 1);
  // Because feed-99 WAS attached, LOSS_FEED_A scenario runs and fails the single-corded server
  assert.equal(bulkNullFeed.failCount, 1);
  assert.ok(bulkNullFeed.worstRacks[0].headline.includes('LOSS_FEED_A'));
});
