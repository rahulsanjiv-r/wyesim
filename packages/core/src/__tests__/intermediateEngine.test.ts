import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoBalanceIntermediateTopology,
  buildJsonAuditLog,
  buildTechnicianCsvDiffPlan,
  evaluateIntermediateTopology,
  evaluatePreChangeValidation,
  IntermediateTopologySchema,
  PE_ENGINEERING_DISCLAIMER,
} from '../index';

test('Intermediate Engine 1: Evaluates arbitrary unknown NetBox hardware with zero catalog throws', () => {
  const topo = IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'netbox', version: '4.6.0', rack_id: 99, rack_name: 'R99-CUSTOM', include_planned: true },
    compliance_profile: 'NEC_80',
    feeds: [
      { id: 'f-a', name: 'Panel A', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 32, feed_group: 'A', transfer_switch_type: 'ATS' },
      { id: 'f-b', name: 'Panel B', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 32, feed_group: 'B' },
    ],
    pdus: [
      {
        id: 'custom-pdu-a',
        name: 'Custom Unknown Vendor PDU A',
        upstream_type: 'feed',
        upstream_id: 'f-a',
        rated_amps: 32,
        breakers: [{ id: 'B1', leg: 'L1', rating_a: 16 }],
        outlets: [{ name: 'Out1', leg: 'L1', breaker_id: 'B1' }],
      },
      {
        id: 'custom-pdu-b',
        name: 'Custom Unknown Vendor PDU B',
        upstream_type: 'feed',
        upstream_id: 'f-b',
        rated_amps: 32,
        breakers: [{ id: 'B1', leg: 'L1', rating_a: 16 }],
        outlets: [{ name: 'Out1', leg: 'L1', breaker_id: 'B1' }],
      },
    ],
    devices: [
      {
        id: 'unknown-srv-1',
        name: 'Acme-Quantum-9000',
        status: 'planned',
        u_position: 10,
        u_height: 2,
        psus: [{ port_id: 'PS1', pdu_id: 'custom-pdu-a', outlet_name: 'Out1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 }],
      },
    ],
  });

  const ev = evaluateIntermediateTopology(topo);
  assert.equal(ev.devices.length, 1);
  assert.equal(ev.spofDevices.length, 1);
  assert.equal(ev.verdict, 'WARNING');
  assert.ok(ev.advisories.some((a) => a.code === 'ATS_TRANSFER_TIME_RISK'));

  // Excluding planned drops the planned server cleanly
  const activeOnly = evaluateIntermediateTopology(topo, { includePlanned: false });
  assert.equal(activeOnly.devices.length, 0);
  assert.equal(activeOnly.verdict, 'PASS');
});

test('Intermediate Engine 2: Depth-3 cascaded PDUs roll load up to root feed + cycle guard terminates', () => {
  const cascade = IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'netbox', rack_name: 'R-CASCADE', include_planned: true },
    compliance_profile: 'IEC_100',
    feeds: [{ id: 'f1', name: 'Main Feed', supply: 'AC', topology: '3P_WYE', voltage_v: 400, amperage_a: 63, feed_group: 'A' }],
    pdus: [
      { id: 'pdu-1', name: 'Root PDU', upstream_type: 'feed', upstream_id: 'f1', rated_amps: 63, breakers: [{ id: 'B1', leg: 'L1', rating_a: 20 }] },
      { id: 'pdu-2', name: 'Mid PDU', upstream_type: 'pdu', upstream_id: 'pdu-1', upstream_breaker_id: 'B1', rated_amps: 32, breakers: [{ id: 'B2', leg: 'L2', rating_a: 16 }] },
      { id: 'pdu-3', name: 'Leaf Strip', upstream_type: 'pdu', upstream_id: 'pdu-2', upstream_breaker_id: 'B2', rated_amps: 16, breakers: [{ id: 'B3', leg: 'L3', rating_a: 16 }] },
    ],
    devices: [
      { id: 'srv-1', name: 'Cascaded Load', psus: [{ port_id: 'PS1', pdu_id: 'pdu-3', leg: 'L3', breaker_id: 'B3', draw_w: 2300, power_factor: 1.0 }] },
    ],
  });

  const ev = evaluateIntermediateTopology(cascade);
  // 2300W @ 230V L-N PF=1.0 -> 10A rolled up pdu-3(B3) -> pdu-2(B2) -> pdu-1(B1) -> f1(L1)
  assert.ok(Math.abs(ev.pdus.find((p) => p.id === 'pdu-3')!.breakers[0].amps - 10) < 1e-6);
  assert.ok(Math.abs(ev.pdus.find((p) => p.id === 'pdu-2')!.breakers[0].amps - 10) < 1e-6);
  assert.ok(Math.abs(ev.pdus.find((p) => p.id === 'pdu-1')!.breakers[0].amps - 10) < 1e-6);
  assert.ok(Math.abs(ev.feeds[0].phaseAmps.L1 - 10) < 1e-6);
  assert.equal(ev.pdus.find((p) => p.id === 'pdu-3')!.depth, 2);

  // Cycle guard
  const cyclic = IntermediateTopologySchema.parse({
    ...cascade,
    pdus: [
      { id: 'c1', name: 'Cycle 1', upstream_type: 'pdu', upstream_id: 'c2', rated_amps: 32, breakers: [] },
      { id: 'c2', name: 'Cycle 2', upstream_type: 'pdu', upstream_id: 'c1', rated_amps: 32, breakers: [] },
    ],
  });
  const cyclicEval = evaluateIntermediateTopology(cyclic);
  assert.ok(cyclicEval.warnings.some((w) => w.code === 'pdu_cascade_cycle'));
});

test('Intermediate Engine 3: Pre-change validation, auto-balancer, CSV diff plan & deterministic SHA-256 audit log', () => {
  const outlets = [
    { name: 'O1', leg: 'L1' as const, breaker_id: 'B1', socket_type: 'C19' },
    { name: 'O2', leg: 'L1' as const, breaker_id: 'B1', socket_type: 'C19' },
    { name: 'O3', leg: 'L2' as const, breaker_id: 'B2', socket_type: 'C19' },
    { name: 'O4', leg: 'L3' as const, breaker_id: 'B3', socket_type: 'C19' },
  ];
  const breakers = [
    { id: 'B1', leg: 'L1' as const, rating_a: 20 },
    { id: 'B2', leg: 'L2' as const, rating_a: 20 },
    { id: 'B3', leg: 'L3' as const, rating_a: 20 },
  ];

  const imbalanced = IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'netbox', rack_id: 42, rack_name: 'R14-AI', include_planned: true },
    compliance_profile: 'NEC_80',
    feeds: [
      { id: 'feed-a', name: 'Feed A', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'A' },
      { id: 'feed-b', name: 'Feed B', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'B' },
    ],
    pdus: [
      { id: 'pdu-a', name: 'PDU-A', upstream_type: 'feed', upstream_id: 'feed-a', rated_amps: 60, breakers, outlets },
      { id: 'pdu-b', name: 'PDU-B', upstream_type: 'feed', upstream_id: 'feed-b', rated_amps: 60, breakers, outlets },
    ],
    devices: [
      {
        id: 'd1',
        name: 'gpu,node-1',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
        ],
      },
      {
        id: 'd2',
        name: 'gpu-node-2',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.95 },
        ],
      },
      {
        id: 'd3',
        name: 'gpu-node-3',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pdu-a', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: 1200, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pdu-b', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: 1200, power_factor: 0.95 },
        ],
      },
    ],
  });

  // Under NEC 80% on 20A (16A limit): N-1 puts 2*2400/(240*0.95) = 21.05A on B1 -> FAIL
  const before = evaluatePreChangeValidation(imbalanced);
  assert.equal(before.overallVerdict, 'FAIL');

  const bal = autoBalanceIntermediateTopology(imbalanced);
  assert.equal(bal.solved, true);
  assert.equal(bal.afterValidation.overallVerdict, 'PASS');
  assert.ok(bal.moves.length >= 2);

  // CSV RFC-4180 escaping check (comma in "gpu,node-1")
  const csv = buildTechnicianCsvDiffPlan(bal.moves);
  assert.ok(csv.startsWith('device,psu_port,current_pdu,current_outlet,current_leg,target_pdu,target_outlet,target_leg,delta_amps'));
  if (bal.moves.some((m) => m.device === 'gpu,node-1')) {
    assert.ok(csv.includes('"gpu,node-1"'));
  }

  // Audit log deterministic SHA-256 hash & PE disclaimer
  const log1 = buildJsonAuditLog(imbalanced, before, bal.moves, '2026-12-23T00:00:00.000Z');
  const log2 = buildJsonAuditLog(imbalanced, before, bal.moves, '2026-12-23T00:00:00.000Z');
  assert.equal(log1.input_topology_sha256, log2.input_topology_sha256);
  assert.match(log1.input_topology_sha256, /^[0-9a-f]{64}$/);
  assert.equal(log1.disclaimer, PE_ENGINEERING_DISCLAIMER);
});
