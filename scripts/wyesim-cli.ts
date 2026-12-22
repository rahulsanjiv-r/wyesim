#!/usr/bin/env -S npx tsx
import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import { evaluateRack } from '../src/engine/powerEngine';
import { autoBalance } from '../src/engine/autoBalancer';
import { parseNetboxYaml } from '../src/engine/netboxBridge';
import { DEMO_UNBALANCED_PRESET } from '../src/data/presets';
import { RackDeviceInstance, SimulationConfig } from '../src/types/power';

interface RackSnapshotFile {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}

function printHelp() {
  console.log(`wyesim — 3-Phase PDU Failover & CSP Auto-Balance CLI

Usage:
  wyesim check [rack-config.{json,yaml,yml}] [--balance] [--3-feed] [--format=json|table]
  wyesim [rack-config.{json,yaml,yml}] [--balance] [--3-feed] [--format=json|table]

Supported Inputs:
  • Native wyesim JSON or YAML snapshot ({ config, devices })
  • NetBox DCIM rack YAML extract ({ rack, devices })

Options:
  --balance         Run deterministic CSP auto-balancer before evaluating N-1 failover
  --3-feed          Evaluate using physical 3-Feed N+1 (PDUs A, B, C in 2+2+2 wiring)
  --format=table    Render compact ASCII table summary instead of JSON
  -h, --help        Show this help message`);
}

function loadRackFile(filePath: string): RackSnapshotFile {
  const raw = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  const parsed =
    ext === '.yaml' || ext === '.yml'
      ? (YAML.parse(raw) as Record<string, unknown>)
      : (JSON.parse(raw) as Record<string, unknown>);

  // Detect native wyesim snapshot
  if (
    parsed &&
    typeof parsed === 'object' &&
    parsed.config &&
    Array.isArray(parsed.devices) &&
    typeof (parsed.config as Record<string, unknown>).voltageStandard === 'string'
  ) {
    return parsed as unknown as RackSnapshotFile;
  }

  // Fallback: treat as NetBox DCIM rack YAML/JSON extract
  const nb = parseNetboxYaml(raw, DEMO_UNBALANCED_PRESET.config);
  if (nb.devices.length === 0) {
    throw new Error(
      `Could not parse rack devices from ${filePath}: ${nb.warnings.join('; ') || 'no matched SKUs'}`
    );
  }
  return {
    config: {
      ...DEMO_UNBALANCED_PRESET.config,
      ...nb.configPatch,
      feedAOnline: true,
      feedBOnline: true,
      feedCOnline: true,
    },
    devices: nb.devices,
  };
}

function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('-h') || rawArgs.includes('--help')) {
    printHelp();
    process.exit(0);
  }

  const args = rawArgs[0] === 'check' ? rawArgs.slice(1) : rawArgs;
  const shouldBalance = args.includes('--balance');
  const force3Feed = args.includes('--3-feed');
  const formatArg = args.find((a) => a.startsWith('--format='));
  const format = formatArg?.split('=')[1] === 'table' ? 'table' : 'json';
  const fileArg = args.find((a) => !a.startsWith('-'));

  let snapshot: RackSnapshotFile;
  if (fileArg) {
    const resolved = path.resolve(process.cwd(), fileArg);
    snapshot = loadRackFile(resolved);
  } else {
    snapshot = {
      config: { ...DEMO_UNBALANCED_PRESET.config, feedAOnline: false, feedBOnline: true },
      devices: DEMO_UNBALANCED_PRESET.devices,
    };
  }

  if (force3Feed) {
    snapshot = {
      ...snapshot,
      config: {
        ...snapshot.config,
        topologyMode: '3-feed-N+1',
        pduCModelId: snapshot.config.pduCModelId ?? snapshot.config.pduBModelId,
        feedCOnline: true,
      },
    };
  }

  const devices = shouldBalance
    ? autoBalance(snapshot.devices, snapshot.config).devices
    : snapshot.devices;

  const is3Feed = snapshot.config.topologyMode === '3-feed-N+1';

  const failA = evaluateRack(devices, {
    ...snapshot.config,
    feedAOnline: false,
    feedBOnline: true,
    feedCOnline: true,
  });
  const failB = evaluateRack(devices, {
    ...snapshot.config,
    feedAOnline: true,
    feedBOnline: false,
    feedCOnline: true,
  });
  const failC = is3Feed
    ? evaluateRack(devices, {
        ...snapshot.config,
        feedAOnline: true,
        feedBOnline: true,
        feedCOnline: false,
      })
    : null;

  const output: Record<string, unknown> = {
    tool: 'wyesim',
    mode: shouldBalance ? 'auto-balanced' : 'audit',
    topology: snapshot.config.topologyMode ?? '2N',
    voltageStandard: snapshot.config.voltageStandard,
    deviceCount: devices.length,
    activeKw: Number((failA.totalActiveWatts / 1000).toFixed(2)),
    feedALoss: {
      trippedBranches: failA.trippedBranchCount,
      cascadeWaves: failA.cascadeWaves.length,
      offlineDevices: failA.hardShutdownCount,
      pduBUnbalancePct: Number(failA.pduB.currentUnbalancePct.toFixed(2)),
      pduBNeutralAmps: Number(failA.pduB.totalNeutralAmps.toFixed(2)),
    },
    feedBLoss: {
      trippedBranches: failB.trippedBranchCount,
      cascadeWaves: failB.cascadeWaves.length,
      offlineDevices: failB.hardShutdownCount,
      pduAUnbalancePct: Number(failB.pduA.currentUnbalancePct.toFixed(2)),
      pduANeutralAmps: Number(failB.pduA.totalNeutralAmps.toFixed(2)),
    },
  };

  if (failC) {
    output.feedCLoss = {
      trippedBranches: failC.trippedBranchCount,
      cascadeWaves: failC.cascadeWaves.length,
      offlineDevices: failC.hardShutdownCount,
      pduAUnbalancePct: Number(failC.pduA.currentUnbalancePct.toFixed(2)),
      pduBUnbalancePct: Number(failC.pduB.currentUnbalancePct.toFixed(2)),
    };
  }

  if (format === 'table') {
    console.log(
      `wyesim v1.0 | ${snapshot.config.voltageStandard} | ${snapshot.config.topologyMode ?? '2N'} | ${devices.length} devices | ${output.activeKw} kW`
    );
    console.log('Scenario      | Tripped | Waves | Offline | Max Unbal | Neutral');
    console.log('--------------+---------+-------+---------+-----------+--------');
    console.log(
      `Feed A Loss   | ${String(failA.trippedBranchCount).padEnd(7)} | ${String(failA.cascadeWaves.length).padEnd(5)} | ${String(failA.hardShutdownCount).padEnd(7)} | ${failA.pduB.currentUnbalancePct.toFixed(1).padEnd(8)}% | ${failA.pduB.totalNeutralAmps.toFixed(1)}A`
    );
    console.log(
      `Feed B Loss   | ${String(failB.trippedBranchCount).padEnd(7)} | ${String(failB.cascadeWaves.length).padEnd(5)} | ${String(failB.hardShutdownCount).padEnd(7)} | ${failB.pduA.currentUnbalancePct.toFixed(1).padEnd(8)}% | ${failB.pduA.totalNeutralAmps.toFixed(1)}A`
    );
    if (failC) {
      console.log(
        `Feed C Loss   | ${String(failC.trippedBranchCount).padEnd(7)} | ${String(failC.cascadeWaves.length).padEnd(5)} | ${String(failC.hardShutdownCount).padEnd(7)} | ${Math.max(failC.pduA.currentUnbalancePct, failC.pduB.currentUnbalancePct).toFixed(1).padEnd(8)}% | ${Math.max(failC.pduA.totalNeutralAmps, failC.pduB.totalNeutralAmps).toFixed(1)}A`
      );
    }
  } else {
    console.log(JSON.stringify(output, null, 2));
  }

  if (
    failA.trippedBranchCount > 0 ||
    failB.trippedBranchCount > 0 ||
    (failC && failC.trippedBranchCount > 0) ||
    failA.hardShutdownCount > 0 ||
    failB.hardShutdownCount > 0 ||
    (failC && failC.hardShutdownCount > 0)
  ) {
    process.exit(1);
  }
}

main();
