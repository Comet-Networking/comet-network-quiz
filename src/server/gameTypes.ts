export interface HostedQuestion {
  id: string;
  prompt: string;
  choices: [string, string, string, string];
  correctChoice: number;
}

export interface HostedQuiz {
  id: string;
  title: string;
  questions: HostedQuestion[];
}

export interface LeaderboardEntry {
  name: string;
  score: number;
  streak: number;
}

// Snapshot of the current round, sent only to the host.
export type HostStateEvent =
  | {
      type: 'host-state';
      phase: 'question';
      index: number;
      total: number;
      prompt: string;
      choices: [string, string, string, string];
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
      choices: [string, string, string, string];
      correctChoice: number;
      counts: [number, number, number, number];
      leaderboard: LeaderboardEntry[];
    }
  | { type: 'host-state'; phase: 'finished'; leaderboard: LeaderboardEntry[] };
export type GameEvent =
  | HostStateEvent
  | { type: 'game-ended' }
  | { type: 'lobby-created'; code: string; quizId?: string; quizTitle?: string }
  | { type: 'lobby-update'; players: { id: string; name: string }[] }
  | { type: 'game-started' }
  | { type: 'lobby' }
  | { type: 'error'; message: string }
  | {
      type: 'question';
      index: number;
      total: number;
      question: {
        id: string;
        prompt: string;
        choices: [string, string, string, string];
      };
      endsAt: number;
      durationMs: number;
    }
  | {
      type: 'reveal';
      correctChoice: number;
      yourChoice: number | null;
      correct: boolean;
      pointsEarned: number;
      streak: number;
      streakBonus: number;
      score: number;
    }
  | { type: 'finished'; score: number; rank: number; players: number }
  | { type: 'said'; text: string }
  | { type: 'pong'; requestId: string };
