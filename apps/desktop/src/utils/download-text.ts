import type { Platform } from '@relayprobe/platform';

export function downloadPelicanSource(platform: Platform, source: string) {
  return platform.exportFile('pelican.svg.txt', source);
}
