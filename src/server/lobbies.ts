export interface Lobby {
  code: string;
  players: string[];
  quizId?: string;
  quizTitle?: string;
}

const lobbies = new Map<string, Lobby>();

// 4-char code using a 32-char alphabet without look-alikes (0/O, 1/I).
export function generateCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    const index = Math.floor(Math.random() * alphabet.length);
    code += alphabet.charAt(index);
  }
  return code;
}

export function createLobby(quiz?: { id: string; title: string }): Lobby {
  let code = generateCode();
  while (lobbies.has(code)) {
    code = generateCode();
  }
  const lobby: Lobby = {
    code,
    players: [],
    ...(quiz ? { quizId: quiz.id, quizTitle: quiz.title } : {}),
  };
  lobbies.set(code, lobby);
  return lobby;
}

export function getLobby(code: string): Lobby | undefined {
  return lobbies.get(code);
}

export type JoinResult =
  { ok: true; lobby: Lobby } | { ok: false; reason: string };

export function addPlayer(code: string, name: string): JoinResult {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { ok: false, reason: 'Name is required' };
  }
  const lobby = lobbies.get(code);
  if (!lobby) {
    return { ok: false, reason: 'Lobby not found' };
  }
  const taken = lobby.players.some(
    (p) => p.toLowerCase() === trimmedName.toLowerCase(),
  );
  if (taken) {
    return { ok: false, reason: 'Name already taken' };
  }
  lobby.players.push(trimmedName);
  return { ok: true, lobby };
}

export function removePlayer(code: string, name: string): Lobby | undefined {
  const lobby = lobbies.get(code);
  if (!lobby) return undefined;
  const index = lobby.players.indexOf(name);
  if (index >= 0) lobby.players.splice(index, 1);
  return lobby;
}

export function deleteLobby(code: string): void {
  lobbies.delete(code);
}
