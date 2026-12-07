import { afterEach, describe, expect, it } from 'bun:test';

import {
  addPlayer,
  createLobby,
  deleteLobby,
  generateCode,
  getLobby,
  removePlayer,
} from '../src/server/lobbies';

const createdCodes: string[] = [];

afterEach(() => {
  while (createdCodes.length > 0) {
    const code = createdCodes.pop();
    if (code) deleteLobby(code);
  }
});

describe('lobbies', () => {
  it('generates 4-character codes without ambiguous characters', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    }
  });

  it('creates, retrieves, and deletes lobbies with optional quiz metadata', () => {
    const plain = createLobby();
    createdCodes.push(plain.code);
    expect(plain.players).toEqual([]);
    expect(plain.quizId).toBeUndefined();
    expect(plain.quizTitle).toBeUndefined();
    expect(getLobby(plain.code)).toBe(plain);

    const withQuiz = createLobby({ id: 'net-101', title: 'Network Basics' });
    createdCodes.push(withQuiz.code);
    expect(withQuiz.code).not.toBe(plain.code);
    expect(withQuiz.quizId).toBe('net-101');
    expect(withQuiz.quizTitle).toBe('Network Basics');

    deleteLobby(plain.code);
    expect(getLobby(plain.code)).toBeUndefined();
  });

  it('adds players, trims names, and enforces uniqueness case-insensitively', () => {
    const lobby = createLobby();
    createdCodes.push(lobby.code);

    expect(addPlayer(lobby.code, '   ')).toEqual({
      ok: false,
      reason: 'Name is required',
    });
    expect(addPlayer('ZZZZ', 'Alice')).toEqual({
      ok: false,
      reason: 'Lobby not found',
    });

    const first = addPlayer(lobby.code, '  Alice  ');
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.lobby.players).toEqual(['Alice']);
    }

    expect(addPlayer(lobby.code, 'alice')).toEqual({
      ok: false,
      reason: 'Name already taken',
    });

    const second = addPlayer(lobby.code, 'Bob');
    expect(second.ok).toBe(true);
    expect(lobby.players).toEqual(['Alice', 'Bob']);
  });

  it('removes players cleanly and ignores missing lobbies or players', () => {
    const lobby = createLobby();
    createdCodes.push(lobby.code);
    addPlayer(lobby.code, 'Alice');
    addPlayer(lobby.code, 'Bob');

    expect(removePlayer('MISSING', 'Alice')).toBeUndefined();
    expect(removePlayer(lobby.code, 'Charlie')?.players).toEqual([
      'Alice',
      'Bob',
    ]);
    expect(removePlayer(lobby.code, 'Alice')?.players).toEqual(['Bob']);

    // Re-adding a removed player name should succeed.
    expect(addPlayer(lobby.code, 'alice').ok).toBe(true);
  });
});
