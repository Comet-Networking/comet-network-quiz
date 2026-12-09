import { networkInterfaces } from 'node:os';

// Non-loopback IPv4 addresses used to build LAN join URLs for the host.
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}
