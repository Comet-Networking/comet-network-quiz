import type { GameEvent, HostedQuiz, LeaderboardEntry } from './gameTypes';
import {
  addPlayer,
  createLobby,
  deleteLobby,
  getLobby,
  removePlayer,
  type Lobby,
} from './lobbies';

type Send = (message: GameEvent) => void;

// Binds a live WebSocket to at most one active lobby session.
interface Connection {
  send: Send;
  code?: string;
  role?: 'host' | 'player';
}

// Per-session player state; `answer` and `answeredAt` (ms since question start) reset each round.
interface Player {
  id: string;
  name: string;
  send: Send;
  score: number;
  answer: number | null;
  answeredAt: number;
  streak: number;
}

type Phase = 'lobby' | 'question' | 'reveal' | 'finished';

// Live state for one hosted game, keyed by lobby code. A single `timer` drives
// question expiry, early reveal, or next-question advance; `revealScheduled`
// guards against scheduling duplicate early reveals.
interface Session {
  code: string;
  hostId: string;
  quiz?: HostedQuiz;
  questionMs: number;
  phase: Phase;
  questionIndex: number;
  questionStartedAt: number;
  revealScheduled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  players: Map<string, Player>;
}

export interface GameTimings {
  questionMs: number;
  revealDelayMs: number;
  nextQuestionDelayMs: number;
}

const DEFAULT_TIMINGS: GameTimings = {
  questionMs: 15_000,
  revealDelayMs: 1_000,
  nextQuestionDelayMs: 2_500,
};

export interface LobbySettings {
  questionTimeLimitSeconds?: number | undefined;
  shuffleQuestions?: boolean | undefined;
}

// Fisher-Yates shuffle on a copy so the caller's quiz question array is not mutated.
function shuffledQuestions(quiz: HostedQuiz): HostedQuiz {
  const questions = [...quiz.questions];
  for (let i = questions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = questions[i];
    const replacement = questions[j];
    if (current && replacement) {
      questions[i] = replacement;
      questions[j] = current;
    }
  }
  return { ...quiz, questions };
}

// Trims untrusted quiz payloads and rejects blank fields or duplicate question
// IDs, since answers are matched against the active question by ID.
function sanitizeQuiz(quiz: HostedQuiz): HostedQuiz | null {
  const id = quiz.id.trim();
  const title = quiz.title.trim();
  if (!id || !title || quiz.questions.length === 0) return null;

  const seenIds = new Set<string>();
  const questions: HostedQuiz['questions'] = [];
  for (const question of quiz.questions) {
    const qId = question.id.trim();
    const prompt = question.prompt.trim();
    const choices = question.choices.map((c) => c.trim());
    if (
      !qId ||
      seenIds.has(qId) ||
      !prompt ||
      choices.some((c) => c.length === 0)
    ) {
      return null;
    }
    seenIds.add(qId);
    const [c0, c1, c2, c3] = choices as [string, string, string, string];
    questions.push({
      id: qId,
      prompt,
      choices: [c0, c1, c2, c3],
      correctChoice: question.correctChoice,
    });
  }
  return { id, title, questions };
}

// Authoritative state machine for all hosted games (`lobby -> question -> reveal -> finished`).
export class GameManager {
  private connections = new Map<string, Connection>();
  private sessions = new Map<string, Session>();
  private timings: GameTimings;

  constructor(timings: Partial<GameTimings> = {}) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
  }

  connect(id: string, send: Send) {
    this.connections.set(id, { send });
  }

  isConnected(id: string): boolean {
    return this.connections.has(id);
  }

  create(
    id: string,
    quiz?: HostedQuiz,
    settings: LobbySettings = {},
  ): Lobby | null {
    const connection = this.connections.get(id);
    const sanitized = quiz ? sanitizeQuiz(quiz) : undefined;
    if (quiz && !sanitized) {
      connection?.send({ type: 'error', message: 'Invalid quiz data.' });
      return null;
    }

    if (connection?.role === 'host' && connection.code) {
      this.teardownSession(connection.code, 'The host started a new lobby.');
    } else if (connection?.role === 'player' && connection.code) {
      this.leavePlayer(id, connection);
    }

    const selectedQuiz =
      sanitized && settings.shuffleQuestions
        ? shuffledQuestions(sanitized)
        : sanitized;
    const questionMs =
      settings.questionTimeLimitSeconds === undefined
        ? this.timings.questionMs
        : settings.questionTimeLimitSeconds * 1000;
    const lobby = createLobby(
      selectedQuiz
        ? { id: selectedQuiz.id, title: selectedQuiz.title }
        : undefined,
    );
    if (connection) {
      connection.code = lobby.code;
      connection.role = 'host';
    }
    this.sessions.set(lobby.code, {
      code: lobby.code,
      hostId: id,
      ...(selectedQuiz ? { quiz: selectedQuiz } : {}),
      questionMs,
      phase: 'lobby',
      questionIndex: 0,
      questionStartedAt: 0,
      revealScheduled: false,
      players: new Map(),
    });
    return lobby;
  }

  join(id: string, pin: string, name: string) {
    const connection = this.connections.get(id);
    if (!connection) return;

    if (connection.role === 'host' && connection.code) {
      connection.send({
        type: 'error',
        message: 'Hosts cannot join a game as a player.',
      });
      return;
    }

    if (connection.role === 'player' && connection.code) {
      const current = this.sessions.get(connection.code);
      if (current && current.phase !== 'finished') {
        connection.send({
          type: 'error',
          message: 'You have already joined a game.',
        });
        return;
      }
      this.leavePlayer(id, connection);
    }

    const session = this.sessions.get(pin);
    if (!session || !getLobby(pin)) {
      connection.send({ type: 'error', message: 'Game PIN not found.' });
      return;
    }
    if (session.phase !== 'lobby') {
      connection.send({
        type: 'error',
        message: 'This game has already started.',
      });
      return;
    }

    const result = addPlayer(pin, name);
    if (!result.ok) {
      connection.send({ type: 'error', message: result.reason });
      return;
    }

    const trimmedName = name.trim();
    connection.code = pin;
    connection.role = 'player';
    const player: Player = {
      id,
      name: trimmedName,
      send: connection.send,
      score: 0,
      answer: null,
      answeredAt: 0,
      streak: 0,
    };
    session.players.set(id, player);
    connection.send({ type: 'lobby' });
    this.notifyLobbyUpdate(session);
  }

  start(id: string) {
    const connection = this.connections.get(id);
    const session = connection?.code
      ? this.sessions.get(connection.code)
      : undefined;
    if (connection?.role !== 'host' || !session) {
      connection?.send({ type: 'error', message: 'No hosted lobby is ready.' });
      return;
    }
    if (!session.quiz) {
      connection.send({
        type: 'error',
        message: 'Select a quiz before starting.',
      });
      return;
    }
    if (session.phase !== 'lobby') return;
    if (session.players.size === 0) {
      connection.send({
        type: 'error',
        message: 'Wait for a player to join first.',
      });
      return;
    }

    connection.send({ type: 'game-started' });
    this.sendQuestion(session);
  }

  kickPlayer(id: string, playerId: string) {
    const connection = this.connections.get(id);
    const session = connection?.code
      ? this.sessions.get(connection.code)
      : undefined;
    const player = session?.players.get(playerId);
    if (connection?.role !== 'host' || session?.phase !== 'lobby' || !player) {
      connection?.send({ type: 'error', message: 'Player cannot be removed.' });
      return;
    }

    session.players.delete(playerId);
    const playerConnection = this.connections.get(playerId);
    if (playerConnection) {
      delete playerConnection.code;
      delete playerConnection.role;
    }
    player.send({
      type: 'error',
      message: 'The host removed you from the lobby.',
    });
    const lobby = removePlayer(session.code, player.name);
    if (lobby) this.notifyLobbyUpdate(session);
  }

  answer(id: string, questionId: string, choice: number) {
    const connection = this.connections.get(id);
    const session = connection?.code
      ? this.sessions.get(connection.code)
      : undefined;
    const player = session?.players.get(id);
    const question = session?.quiz?.questions[session.questionIndex];
    // Silently ignore late, duplicate, mismatched, or out-of-range answers so
    // race conditions near the timer boundary do not surface spurious errors.
    if (
      session?.phase !== 'question' ||
      !player ||
      !question ||
      player.answer !== null ||
      question.id !== questionId ||
      Date.now() >= session.questionStartedAt + session.questionMs ||
      choice < 0 ||
      choice > 3
    ) {
      return;
    }

    player.answer = choice;
    player.answeredAt = Date.now() - session.questionStartedAt;
    this.sendHostQuestion(session);
    this.maybeScheduleEarlyReveal(session);
  }

  endGame(id: string) {
    const connection = this.connections.get(id);
    if (connection?.role !== 'host' || !connection.code) {
      connection?.send({ type: 'error', message: 'No hosted game to end.' });
      return;
    }
    this.teardownSession(connection.code, 'The host ended the game.');
    delete connection.code;
    delete connection.role;
    connection.send({ type: 'game-ended' });
  }

  disconnect(id: string) {
    const connection = this.connections.get(id);
    if (connection?.code) {
      if (connection.role === 'host') {
        this.teardownSession(connection.code, 'The host disconnected.');
      } else if (connection.role === 'player') {
        this.leavePlayer(id, connection);
      }
    }
    this.connections.delete(id);
  }

  private leavePlayer(id: string, connection: Connection) {
    const code = connection.code;
    delete connection.code;
    delete connection.role;
    if (!code) return;

    const session = this.sessions.get(code);
    const player = session?.players.get(id);
    if (!session || !player) return;

    session.players.delete(id);
    const lobby = removePlayer(code, player.name);
    if (lobby) {
      this.notifyLobbyUpdate(session);
    }

    if (session.phase === 'question') {
      if (session.players.size === 0) {
        // End immediately when the last player drops mid-round instead of waiting out the timer.
        if (session.timer) clearTimeout(session.timer);
        delete session.timer;
        session.phase = 'finished';
        this.sendHost(session, {
          type: 'host-state',
          phase: 'finished',
          leaderboard: [],
        });
      } else {
        this.sendHostQuestion(session);
        this.maybeScheduleEarlyReveal(session);
      }
    }
  }

  private sendHost(session: Session, event: GameEvent) {
    this.connections.get(session.hostId)?.send(event);
  }

  // Players sorted by score (highest first), ties broken by name.
  private leaderboard(session: Session): LeaderboardEntry[] {
    return [...session.players.values()]
      .map((p) => ({ name: p.name, score: p.score, streak: p.streak }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  // Current question plus how many players have answered so far.
  private sendHostQuestion(session: Session) {
    const question = session.quiz?.questions[session.questionIndex];
    if (!session.quiz || !question || session.phase !== 'question') return;
    const players = [...session.players.values()];
    this.sendHost(session, {
      type: 'host-state',
      phase: 'question',
      index: session.questionIndex,
      total: session.quiz.questions.length,
      prompt: question.prompt,
      choices: question.choices,
      endsAt: session.questionStartedAt + session.questionMs,
      durationMs: session.questionMs,
      answered: players.filter((p) => p.answer !== null).length,
      players: players.length,
    });
  }

  private teardownSession(code: string, reason: string) {
    const session = this.sessions.get(code);
    if (session) {
      if (session.timer) clearTimeout(session.timer);
      for (const player of session.players.values()) {
        const playerConnection = this.connections.get(player.id);
        if (playerConnection) {
          delete playerConnection.code;
          delete playerConnection.role;
        }
        if (session.phase !== 'finished') {
          // Leave finished players on their results screen instead of overwriting it with an error.
          player.send({ type: 'error', message: reason });
        }
      }
      this.sessions.delete(code);
    }
    deleteLobby(code);
  }

  private notifyLobbyUpdate(session: Session) {
    this.connections.get(session.hostId)?.send({
      type: 'lobby-update',
      players: [...session.players.values()].map(({ id, name }) => ({
        id,
        name,
      })),
    });
  }

  // Once every connected player has answered, shorten the remaining question
  // timer to a brief grace period before revealing results.
  private maybeScheduleEarlyReveal(session: Session) {
    if (session.phase !== 'question' || session.revealScheduled) return;
    const allAnswered = [...session.players.values()].every(
      (p) => p.answer !== null,
    );
    if (!allAnswered) return;
    session.revealScheduled = true;
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      this.reveal(session);
    }, this.timings.revealDelayMs);
  }

  private sendQuestion(session: Session) {
    if (!session.quiz) return;
    const question = session.quiz.questions[session.questionIndex];
    if (!question || session.players.size === 0) {
      if (session.timer) clearTimeout(session.timer);
      delete session.timer;
      session.phase = 'finished';
      const allPlayers = [...session.players.values()];
      for (const player of allPlayers) {
        // Standard competition ranking (1, 1, 3): tied scores share the same rank.
        const rank =
          1 + allPlayers.filter((other) => other.score > player.score).length;
        player.send({
          type: 'finished',
          score: player.score,
          rank,
          players: allPlayers.length,
        });
      }
      this.sendHost(session, {
        type: 'host-state',
        phase: 'finished',
        leaderboard: this.leaderboard(session),
      });
      return;
    }

    session.phase = 'question';
    session.revealScheduled = false;
    session.questionStartedAt = Date.now();
    const endsAt = session.questionStartedAt + session.questionMs;
    for (const player of session.players.values()) {
      player.answer = null;
      player.answeredAt = 0;
      player.send({
        type: 'question',
        index: session.questionIndex,
        total: session.quiz.questions.length,
        question: {
          id: question.id,
          prompt: question.prompt,
          choices: question.choices,
        },
        endsAt,
        durationMs: session.questionMs,
      });
    }
    this.sendHostQuestion(session);
    session.timer = setTimeout(() => {
      this.reveal(session);
    }, session.questionMs);
  }

  private reveal(session: Session) {
    if (session.phase !== 'question' || !session.quiz) return;
    const question = session.quiz.questions[session.questionIndex];
    if (!question) return;
    if (session.timer) clearTimeout(session.timer);
    session.phase = 'reveal';

    const counts: [number, number, number, number] = [0, 0, 0, 0];
    for (const player of session.players.values()) {
      if (player.answer !== null) {
        counts[player.answer] = (counts[player.answer] ?? 0) + 1;
      }
      const correct = player.answer === question.correctChoice;
      // Clamp elapsed time in case of clock skew or timer jitter.
      const elapsed = Math.min(
        session.questionMs,
        Math.max(0, player.answeredAt),
      );
      // Speed-weighted base score: 1000 pts for an instant answer, scaling
      // linearly down to 500 pts at the deadline; 0 pts if wrong or unanswered.
      const pointsEarned = correct
        ? Math.round(1000 * (1 - (elapsed / session.questionMs) * 0.5))
        : 0;
      if (correct) player.streak += 1;
      else player.streak = 0;
      // Streak bonus starts on the 2nd consecutive correct answer (+100 per extra).
      const streakBonus = correct ? Math.max(0, player.streak - 1) * 100 : 0;
      const totalPoints = pointsEarned + streakBonus;
      player.score += totalPoints;
      player.send({
        type: 'reveal',
        correctChoice: question.correctChoice,
        yourChoice: player.answer,
        correct,
        pointsEarned,
        streak: player.streak,
        streakBonus,
        score: player.score,
      });
    }
    this.sendHost(session, {
      type: 'host-state',
      phase: 'reveal',
      index: session.questionIndex,
      total: session.quiz.questions.length,
      prompt: question.prompt,
      choices: question.choices,
      correctChoice: question.correctChoice,
      counts,
      leaderboard: this.leaderboard(session),
    });
    session.questionIndex += 1;
    session.timer = setTimeout(() => {
      this.sendQuestion(session);
    }, this.timings.nextQuestionDelayMs);
  }
}
