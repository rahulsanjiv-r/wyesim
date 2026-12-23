import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoBalanceIntermediateTopology,
  buildChangeTicketPdfBytes,
  buildRollupSummary,
  IntermediateTopologySchema,
  sha256Hex,
  canonicalizeJson,
} from '../index';

function makeSampleRack(name: string, wattsPerPsu: number) {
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
  return IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'netbox', version: '4.7.0', rack_id: 14, rack_name: name, include_planned: true },
    compliance_profile: 'NEC_80',
    feeds: [
      { id: 'fa', name: 'Feed A', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'A' },
      { id: 'fb', name: 'Feed B', supply: 'AC', topology: '3P_WYE', voltage_v: 415, amperage_a: 60, feed_group: 'B' },
    ],
    pdus: [
      { id: 'pa', name: 'PDU-A', upstream_type: 'feed', upstream_id: 'fa', rated_amps: 60, breakers, outlets },
      { id: 'pb', name: 'PDU-B', upstream_type: 'feed', upstream_id: 'fb', rated_amps: 60, breakers, outlets },
    ],
    devices: [
      {
        id: 'd1',
        name: 'gpu-1',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: wattsPerPsu, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: wattsPerPsu, power_factor: 0.95 },
        ],
      },
      {
        id: 'd2',
        name: 'gpu-2',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: wattsPerPsu, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O2', leg: 'L1', breaker_id: 'B1', draw_w: wattsPerPsu, power_factor: 0.95 },
        ],
      },
      {
        id: 'd3',
        name: 'gpu-3',
        plug_type: 'C19',
        psus: [
          { port_id: 'PS1', pdu_id: 'pa', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: wattsPerPsu, power_factor: 0.95 },
          { port_id: 'PS2', pdu_id: 'pb', outlet_name: 'O3', leg: 'L2', breaker_id: 'B2', draw_w: wattsPerPsu, power_factor: 0.95 },
        ],
      },
    ],
  });
}

test('buildChangeTicketPdfBytes emits valid PDF 1.4 with SHA-256 hash, verdict, moves & PE disclaimer', () => {
  const topo = makeSampleRack('R14-AI', 1200);
  const bal = autoBalanceIntermediateTopology(topo);
  const pdfBytes = buildChangeTicketPdfBytes(topo, bal.beforeValidation, bal.moves, {
    generatedAt: '2026-12-23T15:00:00Z',
    ticketRef: 'CHG-1042',
  });
  const text = Buffer.from(pdfBytes).toString('ascii');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('\nxref\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.ok(text.includes('CHG-1042'));
  assert.ok(text.includes(sha256Hex(canonicalizeJson(topo))));
  assert.ok(text.includes('Executive Verdict: FAIL'));
  assert.ok(text.includes('licensed Professional Engineer'));
  assert.ok(text.includes('wyesim v2.0 Change Ticket Report'));
  assert.ok(text.includes('/BaseFont /Courier'));
  assert.ok(text.includes('STEADY_STATE         '));
});

test('buildRollupSummary aggregates rack verdicts and power totals cleanly', () => {
  const r1 = makeSampleRack('R-FAIL', 1200);
  const r2 = autoBalanceIntermediateTopology(makeSampleRack('R-PASS', 1200)).balancedTopology;
  const rollup = buildRollupSummary([r1, r2]);
  assert.equal(rollup.rackCount, 2);
  assert.equal(rollup.failCount, 1);
  assert.equal(rollup.passCount, 1);
  assert.equal(rollup.overallVerdict, 'FAIL');
  assert.ok(rollup.totalActiveKw > 14);
  assert.ok(rollup.totalApparentKva > rollup.totalActiveKw);
});
