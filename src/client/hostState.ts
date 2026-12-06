export interface LeaderboardEntry {
  name: string;
  score: number;
  streak: number;
}

// What the server sends the host during a game (see HostStateEvent on the server).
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
