import { deflateSync, inflateSync } from 'fflate';
import {
  HardwareDeviceSpec,
  RackDeviceInstance,
  SimulationConfig,
} from '../types/power';

export interface ShareableRackPayload {
  v: 1;
  config: SimulationConfig;
  devices: RackDeviceInstance[];
  customSpecs?: HardwareDeviceSpec[];
}

const COMPRESSED_PREFIX = 'z1.';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64Url: string): Uint8Array {
  const padded = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const full = padded + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const binary = atob(full);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(full, 'base64'));
}

function validatePayload(parsed: Partial<ShareableRackPayload>): ShareableRackPayload | null {
  if (
    parsed.v !== 1 ||
    !parsed.config ||
    !Array.isArray(parsed.devices) ||
    typeof parsed.config.voltageStandard !== 'string'
  ) {
    return null;
  }
  return {
    v: 1,
    config: parsed.config,
    devices: parsed.devices,
    customSpecs: Array.isArray(parsed.customSpecs) ? parsed.customSpecs : [],
  };
}

/**
 * Synchronous v1 uncompressed URL-safe Base64 encoder (kept for backward compatibility).
 */
export function encodeRackState(payload: ShareableRackPayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return bytesToBase64Url(bytes);
}

/**
 * Synchronous fflate raw-DEFLATE URL-safe Base64 encoder (~65-75% shorter URLs, prefixed `z1.`).
 * Wire-compatible with RFC 1951 deflate-raw tokens across browsers, Node.js, CLI, and edge workers.
 */
export function encodeRackStateCompressedSync(payload: ShareableRackPayload): string {
  try {
    const rawBytes = new TextEncoder().encode(JSON.stringify(payload));
    const compressed = deflateSync(rawBytes, { level: 9 });
    const token = `${COMPRESSED_PREFIX}${bytesToBase64Url(compressed)}`;
    const plain = encodeRackState(payload);
    return token.length < plain.length ? token : plain;
  } catch {
    return encodeRackState(payload);
  }
}

/**
 * Async wrapper preserving existing API signature while delegating to universal fflate compression.
 */
export async function encodeRackStateCompressed(
  payload: ShareableRackPayload
): Promise<string> {
  return encodeRackStateCompressedSync(payload);
}

/**
 * Synchronous universal decoder supporting both `z1.` fflate-compressed tokens
 * and legacy uncompressed v1 Base64URL tokens.
 */
export function decodeRackState(encoded: string): ShareableRackPayload | null {
  try {
    const trimmed = encoded.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith(COMPRESSED_PREFIX)) {
      const payloadPart = trimmed.slice(COMPRESSED_PREFIX.length);
      const compressedBytes = base64UrlToBytes(payloadPart);
      const inflated = inflateSync(compressedBytes);
      const json = new TextDecoder().decode(inflated);
      const parsed = JSON.parse(json) as Partial<ShareableRackPayload>;
      return validatePayload(parsed);
    }
    const json = new TextDecoder().decode(base64UrlToBytes(trimmed));
    const parsed = JSON.parse(json) as Partial<ShareableRackPayload>;
    return validatePayload(parsed);
  } catch {
    return null;
  }
}

/**
 * Async decoder alias kept for backward compatibility.
 */
export async function decodeRackStateAsync(
  encoded: string
): Promise<ShareableRackPayload | null> {
  return decodeRackState(encoded);
}

export function decodeRackStateFromSearch(search: string): ShareableRackPayload | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('state');
    if (!raw) return null;
    return decodeRackState(raw);
  } catch {
    return null;
  }
}

export function hasCompressedStateInSearch(search: string): boolean {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('state');
    return Boolean(raw && raw.trim().startsWith(COMPRESSED_PREFIX));
  } catch {
    return false;
  }
}

export async function decodeRackStateFromSearchAsync(
  search: string
): Promise<ShareableRackPayload | null> {
  return decodeRackStateFromSearch(search);
}
