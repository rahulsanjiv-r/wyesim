import {
  IntermediateCoolingCdu,
  IntermediateNotice,
  IntermediateOrv3Busbar,
  IntermediateTopology,
} from '../schema/intermediateSchema';
import { ComplianceProfile } from '../types/power';

export interface Orv3BusbarEvaluation {
  id: string;
  name: string;
  nominalVoltageV: number;
  ratedAmps: number;
  continuousLimitAmps: number;
  totalItLoadKw: number;
  busbarCurrentAmps: number;
  utilizationPct: number;
  overloaded: boolean;
  totalAcInputKw: number;
  onlineShelfCapacityKw: number;
  shelfOverloaded: boolean;
  onlineShelfCount: number;
  totalShelfCount: number;
  bbuCapacityKw: number;
  bbuMinRuntimeSec: number;
  bbuCoversLoad: boolean;
  redundancyStatus: 'OK' | 'DEGRADED' | 'FAILED';
  notices: IntermediateNotice[];
}

export interface CoolingCduEvaluation {
  id: string;
  name: string;
  ratedCoolingKw: number;
  servedRackLoadKw: number;
  pumpPowerW: number;
  dualFed: boolean;
  upsBacked: boolean;
  online: boolean;
  thermalRideThroughSec: number;
  capacityExceeded: boolean;
  rideThroughRisk: boolean;
  notices: IntermediateNotice[];
}

export function evaluateOrv3Busbars(
  topology: IntermediateTopology,
  failedFeedGroups: Set<string>,
  complianceProfile: ComplianceProfile = topology.compliance_profile ?? 'NEC_80'
): Orv3BusbarEvaluation[] {
  const busbars: IntermediateOrv3Busbar[] = topology.orv3_busbars ?? [];
  const results: Orv3BusbarEvaluation[] = [];
  const limitFactor = complianceProfile === 'NEC_80' ? 0.8 : 1.0;

  for (const bar of busbars) {
    const notices: IntermediateNotice[] = [];
    const totalItWatts = bar.it_gear_loads.reduce((sum, g) => sum + g.draw_w, 0);
    const totalItLoadKw = totalItWatts / 1000;
    const voltage = Math.max(1, Math.abs(bar.nominal_voltage_v));
    const busbarCurrentAmps = totalItWatts / voltage;
    const continuousLimitAmps = bar.rated_amps * limitFactor;
    const utilizationPct = (busbarCurrentAmps / Math.max(1, bar.rated_amps)) * 100;
    const overloaded = busbarCurrentAmps > continuousLimitAmps + 1e-4;

    const onlineShelves = bar.power_shelves.filter(
      (s) => s.status === 'active' && !failedFeedGroups.has(s.feed_group.toUpperCase())
    );
    const onlineShelfCapacityKw = onlineShelves.reduce((sum, s) => sum + s.rated_kw, 0);
    const avgEff =
      onlineShelves.length > 0
        ? onlineShelves.reduce((sum, s) => sum + s.efficiency, 0) / onlineShelves.length
        : 0.96;
    const totalAcInputKw = avgEff > 0 ? totalItLoadKw / avgEff : totalItLoadKw;
    const shelfOverloaded = onlineShelfCapacityKw + 1e-4 < totalItLoadKw;

    const bbuCapacityKw = onlineShelves.reduce((sum, s) => sum + (s.bbu_shelf_kw ?? 0), 0);
    const bbuRuntimes = onlineShelves
      .filter((s) => (s.bbu_shelf_kw ?? 0) > 0 && (s.bbu_runtime_sec ?? 0) > 0)
      .map((s) => s.bbu_runtime_sec ?? 0);
    const bbuMinRuntimeSec = bbuRuntimes.length > 0 ? Math.min(...bbuRuntimes) : 0;
    const bbuCoversLoad = bbuCapacityKw >= totalItLoadKw && bbuMinRuntimeSec > 0;

    let redundancyStatus: Orv3BusbarEvaluation['redundancyStatus'] = 'OK';
    if (shelfOverloaded || onlineShelves.length === 0) {
      redundancyStatus = 'FAILED';
    } else if (onlineShelves.length < bar.power_shelves.length) {
      redundancyStatus = 'DEGRADED';
    }

    if (overloaded) {
      notices.push({
        code: 'ORV3_BUSBAR_OVERLOAD',
        severity: 'error',
        node_id: bar.id,
        message: `OCP ORv3 busbar ${bar.name}: ${busbarCurrentAmps.toFixed(1)}A DC exceeds ${complianceProfile} limit (${continuousLimitAmps.toFixed(1)}A of ${bar.rated_amps}A rated).`,
      });
    }
    if (shelfOverloaded) {
      notices.push({
        code: 'ORV3_SHELF_CAPACITY_EXCEEDED',
        severity: 'error',
        node_id: bar.id,
        message: `OCP ORv3 ${bar.name}: online power shelves (${onlineShelfCapacityKw.toFixed(1)} kW) cannot sustain ${totalItLoadKw.toFixed(1)} kW IT load.`,
      });
    }
    if (bbuCapacityKw > 0 && !bbuCoversLoad) {
      notices.push({
        code: 'ORV3_BBU_UNDERSIZED',
        severity: 'warning',
        node_id: bar.id,
        message: `OCP ORv3 ${bar.name}: BBU reserve (${bbuCapacityKw.toFixed(1)} kW) is below current IT draw (${totalItLoadKw.toFixed(1)} kW).`,
      });
    } else if (redundancyStatus === 'DEGRADED') {
      notices.push({
        code: 'ORV3_REDUNDANCY_DEGRADED',
        severity: 'warning',
        node_id: bar.id,
        message: `OCP ORv3 ${bar.name}: operating on ${onlineShelves.length}/${bar.power_shelves.length} shelves (${onlineShelfCapacityKw.toFixed(1)} kW online; BBU ${bbuMinRuntimeSec}s).`,
      });
    }

    results.push({
      id: bar.id,
      name: bar.name,
      nominalVoltageV: voltage,
      ratedAmps: bar.rated_amps,
      continuousLimitAmps,
      totalItLoadKw,
      busbarCurrentAmps,
      utilizationPct,
      overloaded,
      totalAcInputKw,
      onlineShelfCapacityKw,
      shelfOverloaded,
      onlineShelfCount: onlineShelves.length,
      totalShelfCount: bar.power_shelves.length,
      bbuCapacityKw,
      bbuMinRuntimeSec,
      bbuCoversLoad,
      redundancyStatus,
      notices,
    });
  }

  return results;
}

export function evaluateCoolingCdus(
  topology: IntermediateTopology,
  activeRackKw: number,
  failedFeedGroups: Set<string>
): CoolingCduEvaluation[] {
  const cdus: IntermediateCoolingCdu[] = topology.cooling_cdus ?? [];
  const results: CoolingCduEvaluation[] = [];

  for (const cdu of cdus) {
    const notices: IntermediateNotice[] = [];
    const groups = cdu.feed_groups.map((g) => g.toUpperCase());
    const onlineGroups = groups.filter((g) => !failedFeedGroups.has(g));
    const online = groups.length === 0 ? true : onlineGroups.length > 0;
    const lostAnyFeed = groups.length > 0 && onlineGroups.length < groups.length;

    const capacityExceeded = activeRackKw > cdu.rated_cooling_kw + 1e-4;
    const rideThroughRisk = (!online || (lostAnyFeed && !cdu.dual_fed)) && !cdu.ups_backed;

    if (capacityExceeded) {
      notices.push({
        code: 'CDU_CAPACITY_EXCEEDED',
        severity: 'error',
        node_id: cdu.id,
        message: `Liquid-cooling CDU ${cdu.name}: rack thermal load (${activeRackKw.toFixed(2)} kW) exceeds rated CDU capacity (${cdu.rated_cooling_kw.toFixed(2)} kW).`,
      });
    }
    if (rideThroughRisk) {
      notices.push({
        code: 'CDU_RIDE_THROUGH_RISK',
        severity: 'warning',
        node_id: cdu.id,
        message: `Liquid-cooling CDU ${cdu.name}: pump feed lost without UPS/dual-feed ride-through (${cdu.thermal_ride_through_sec}s thermal window before coolant excursion).`,
      });
    } else if (!cdu.dual_fed && !cdu.ups_backed) {
      notices.push({
        code: 'CDU_SINGLE_FEED_ADVISORY',
        severity: 'info',
        node_id: cdu.id,
        message: `Liquid-cooling CDU ${cdu.name} is single-fed with no UPS backing (${cdu.thermal_ride_through_sec}s thermal ride-through window on feed loss).`,
      });
    }

    results.push({
      id: cdu.id,
      name: cdu.name,
      ratedCoolingKw: cdu.rated_cooling_kw,
      servedRackLoadKw: activeRackKw,
      pumpPowerW: cdu.pump_power_w,
      dualFed: cdu.dual_fed,
      upsBacked: cdu.ups_backed,
      online,
      thermalRideThroughSec: cdu.thermal_ride_through_sec,
      capacityExceeded,
      rideThroughRisk,
      notices,
    });
  }

  return results;
}
