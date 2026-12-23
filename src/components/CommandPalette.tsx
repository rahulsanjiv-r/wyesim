import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Layers,
  Link2,
  Moon,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { getAllDeviceSpecs } from '../engine/powerEngine';
import { DEMO_PRESETS } from '../data/presets';
import {
  BreakerClosedIcon,
  BreakerOpenIcon,
  DeltaTopologyIcon,
  HarmonicWaveIcon,
  NetboxRackIcon,
  PhaseBalanceIcon,
} from './icons/TechnicalIcons';

interface PaletteAction {
  id: string;
  group: 'Actions' | 'Hardware (Typical)' | 'Hardware (Max Load)' | 'Presets';
  title: string;
  subtitle: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const open = useRackStore((s) => s.commandPaletteOpen);
  const setOpen = useRackStore((s) => s.setCommandPaletteOpen);
  const theme = useRackStore((s) => s.theme);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const faultRedAccent = useRackStore((s) => s.faultRedAccent);
  const toggleFaultRedAccent = useRackStore((s) => s.toggleFaultRedAccent);
  const moveMode = useRackStore((s) => s.moveMode);
  const toggleMoveMode = useRackStore((s) => s.toggleMoveMode);
  const setWorkspaceView = useRackStore((s) => s.setWorkspaceView);
  const autoPatchSelectedDevice = useRackStore((s) => s.autoPatchSelectedDevice);
  const customSpecs = useRackStore((s) => s.customSpecs);
  const runAutoBalance = useRackStore((s) => s.runAutoBalance);
  const runRowAutoBalance = useRackStore((s) => s.runRowAutoBalance);
  const setFaultScenario = useRackStore((s) => s.setFaultScenario);
  const setTopologyMode = useRackStore((s) => s.setTopologyMode);
  const loadPreset = useRackStore((s) => s.loadPreset);
  const openImportModal = useRackStore((s) => s.openImportModal);
  const setAddDeviceOpen = useRackStore((s) => s.setAddDeviceOpen);
  const setCommissioningSheetOpen = useRackStore((s) => s.setCommissioningSheetOpen);
  const addDeviceFromCatalog = useRackStore((s) => s.addDeviceFromCatalog);
  const setVoltageStandard = useRackStore((s) => s.setVoltageStandard);
  const undo = useRackStore((s) => s.undo);
  const redo = useRackStore((s) => s.redo);
  const shareCurrentRackUrl = useRackStore((s) => s.shareCurrentRackUrl);

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    void customSpecs;
    const allSpecs = getAllDeviceSpecs();

    const list: PaletteAction[] = [
      {
        id: 'act-row-overview',
        group: 'Actions',
        title: 'Switch to Row Overview (LOD Bird’s-Eye)',
        subtitle: 'Inspect all racks, shared upstream Busway A/B, and group by Role or Location',
        keywords: 'row overview pod multi-rack busway rpp lod birdseye',
        icon: <Layers className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setWorkspaceView('row');
          setOpen(false);
        },
      },
      {
        id: 'act-row-autobalance',
        group: 'Actions',
        title: 'Run Row-Wide Busway Auto-Balance',
        subtitle: 'Balance phase loads across all racks and shared upstream Busway/RPP',
        keywords: 'row balance busway rpp csp multi-rack',
        icon: <PhaseBalanceIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          runRowAutoBalance();
          setOpen(false);
        },
      },
      {
        id: 'act-autobalance',
        group: 'Actions',
        title: 'Run Active Rack CSP Auto-Balance',
        subtitle: 'Solve N-1 trips on both Feed A & Feed B loss for active rack',
        keywords: 'balance csp solve optimize phase',
        icon: <PhaseBalanceIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          runAutoBalance();
          setOpen(false);
        },
      },
      {
        id: 'act-autopatch',
        group: 'Actions',
        title: 'One-Key Auto-Patch Selected Server (O)',
        subtitle: 'Route selected chassis PSUs to nearest compatible, phase-balanced sockets',
        keywords: 'auto patch o route sockets cord',
        icon: <Wrench className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          autoPatchSelectedDevice();
          setOpen(false);
        },
      },
      {
        id: 'act-grab-move',
        group: 'Actions',
        title:
          moveMode === 'grab'
            ? 'Switch Chassis Drag to Move Mode (M — Detach Cables)'
            : 'Switch Chassis Drag to Grab Mode (G — Keep Cables)',
        subtitle: 'Toggle KiCad/Blender Grab (G) vs. Move (M) drag behavior',
        keywords: 'grab move g m detach cables drag',
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          toggleMoveMode();
          setOpen(false);
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title:
          theme === 'dark'
            ? 'Switch to Light Monochrome Theme'
            : 'Switch to Dark Monochrome Theme',
        subtitle: 'Toggle pure monochrome daylight vs. low-light NOC surface polarity',
        keywords: 'theme dark light mode monochrome',
        icon:
          theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
          ),
        run: () => {
          toggleTheme();
          setOpen(false);
        },
      },
      {
        id: 'act-fault-red-accent',
        group: 'Actions',
        title: faultRedAccent
          ? 'Disable Signal Red for Faults Only (Pure Monochrome)'
          : 'Enable Signal Red for Faults Only',
        subtitle: 'Calibrated signal red strictly for tripped breakers and offline faults (toggle off for pure grayscale)',
        keywords: 'fault red accent monochrome signal settings',
        icon: <BreakerOpenIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          toggleFaultRedAccent();
          setOpen(false);
        },
      },
      {
        id: 'act-settings',
        group: 'Actions',
        title: 'Open Workspace Settings & wyesim-workspace.json',
        subtitle: 'Configure appearance, cable style, U-numbering, °C/°F, and workspace JSON',
        keywords: 'settings workspace json export import cable style orthogonal',
        icon: <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setWorkspaceView('settings');
          setOpen(false);
        },
      },
      {
        id: 'act-feed-a-loss',
        group: 'Actions',
        title: 'Simulate Feed A Loss',
        subtitle: 'De-energize PDU A and transfer load to PDU B',
        keywords: 'failover fault break feed a loss',
        icon: <BreakerOpenIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setFaultScenario('feed-a-loss');
          setOpen(false);
        },
      },
      {
        id: 'act-feed-b-loss',
        group: 'Actions',
        title: 'Simulate Feed B Loss',
        subtitle: 'De-energize PDU B and transfer load to PDU A',
        keywords: 'failover fault break feed b loss',
        icon: <BreakerOpenIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setFaultScenario('feed-b-loss');
          setOpen(false);
        },
      },
      {
        id: 'act-normal',
        group: 'Actions',
        title: 'Restore Normal A+B Feeds',
        subtitle: 'Re-energize both PDU A and PDU B',
        keywords: 'restore normal healthy feeds',
        icon: <BreakerClosedIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setFaultScenario('normal');
          setOpen(false);
        },
      },
      {
        id: 'act-3feed',
        group: 'Actions',
        title: 'Switch to 3-Feed N+1 Topology',
        subtitle: 'Keeps 6-PSU GPU servers (DGX H100) online on feed loss',
        keywords: 'topology 3-feed n+1 dgx shutdown fix',
        icon: <Shield className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setTopologyMode('3-feed-N+1');
          setOpen(false);
        },
      },
      {
        id: 'act-custom-hw',
        group: 'Actions',
        title: 'Open Hardware Catalog & Custom Builder',
        subtitle: 'Browse verified v1.0 datasheets or define a custom chassis',
        keywords: 'custom hardware builder add device catalog',
        icon: <Wrench className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setOpen(false);
          setAddDeviceOpen(true);
        },
      },
      {
        id: 'act-bom',
        group: 'Actions',
        title: 'Import Rack BOM / CSV',
        subtitle: 'Parse unstructured server list into verified hardware',
        keywords: 'import bom csv paste ai',
        icon: <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--ink-muted)]" />,
        run: () => {
          setOpen(false);
          openImportModal('bom');
        },
      },
      {
        id: 'act-netbox',
        group: 'Actions',
        title: 'Import NetBox DCIM Rack YAML',
        subtitle: 'Load NetBox rack extract with U-slots, voltage, and custom fields',
        keywords: 'netbox yaml dcim import bridge rack',
        icon: <NetboxRackIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setOpen(false);
          openImportModal('netbox');
        },
      },
      {
        id: 'act-telemetry',
        group: 'Actions',
        title: 'Import Telemetry / Live WebSocket (Redfish · SNMP · CSV)',
        subtitle: 'Stream live DCIM frames or parse Redfish JSON, SNMP walk, or Raritan CSV',
        keywords: 'telemetry snapshot raritan apc redfish snmp websocket csv json import',
        icon: <HarmonicWaveIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setOpen(false);
          openImportModal('telemetry');
        },
      },
      {
        id: 'act-sheet',
        group: 'Actions',
        title: 'Open Commissioning Sheet & Diagnostic ZIP',
        subtitle: 'Export Diagnostic ZIP bundle, NetBox YAML, CSV, JSON, or Print PDF',
        keywords: 'commissioning sheet export pdf csv json zip netbox print',
        icon: <Printer className="h-3.5 w-3.5 text-[var(--ink-muted)]" />,
        run: () => {
          setOpen(false);
          setCommissioningSheetOpen(true);
        },
      },
      {
        id: 'act-share-url',
        group: 'Actions',
        title: 'Copy fflate-Compressed Share URL (?state=z1...)',
        subtitle: 'Encode rack config & custom hardware into a compressed shareable link',
        keywords: 'share link url fflate copy export',
        icon: <Link2 className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          void shareCurrentRackUrl();
          setOpen(false);
        },
      },
      {
        id: 'act-208v-delta',
        group: 'Actions',
        title: 'Switch to 208V 3-Phase Delta Topology',
        subtitle: 'Exact 208V L-L phasor line currents with 0.0A neutral conductor',
        keywords: '208v delta voltage topology neutral legacy',
        icon: <DeltaTopologyIcon className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => {
          setVoltageStandard('208V-DELTA');
          setOpen(false);
        },
      },
      {
        id: 'act-undo',
        group: 'Actions',
        title: 'Undo Last Rack Change (Ctrl/Cmd+Z)',
        subtitle: 'Revert last cord patch, hardware move, or Auto-Balance',
        keywords: 'undo revert history back',
        icon: <Undo2 className="h-3.5 w-3.5 text-[var(--ink-muted)]" />,
        run: () => {
          undo();
          setOpen(false);
        },
      },
      {
        id: 'act-redo',
        group: 'Actions',
        title: 'Redo Rack Change (Ctrl/Cmd+Shift+Z)',
        subtitle: 'Re-apply previously undone rack edit',
        keywords: 'redo forward history',
        icon: <Redo2 className="h-3.5 w-3.5 text-[var(--ink-muted)]" />,
        run: () => {
          redo();
          setOpen(false);
        },
      },
    ];

    for (const preset of DEMO_PRESETS) {
      list.push({
        id: `preset-${preset.id}`,
        group: 'Presets',
        title: `Load ${preset.name}`,
        subtitle: preset.summary,
        keywords: `preset ${preset.name} ${preset.id}`,
        icon: <RotateCcw className="h-3.5 w-3.5 text-[var(--ink-muted)]" />,
        run: () => {
          loadPreset(preset.id);
          setOpen(false);
        },
      });
    }

    for (const spec of allSpecs) {
      list.push({
        id: `hw-typ-${spec.id}`,
        group: 'Hardware (Typical)',
        title: `Mount ${spec.model} (${spec.uHeight}U)`,
        subtitle: `Typical ${(spec.typicalWatts / 1000).toFixed(2)} kW · ${spec.psusPerFeed}+${spec.psusPerFeed} ${spec.plug}`,
        keywords: `add mount hardware ${spec.model} ${spec.vendor} ${spec.plug} typical`,
        icon: <Plus className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => addDeviceFromCatalog(spec.id, 'typical'),
      });
      list.push({
        id: `hw-max-${spec.id}`,
        group: 'Hardware (Max Load)',
        title: `Mount ${spec.model} @ Max (${spec.uHeight}U)`,
        subtitle: `Max ${(spec.maxWatts / 1000).toFixed(2)} kW · ${spec.psusPerFeed}+${spec.psusPerFeed} ${spec.plug}`,
        keywords: `add mount hardware ${spec.model} ${spec.vendor} ${spec.plug} max peak`,
        icon: <Plus className="h-3.5 w-3.5 text-[var(--ink-primary)]" />,
        run: () => addDeviceFromCatalog(spec.id, 'max'),
      });
    }

    return list;
  }, [
    addDeviceFromCatalog,
    autoPatchSelectedDevice,
    customSpecs,
    faultRedAccent,
    loadPreset,
    moveMode,
    openImportModal,
    redo,
    runAutoBalance,
    runRowAutoBalance,
    setAddDeviceOpen,
    setCommissioningSheetOpen,
    setFaultScenario,
    setOpen,
    setTopologyMode,
    setVoltageStandard,
    setWorkspaceView,
    shareCurrentRackUrl,
    theme,
    toggleFaultRedAccent,
    toggleMoveMode,
    toggleTheme,
    undo,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [actions, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-16 sm:pt-24"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[70vh] w-full max-w-xl flex-col rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] overflow-hidden surface-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or hardware model (e.g. Row Overview, Signal Red, DGX)..."
            className="w-full bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close command palette"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center font-mono text-xs text-[var(--ink-muted)]">
              No matching commands or hardware models.
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-surface-alt)]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                      {item.title}
                    </div>
                    <div className="truncate font-mono text-[10px] text-[var(--ink-muted)]">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[9.5px] uppercase text-[var(--ink-subtle)]">
                  {item.group}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-3.5 py-1.5 font-mono text-[10px] text-[var(--ink-muted)]">
          <span>ESC to close</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
