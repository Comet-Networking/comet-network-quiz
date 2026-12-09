export interface LeaderboardEntry {
  name: string;
  score: number;
  streak: number;
}

// Round snapshot sent to the host during an active game (mirrors `HostStateEvent` on the server).
export type HostState =
  | {
      type: 'host-state';
      phase: 'question';
      index: number;
      total: number;
      prompt: string;
      choices: string[];
      endsAt: number;
      durationMs: number;
      answered: number;
      players: number;
    }
  | {
      type: 'host-state';
      phase: 'reveal';
      index: number;
      total: number;
      prompt: string;
      choices: string[];
      correctChoice: number;
      counts: number[];
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'host-state';
      phase: 'finished';
      leaderboard: LeaderboardEntry[];
    };

// Checks the message kind only. The server validates the full shape before sending.
export function isHostState(value: unknown): value is HostState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'host-state' &&
    'phase' in value &&
    (value.phase === 'question' ||
      value.phase === 'reveal' ||
      value.phase === 'finished')
  );
}

export function isGameEnded(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'game-ended'
  );
}

const LOOPBACK_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
]);

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

// Substitutes LAN IPv4 addresses when hosted on loopback so other devices can
// reach the generated `/play` and `?pin=` links.
export function resolveHostShareUrls(
  loc: Pick<Location, 'protocol' | 'hostname' | 'port' | 'origin'>,
  lanAddresses: string[],
): { shareOrigin: string; joinUrls: string[] } {
  if (!isLoopbackHost(loc.hostname)) {
    return {
      shareOrigin: loc.origin,
      joinUrls: [`${loc.origin}/play`],
    };
  }
  const port = loc.port ? `:${loc.port}` : '';
  const shareOrigin = lanAddresses[0]
    ? `${loc.protocol}//${lanAddresses[0]}${port}`
    : loc.origin;
  const joinUrls = lanAddresses.map(
    (ip) => `${loc.protocol}//${ip}${port}/play`,
  );
  return { shareOrigin, joinUrls };
}
