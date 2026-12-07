import { describe, expect, it } from 'bun:test';

import { GameManager } from '../src/server/game';
import type { GameEvent, HostedQuiz } from '../src/server/gameTypes';

const FAST_TIMINGS = {
  questionMs: 120,
  revealDelayMs: 15,
  nextQuestionDelayMs: 20,
};

const TWO_QUESTION_QUIZ: HostedQuiz = {
  id: 'quiz-1',
  title: 'Networking Quiz',
  questions: [
    {
      id: 'q1',
      prompt: 'Default HTTPS port?',
      choices: ['80', '443', '22', '53'],
      correctChoice: 1,
    },
    {
      id: 'q2',
      prompt: 'Layer of IP?',
      choices: ['Layer 1', 'Layer 2', 'Layer 3', 'Layer 4'],
      correctChoice: 2,
    },
  ],
};

function createClient(manager: GameManager, id: string) {
  const events: GameEvent[] = [];
  manager.connect(id, (event) => {
    events.push(event);
  });
  return { id, events };
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error('Timed out waiting for expected game event');
}

describe('GameManager', () => {
  it('validates lobby creation, quiz sanitization, and start preconditions', () => {
    const manager = new GameManager(FAST_TIMINGS);
    const host = createClient(manager, 'host-1');

    // Invalid quiz (duplicate question IDs) is rejected.
    const invalid = manager.create(host.id, {
      id: 'bad',
      title: 'Bad Quiz',
      questions: [
        {
          id: 'dup',
          prompt: 'Q1',
          choices: ['A', 'B', 'C', 'D'],
          correctChoice: 0,
        },
        {
          id: 'dup',
          prompt: 'Q2',
          choices: ['A', 'B', 'C', 'D'],
          correctChoice: 1,
        },
      ],
    });
    expect(invalid).toBeNull();
    expect(host.events.at(-1)).toEqual({
      type: 'error',
      message: 'Invalid quiz data.',
    });

    // Cannot start without a lobby.
    manager.start(host.id);
    expect(host.events.at(-1)).toEqual({
      type: 'error',
      message: 'No hosted lobby is ready.',
    });

    // Lobby without quiz cannot start.
    const noQuizLobby = manager.create(host.id);
    expect(noQuizLobby).not.toBeNull();
    manager.start(host.id);
    expect(host.events.at(-1)).toEqual({
      type: 'error',
      message: 'Select a quiz before starting.',
    });

    // Creating a new lobby replaces the previous one; starting with 0 players fails.
    const lobby = manager.create(host.id, TWO_QUESTION_QUIZ);
    expect(lobby).not.toBeNull();
    manager.start(host.id);
    expect(host.events.at(-1)).toEqual({
      type: 'error',
      message: 'Wait for a player to join first.',
    });

    manager.disconnect(host.id);
  });

  it('enforces join rules for hosts, duplicate names, unknown PINs, and started games', () => {
    const manager = new GameManager(FAST_TIMINGS);
    const host = createClient(manager, 'host-1');
    const p1 = createClient(manager, 'p1');
    const p2 = createClient(manager, 'p2');
    const late = createClient(manager, 'p3');

    const lobby = manager.create(host.id, TWO_QUESTION_QUIZ);
    if (!lobby) throw new Error('Expected lobby');

    // Host cannot join as player.
    manager.join(host.id, lobby.code, 'Host');
    expect(host.events.at(-1)).toEqual({
      type: 'error',
      message: 'Hosts cannot join a game as a player.',
    });

    // Unknown PIN fails.
    manager.join(p1.id, 'ZZZZ', 'Alice');
    expect(p1.events.at(-1)).toEqual({
      type: 'error',
      message: 'Game PIN not found.',
    });

    // Valid join sends lobby event to player and lobby-update to host.
    manager.join(p1.id, lobby.code, 'Alice');
    expect(p1.events.at(-1)).toEqual({ type: 'lobby' });
    expect(host.events.at(-1)).toEqual({
      type: 'lobby-update',
      players: ['Alice'],
    });

    // Player cannot join a second active game.
    manager.join(p1.id, lobby.code, 'Alice2');
    expect(p1.events.at(-1)).toEqual({
      type: 'error',
      message: 'You have already joined a game.',
    });

    // Duplicate name (case-insensitive) is rejected.
    manager.join(p2.id, lobby.code, 'alice');
    expect(p2.events.at(-1)).toEqual({
      type: 'error',
      message: 'Name already taken',
    });

    // Once started, late joiners are rejected.
    manager.start(host.id);
    manager.join(late.id, lobby.code, 'Late');
    expect(late.events.at(-1)).toEqual({
      type: 'error',
      message: 'This game has already started.',
    });

    manager.endGame(host.id);
  });

  it('runs a full multi-question game with scoring, early reveal, and rankings', async () => {
    const manager = new GameManager(FAST_TIMINGS);
    const host = createClient(manager, 'host-1');
    const alice = createClient(manager, 'alice');
    const bob = createClient(manager, 'bob');

    const lobby = manager.create(host.id, TWO_QUESTION_QUIZ);
    if (!lobby) throw new Error('Expected lobby');

    manager.join(alice.id, lobby.code, 'Alice');
    manager.join(bob.id, lobby.code, 'Bob');
    manager.start(host.id);

    // Question 1 sent without correctChoice.
    const q1Event = alice.events.find((e) => e.type === 'question');
    expect(q1Event).toBeDefined();
    if (q1Event?.type === 'question') {
      expect(q1Event.index).toBe(0);
      expect(q1Event.total).toBe(2);
      expect('correctChoice' in q1Event.question).toBe(false);
    }

    // Wrong questionId or duplicate answer should be ignored.
    manager.answer(alice.id, 'wrong-id', 1);
    manager.answer(alice.id, 'q1', 1); // correct
    manager.answer(alice.id, 'q1', 0); // duplicate ignored
    manager.answer(bob.id, 'q1', 0); // incorrect

    await waitFor(() => alice.events.some((e) => e.type === 'reveal'));

    const aliceReveal1 = alice.events.find((e) => e.type === 'reveal');
    const bobReveal1 = bob.events.find((e) => e.type === 'reveal');
    expect(aliceReveal1?.type === 'reveal' && aliceReveal1.correct).toBe(true);
    expect(
      aliceReveal1?.type === 'reveal' && aliceReveal1.pointsEarned,
    ).toBeGreaterThanOrEqual(500);
    expect(bobReveal1).toEqual({
      type: 'reveal',
      correctChoice: 1,
      yourChoice: 0,
      correct: false,
      pointsEarned: 0,
      score: 0,
    });

    const hostReveal1 = host.events.find(
      (e) => e.type === 'host-state' && e.phase === 'reveal',
    );
    expect(hostReveal1?.type === 'host-state' && hostReveal1.counts).toEqual([
      1, 1, 0, 0,
    ]);

    // Wait for Question 2, then answer only as Bob so Alice times out.
    await waitFor(
      () =>
        alice.events.filter((e) => e.type === 'question').length === 2 &&
        bob.events.filter((e) => e.type === 'question').length === 2,
    );
    manager.answer(bob.id, 'q2', 2); // correct

    await waitFor(() => alice.events.some((e) => e.type === 'finished'));
    await waitFor(() =>
      host.events.some(
        (e) => e.type === 'host-state' && e.phase === 'finished',
      ),
    );

    const aliceReveal2 = alice.events.filter((e) => e.type === 'reveal')[1];
    expect(
      aliceReveal2?.type === 'reveal' && aliceReveal2.yourChoice,
    ).toBeNull();
    expect(aliceReveal2?.type === 'reveal' && aliceReveal2.correct).toBe(false);

    const aliceFinished = alice.events.find((e) => e.type === 'finished');
    const bobFinished = bob.events.find((e) => e.type === 'finished');
    expect(aliceFinished?.type === 'finished' && aliceFinished.players).toBe(2);
    expect(bobFinished?.type === 'finished' && bobFinished.players).toBe(2);

    // Ending a finished game should not send an error to players.
    const aliceErrorsBefore = alice.events.filter(
      (e) => e.type === 'error',
    ).length;
    manager.endGame(host.id);
    expect(host.events.at(-1)).toEqual({ type: 'game-ended' });
    expect(alice.events.filter((e) => e.type === 'error').length).toBe(
      aliceErrorsBefore,
    );
  });

  it('handles player and host disconnects mid-game cleanly', () => {
    const manager = new GameManager(FAST_TIMINGS);
    const host = createClient(manager, 'host-1');
    const solo = createClient(manager, 'solo');

    const lobby = manager.create(host.id, TWO_QUESTION_QUIZ);
    if (!lobby) throw new Error('Expected lobby');
    manager.join(solo.id, lobby.code, 'Solo');
    manager.start(host.id);

    // Last player leaving during a question finishes the game for the host.
    manager.disconnect(solo.id);
    expect(host.events.at(-1)).toEqual({
      type: 'host-state',
      phase: 'finished',
      leaderboard: [],
    });

    // New lobby where host disconnects notifies waiting players.
    const lobby2 = manager.create(host.id, TWO_QUESTION_QUIZ);
    if (!lobby2) throw new Error('Expected lobby2');
    const p2 = createClient(manager, 'p2');
    manager.join(p2.id, lobby2.code, 'Bob');
    manager.disconnect(host.id);
    expect(p2.events.at(-1)).toEqual({
      type: 'error',
      message: 'The host disconnected.',
    });
  });
});
