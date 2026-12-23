import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import {
  autoBalanceIntermediateTopology,
  computeDeltaLineCurrents,
  evaluateIntermediateTopology,
  IntermediateTopology,
  IntermediateTopologySchema,
} from '../index';

const arbTopologyType = fc.constantFrom<'3P_WYE' | '3P_DELTA' | '1P_AC' | 'DC'>(
  '3P_WYE',
  '3P_DELTA',
  '1P_AC',
  'DC'
);
const arbProfile = fc.constantFrom<'NEC_80' | 'IEC_100' | 'BS7671' | 'IS732'>(
  'NEC_80',
  'IEC_100',
  'BS7671',
  'IS732'
);
const arbLeg = fc.constantFrom<'L1' | 'L2' | 'L3'>('L1', 'L2', 'L3');
const arbBreakerTech = fc.constantFrom<'hydraulic-magnetic' | 'thermal-magnetic'>(
  'hydraulic-magnetic',
  'thermal-magnetic'
);

function buildSyntheticTopology(params: {
  topologyType: '3P_WYE' | '3P_DELTA' | '1P_AC' | 'DC';
  complianceProfile: 'NEC_80' | 'IEC_100' | 'BS7671' | 'IS732';
  ambientTempC: number;
  cableDeratingFactor: number;
  breakerTech: 'hydraulic-magnetic' | 'thermal-magnetic';
  loads: Array<{ watts: number; pf: number; thd: number; legA: 'L1' | 'L2' | 'L3'; legB: 'L1' | 'L2' | 'L3' }>;
}): IntermediateTopology {
  const voltageV =
    params.topologyType === '3P_WYE'
      ? 415
      : params.topologyType === '3P_DELTA'
      ? 208
      : params.topologyType === '1P_AC'
      ? 230
      : -48;
  const supply = params.topologyType === 'DC' ? 'DC' : 'AC';
  const makeOutlets = () => {
    const out = [];
    for (let i = 1; i <= 18; i++) {
      const leg = (i % 3 === 1 ? 'L1' : i % 3 === 2 ? 'L2' : 'L3') as 'L1' | 'L2' | 'L3';
      const breaker_id = i <= 6 ? (leg === 'L1' ? 'B1' : leg === 'L2' ? 'B2' : 'B3') : (leg === 'L1' ? 'B4' : leg === 'L2' ? 'B5' : 'B6');
      out.push({ name: `O${i}`, leg, breaker_id, socket_type: 'C13/C15/C19/C21' });
    }
    return out;
  };
  const breakers = [
    { id: 'B1', leg: 'L1' as const, rating_a: 20 },
    { id: 'B2', leg: 'L2' as const, rating_a: 20 },
    { id: 'B3', leg: 'L3' as const, rating_a: 20 },
    { id: 'B4', leg: 'L1' as const, rating_a: 20 },
    { id: 'B5', leg: 'L2' as const, rating_a: 20 },
    { id: 'B6', leg: 'L3' as const, rating_a: 20 },
  ];

  const outletPick = (side: 'A' | 'B', leg: 'L1' | 'L2' | 'L3', idx: number) => {
    const offsets = { L1: [1, 4, 7, 10, 13, 16], L2: [2, 5, 8, 11, 14, 17], L3: [3, 6, 9, 12, 15, 18] };
    const slot = offsets[leg][idx % 6];
    const br = slot <= 6 ? (leg === 'L1' ? 'B1' : leg === 'L2' ? 'B2' : 'B3') : (leg === 'L1' ? 'B4' : leg === 'L2' ? 'B5' : 'B6');
    return { pdu_id: `pdu-${side.toLowerCase()}`, outlet_name: `O${slot}`, leg, breaker_id: br };
  };

  return IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'pbt', rack_name: 'R-PBT', include_planned: true },
    compliance_profile: params.complianceProfile,
    ambient_temp_c: params.ambientTempC,
    cable_derating_factor: params.cableDeratingFactor,
    feeds: [
      { id: 'feed-a', name: 'Feed A', supply, topology: params.topologyType, voltage_v: voltageV, amperage_a: 60, neutral_rating_a: 60, feed_group: 'A' },
      { id: 'feed-b', name: 'Feed B', supply, topology: params.topologyType, voltage_v: voltageV, amperage_a: 60, neutral_rating_a: 60, feed_group: 'B' },
    ],
    pdus: [
      { id: 'pdu-a', name: 'PDU A', upstream_type: 'feed', upstream_id: 'feed-a', breaker_tech: params.breakerTech, rated_amps: 60, neutral_rating_a: 60, breakers, outlets: makeOutlets() },
      { id: 'pdu-b', name: 'PDU B', upstream_type: 'feed', upstream_id: 'feed-b', breaker_tech: params.breakerTech, rated_amps: 60, neutral_rating_a: 60, breakers, outlets: makeOutlets() },
    ],
    devices: params.loads.map((load, i) => ({
      id: `dev-${i}`,
      name: `Server-${i}`,
      u_position: i + 1,
      u_height: 1,
      failover_behavior: 'seamless',
      min_psus_required: 1,
      psus: [
        { port_id: 'psu-a', ...outletPick('A', load.legA, i), draw_w: load.watts / 2, power_factor: load.pf, third_harmonic_ratio: load.thd },
        { port_id: 'psu-b', ...outletPick('B', load.legB, i), draw_w: load.watts / 2, power_factor: load.pf, third_harmonic_ratio: load.thd },
      ],
    })),
  });
}

test('PBT 1: No NaN, Infinity, or negative currents + energy conservation across all topologies', () => {
  fc.assert(
    fc.property(
      fc.record({
        topologyType: arbTopologyType,
        complianceProfile: arbProfile,
        ambientTempC: fc.double({ min: 20, max: 65, noNaN: true }),
        cableDeratingFactor: fc.double({ min: 0.5, max: 1.0, noNaN: true }),
        breakerTech: arbBreakerTech,
        loads: fc.array(
          fc.record({
            watts: fc.double({ min: 0, max: 4000, noNaN: true }),
            pf: fc.double({ min: 0.7, max: 1.0, noNaN: true }),
            thd: fc.double({ min: 0, max: 0.5, noNaN: true }),
            legA: arbLeg,
            legB: arbLeg,
          }),
          { minLength: 1, maxLength: 6 }
        ),
      }),
      (params) => {
        const topo = buildSyntheticTopology(params);
        const ev = evaluateIntermediateTopology(topo);

        assert.ok(Number.isFinite(ev.totalActiveKw) && ev.totalActiveKw >= 0);
        assert.ok(Number.isFinite(ev.totalApparentKva) && ev.totalApparentKva >= 0);
        assert.ok(ev.totalApparentKva + 1e-6 >= ev.totalActiveKw);
        assert.ok(ev.cascadeWaves.length <= 12);

        const devActiveKw = ev.devices.reduce((s, d) => s + d.activeWatts, 0) / 1000;
        assert.ok(Math.abs(ev.totalActiveKw - devActiveKw) < 1e-6);

        const feedActiveKw = ev.feeds.reduce((s, f) => s + f.activeKw, 0);
        assert.ok(Math.abs(ev.totalActiveKw - feedActiveKw) < 1e-6);

        for (const p of ev.pdus) {
          for (const leg of ['L1', 'L2', 'L3'] as const) {
            assert.ok(Number.isFinite(p.phaseAmps[leg]) && p.phaseAmps[leg] >= 0);
          }
          assert.ok(Number.isFinite(p.neutralAmps) && p.neutralAmps >= 0);
          if (params.topologyType === '3P_DELTA' || params.topologyType === 'DC') {
            assert.equal(p.neutralAmps, 0);
          }
        }

        // Deterministic repeat evaluation
        const ev2 = evaluateIntermediateTopology(topo);
        assert.equal(ev.verdict, ev2.verdict);
        assert.equal(ev.trippedBreakerCount, ev2.trippedBreakerCount);
      }
    ),
    { numRuns: 100 }
  );
});

test('PBT 2: Delta line currents obey triangle/KCL bounds and balanced sqrt(3) identity', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 200, noNaN: true }),
      fc.double({ min: 0, max: 200, noNaN: true }),
      fc.double({ min: 0, max: 200, noNaN: true }),
      (ab, bc, ca) => {
        const res = computeDeltaLineCurrents(ab, bc, ca);
        assert.ok(Number.isFinite(res.L1) && res.L1 >= Math.max(ab, ca) - 1e-9);
        assert.ok(Number.isFinite(res.L2) && res.L2 >= Math.max(bc, ab) - 1e-9);
        assert.ok(Number.isFinite(res.L3) && res.L3 >= Math.max(ca, bc) - 1e-9);
        assert.ok(res.L1 <= ab + ca + 1e-9);

        const bal = computeDeltaLineCurrents(ab, ab, ab);
        assert.ok(Math.abs(bal.L1 - ab * Math.sqrt(3)) < 1e-6);
        assert.ok(Math.abs(bal.L2 - ab * Math.sqrt(3)) < 1e-6);
        assert.ok(Math.abs(bal.L3 - ab * Math.sqrt(3)) < 1e-6);
      }
    ),
    { numRuns: 100 }
  );
});

test('PBT 3: Intermediate auto-balancer never creates collisions or worsens tripped breaker count', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          watts: fc.integer({ min: 400, max: 2400 }),
          legA: arbLeg,
          legB: arbLeg,
        }),
        { minLength: 2, maxLength: 6 }
      ),
      (loads) => {
        const topo = buildSyntheticTopology({
          topologyType: '3P_WYE',
          complianceProfile: 'NEC_80',
          ambientTempC: 35,
          cableDeratingFactor: 1.0,
          breakerTech: 'hydraulic-magnetic',
          loads: loads.map((l) => ({ ...l, pf: 0.95, thd: 0.15 })),
        });
        const res = autoBalanceIntermediateTopology(topo);
        assert.equal(res.afterValidation.steadyState.outletCollisionCount, 0);
        assert.equal(res.afterValidation.steadyState.plugMismatchCount, 0);
        const beforeTrips =
          res.beforeValidation.n1Scenarios.LOSS_FEED_A.trippedBreakerCount +
          res.beforeValidation.n1Scenarios.LOSS_FEED_B.trippedBreakerCount;
        const afterTrips =
          res.afterValidation.n1Scenarios.LOSS_FEED_A.trippedBreakerCount +
          res.afterValidation.n1Scenarios.LOSS_FEED_B.trippedBreakerCount;
        assert.ok(afterTrips <= beforeTrips, `afterTrips=${afterTrips} > beforeTrips=${beforeTrips}`);
      }
    ),
    { numRuns: 60 }
  );
});
