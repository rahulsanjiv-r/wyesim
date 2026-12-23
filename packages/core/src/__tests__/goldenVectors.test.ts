import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeComplianceTripLimits,
  computeDeltaLineCurrents,
  computeWyeNeutralCurrent,
  evaluateIntermediateTopology,
  evaluateNeutralThreshold,
  IntermediateTopologySchema,
} from '../index';

test('Golden Vector 1: IEEE unbalanced 3-phase Wye spot load + triplen 3rd harmonic neutral RSS', () => {
  // Textbook reference: Ia = 20A, Ib = 35A, Ic = 45A; 3rd harmonic = 18% of each phase
  const ia = 20;
  const ib = 35;
  const ic = 45;
  const thd = 0.18;
  const res = computeWyeNeutralCurrent(ia, ib, ic, ia * thd, ib * thd, ic * thd);

  // I_F = sqrt(400 + 1225 + 2025 - 700 - 1575 - 900) = sqrt(475) = 21.7944947A
  const expectedF = Math.sqrt(475);
  // I_3N = (20 + 35 + 45) * 0.18 = 18.0A (additive zero-sequence)
  const expected3N = 18.0;
  const expectedTotal = Math.sqrt(expectedF * expectedF + expected3N * expected3N);

  assert.ok(Math.abs(res.fundamentalNeutralAmps - expectedF) < 1e-6);
  assert.ok(Math.abs(res.triplenHarmonicNeutralAmps - expected3N) < 1e-6);
  assert.ok(Math.abs(res.totalNeutralAmps - expectedTotal) < 1e-6);
});

test('Golden Vector 2: 208V 3-Phase Delta unbalanced KCL and balanced sqrt(3) scaling', () => {
  const singleLeg = computeDeltaLineCurrents(10, 0, 0);
  assert.ok(Math.abs(singleLeg.L1 - 10) < 1e-6);
  assert.ok(Math.abs(singleLeg.L2 - 10) < 1e-6);
  assert.ok(Math.abs(singleLeg.L3 - 0) < 1e-6);

  const balanced = computeDeltaLineCurrents(15, 15, 15);
  const expected = 15 * Math.sqrt(3);
  assert.ok(Math.abs(balanced.L1 - expected) < 1e-6);
  assert.ok(Math.abs(balanced.L2 - expected) < 1e-6);
  assert.ok(Math.abs(balanced.L3 - expected) < 1e-6);
});

test('Golden Vector 3: Compliance profiles (NEC_80 vs IEC_100 vs BS7671 vs IS732) & no double-derating', () => {
  // NEC_80 ignores cableDeratingFactor so 0.80 * 0.80 never occurs
  const nec = computeComplianceTripLimits({
    ratedAmps: 20,
    breakerTech: 'hydraulic-magnetic',
    ambientTempC: 35,
    complianceProfile: 'NEC_80',
    cableDeratingFactor: 0.8,
  });
  assert.equal(nec.continuousLimitAmps, 16.0);
  assert.equal(nec.effectiveTripAmps, 16.0);
  assert.equal(nec.twoNCeilingAmps, 8.0);

  // IEC_100 applies full 20A rating, scaled only by explicit cable derating factor
  const iec = computeComplianceTripLimits({
    ratedAmps: 20,
    breakerTech: 'hydraulic-magnetic',
    ambientTempC: 35,
    complianceProfile: 'IEC_100',
    cableDeratingFactor: 0.85,
  });
  assert.equal(iec.continuousLimitAmps, 17.0);
  assert.equal(iec.effectiveTripAmps, 17.0);
  assert.equal(iec.twoNCeilingAmps, 8.5);

  // Thermal-magnetic derates to 0.85x at 55C under BS7671
  const bs = computeComplianceTripLimits({
    ratedAmps: 20,
    breakerTech: 'thermal-magnetic',
    ambientTempC: 55,
    complianceProfile: 'BS7671',
    cableDeratingFactor: 1.0,
  });
  assert.ok(Math.abs(bs.effectiveTripAmps - 17.0) < 1e-6);

  // IS732 mandatory neutral sizing advisory under >15% THD when neutral < 150% phase rating
  const isCheck = evaluateNeutralThreshold({
    totalNeutralAmps: 18,
    neutralRatedAmps: 60,
    phaseRatedAmps: 60,
    maxThdRatio: 0.22,
    complianceProfile: 'IS732',
    isDeltaOrDc: false,
  });
  assert.equal(isCheck.neutralWarning, true);
  assert.ok(isCheck.advisoryCodes.includes('IS732_NEUTRAL_HARMONIC_SIZING'));
});

test('Golden Vector 4: Single-phase 1P_AC (120V/230V) and -48V DC feed physics', () => {
  const spTopo = IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'golden', rack_name: 'R-1P', include_planned: true },
    compliance_profile: 'NEC_80',
    feeds: [{ id: 'f1', name: '1P 120V', supply: 'AC', topology: '1P_AC', voltage_v: 120, amperage_a: 20, feed_group: 'A' }],
    pdus: [{ id: 'p1', name: 'Strip 1P', upstream_type: 'feed', upstream_id: 'f1', rated_amps: 20, breakers: [{ id: 'B1', leg: 'L1', rating_a: 20 }], outlets: [{ name: 'O1', leg: 'L1', breaker_id: 'B1' }] }],
    devices: [{ id: 'd1', name: 'Switch', psus: [{ port_id: 'PS1', pdu_id: 'p1', outlet_name: 'O1', leg: 'L1', breaker_id: 'B1', draw_w: 1200, power_factor: 0.96, third_harmonic_ratio: 0.1 }] }],
  });
  const spEval = evaluateIntermediateTopology(spTopo);
  const expected1pAmps = 1200 / (120 * 0.96); // 10.4167A
  assert.ok(Math.abs(spEval.pdus[0].phaseAmps.L1 - expected1pAmps) < 1e-6);
  assert.ok(Math.abs(spEval.pdus[0].neutralAmps - expected1pAmps) < 1e-6);
  assert.ok(Math.abs(spEval.totalApparentKva - 1.25) < 1e-6);

  const dcTopo = IntermediateTopologySchema.parse({
    schema_version: '1.0',
    source: { platform: 'golden', rack_name: 'R-DC', include_planned: true },
    compliance_profile: 'IEC_100',
    feeds: [{ id: 'fdc', name: 'DC Bus', supply: 'DC', topology: 'DC', voltage_v: -48, amperage_a: 200, feed_group: 'A' }],
    pdus: [{ id: 'pdc', name: 'DC Shelf', upstream_type: 'feed', upstream_id: 'fdc', rated_amps: 200, breakers: [{ id: 'B1', leg: 'DC', rating_a: 100 }], outlets: [{ name: 'O1', leg: 'DC', breaker_id: 'B1' }] }],
    devices: [{ id: 'ddc', name: 'DC Node', psus: [{ port_id: 'DC1', pdu_id: 'pdc', outlet_name: 'O1', leg: 'DC', breaker_id: 'B1', draw_w: 2400, power_factor: 0.85, third_harmonic_ratio: 0.3 }] }],
  });
  const dcEval = evaluateIntermediateTopology(dcTopo);
  // DC uses abs(-48)=48V and PF=1.0, zero neutral/harmonics -> 2400 / 48 = 50A
  assert.ok(Math.abs(dcEval.pdus[0].phaseAmps.L1 - 50.0) < 1e-6);
  assert.equal(dcEval.pdus[0].neutralAmps, 0);
  assert.equal(dcEval.feeds[0].voltageV, 48);
  assert.ok(Math.abs(dcEval.totalApparentKva - 2.4) < 1e-6);
});
