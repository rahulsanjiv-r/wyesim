import React from 'react';
import { PanelLeftClose, Plus } from 'lucide-react';
import { HardwareDeviceSpec, ServerPowerMode } from '../../types/power';

export type DraggingRackItem =
  | { kind: 'catalog'; catalogId: string; uHeight: number }
  | { kind: 'move'; instanceId: string; uHeight: number };

interface HardwareCatalogDockProps {
  open: boolean;
  specs: HardwareDeviceSpec[];
  onToggleOpen: (open: boolean) => void;
  onStartDrag: (item: DraggingRackItem) => void;
  onEndDrag: () => void;
  onQuickAdd: (catalogId: string, loadMode?: ServerPowerMode) => void;
}

export function HardwareCatalogDock({
  open,
  specs,
  onToggleOpen,
  onStartDrag,
  onEndDrag,
  onQuickAdd,
}: HardwareCatalogDockProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Hardware catalog dock"
      data-testid="hardware-catalog-dock"
      className="hidden w-[228px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] lg:flex"
    >
      <button
        type="button"
        onClick={() => onToggleOpen(false)}
        aria-expanded={true}
        title="Collapse hardware dock"
        className="flex h-9 shrink-0 cursor-pointer items-center justify-between border-b border-[var(--border-hairline)] px-2.5 text-[var(--ink-primary)] hover:bg-[var(--bg-inset)]"
      >
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          Hardware Dock
        </span>
        <PanelLeftClose className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
      </button>

      <div className="flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto">
        <div className="bg-[var(--bg-inset)] px-2.5 py-1.5 font-mono text-[9.5px] text-[var(--ink-muted)]">
          Drag chassis onto open U-slots or click +
        </div>
        {specs.map((spec) => (
          <div
            key={spec.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'copy';
              onStartDrag({
                kind: 'catalog',
                catalogId: spec.id,
                uHeight: spec.uHeight,
              });
            }}
            onDragEnd={onEndDrag}
            className="group flex cursor-grab items-start justify-between gap-1.5 bg-[var(--bg-surface)] px-2.5 py-2 hover:bg-[var(--bg-surface-alt)] active:cursor-grabbing"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="truncate text-[11px] font-semibold text-[var(--ink-primary)]">
                  {spec.model.replace('PowerEdge ', '').replace('NVIDIA ', '')}
                </span>
                {spec.isCustom && (
                  <span className="shrink-0 rounded-[1px] border border-[var(--border-strong)] px-1 font-mono text-[8px] font-bold text-[var(--ink-primary)]">
                    CUSTOM
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-mono text-[9.5px] tabular-nums text-[var(--ink-muted)]">
                {spec.uHeight}U · {(spec.typicalWatts / 1000).toFixed(1)}kW · {spec.plug}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onQuickAdd(spec.id, 'typical')}
              aria-label={`Mount ${spec.model}`}
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[1px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)] hover:bg-[var(--btn-solid-bg)] hover:text-[var(--btn-solid-ink)]"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </aside>
  );
}
