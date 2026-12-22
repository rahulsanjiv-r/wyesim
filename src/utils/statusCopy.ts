import { DeviceStatus } from '../types/power';

/**
 * Translates internal physics DeviceStatus tokens into calm, active-voice
 * engineering display labels devoid of dramatized SaaS/alarmist copy.
 */
export function formatDeviceStatusLabel(status: DeviceStatus): string {
  switch (status) {
    case 'HARD_SHUTDOWN':
      return 'Offline · Under-PSU';
    case 'THROTTLED':
      return 'Throttled · 35% Cap';
    case 'STANDBY':
      return 'Standby · <100 µs';
    case 'ONLINE':
    default:
      return 'Energized';
  }
}

export function formatDeviceStatusShort(status: DeviceStatus): string {
  switch (status) {
    case 'HARD_SHUTDOWN':
      return 'OFFLINE';
    case 'THROTTLED':
      return 'THROTTLED 35%';
    case 'STANDBY':
      return 'STANDBY';
    case 'ONLINE':
    default:
      return 'ENERGIZED';
  }
}
