import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ComplianceProfile } from '@wyesim/core';
import { NetboxWyesimApp } from './NetboxWyesimApp';
import './styles.css';

interface MountedHandle {
  root: Root;
  observer: MutationObserver;
}

const mountedRoots = new WeakMap<HTMLElement, MountedHandle>();

function syncTheme(el: HTMLElement): void {
  const theme = (document.documentElement.dataset.bsTheme ?? '').toLowerCase();
  if (theme === 'dark') {
    el.classList.add('ws-dark');
  } else {
    el.classList.remove('ws-dark');
  }
}

function parseProfile(raw: string | undefined): ComplianceProfile {
  if (raw === 'IEC_100' || raw === 'BS7671' || raw === 'IS732') {
    return raw;
  }
  return 'NEC_80';
}

export function mountWyesim(container: HTMLElement): void {
  if (mountedRoots.has(container)) {
    syncTheme(container);
    return;
  }

  const apiUrl = container.dataset.apiUrl ?? '';
  const rackId = container.dataset.rackId ?? '';
  const initialIncludePlanned = container.dataset.includePlanned !== 'false';
  const defaultProfile = parseProfile(container.dataset.defaultCompliance);
  const netboxBranch = container.dataset.netboxBranch?.trim() || undefined;

  syncTheme(container);
  const observer = new MutationObserver(() => syncTheme(container));
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-bs-theme'],
  });

  const root = createRoot(container);
  mountedRoots.set(container, { root, observer });
  root.render(
    <React.StrictMode>
      <NetboxWyesimApp
        apiUrl={apiUrl}
        rackId={rackId}
        initialIncludePlanned={initialIncludePlanned}
        defaultComplianceProfile={defaultProfile}
        netboxBranch={netboxBranch}
      />
    </React.StrictMode>
  );
}

export function unmountWyesim(container: HTMLElement): void {
  const handle = mountedRoots.get(container);
  if (!handle) return;
  handle.observer.disconnect();
  handle.root.unmount();
  mountedRoots.delete(container);
}

function scanAndMount(scope: ParentNode = document): void {
  const el = scope.querySelector<HTMLElement>('#wyesim-root');
  if (el) {
    mountWyesim(el);
  }
}

function scanAndUnmount(scope: Element | null): void {
  if (!scope) return;
  if (scope.id === 'wyesim-root' && scope instanceof HTMLElement) {
    unmountWyesim(scope);
    return;
  }
  const el = scope.querySelector<HTMLElement>('#wyesim-root');
  if (el) {
    unmountWyesim(el);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => scanAndMount(document));
  } else {
    scanAndMount(document);
  }

  // HTMX 2.0 lifecycle hooks (idempotent mount on swap/load, clean unmount before swap/cleanup)
  document.addEventListener('htmx:afterSwap', (evt) => {
    const target = (evt as CustomEvent<{ target?: HTMLElement }>).detail?.target ?? document;
    scanAndMount(target);
  });
  document.addEventListener('htmx:load', (evt) => {
    const elt = (evt as CustomEvent<{ elt?: ParentNode }>).detail?.elt ?? document;
    scanAndMount(elt);
  });
  document.addEventListener('htmx:beforeSwap', (evt) => {
    const target = (evt as CustomEvent<{ target?: Element }>).detail?.target ?? null;
    scanAndUnmount(target);
  });
  document.addEventListener('htmx:beforeCleanupElement', (evt) => {
    const elt = (evt as CustomEvent<{ elt?: Element }>).detail?.elt ?? null;
    scanAndUnmount(elt);
  });
}
