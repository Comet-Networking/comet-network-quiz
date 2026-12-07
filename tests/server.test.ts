import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { resolveHostShareUrls } from '../src/client/hostState';
import { createApp } from '../src/server/app';
import { parsePort } from '../src/server/config';
import { createProductionApp } from '../src/server/production';

interface WsClient {
  ws: WebSocket;
  messages: Record<string, unknown>[];
  send: (msg: unknown) => void;
  next: (
    predicate: (msg: Record<string, unknown>) => boolean,
    timeoutMs?: number,
  ) => Promise<Record<string, unknown>>;
  close: () => void;
}

function connectWs(url: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Record<string, unknown>[] = [];
    const waiters: {
      predicate: (msg: Record<string, unknown>) => boolean;
      resolve: (msg: Record<string, unknown>) => void;
    }[] = [];

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const parsed = JSON.parse(event.data) as Record<string, unknown>;
      const waiterIndex = waiters.findIndex((w) => w.predicate(parsed));
      if (waiterIndex >= 0) {
        const [waiter] = waiters.splice(waiterIndex, 1);
        waiter?.resolve(parsed);
        return;
      }
      messages.push(parsed);
    };

    ws.onopen = () => {
      resolve({
        ws,
        messages,
        send(msg) {
          ws.send(JSON.stringify(msg));
        },
        next(predicate, timeoutMs = 2000) {
          const existingIndex = messages.findIndex(predicate);
          if (existingIndex >= 0) {
            const [match] = messages.splice(existingIndex, 1);
            if (match) return Promise.resolve(match);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const idx = waiters.indexOf(entry);
              if (idx >= 0) waiters.splice(idx, 1);
              rej(new Error('Timed out waiting for WebSocket message'));
            }, timeoutMs);
            const entry = {
              predicate,
              resolve(msg: Record<string, unknown>) {
                clearTimeout(timer);
                res(msg);
              },
            };
            waiters.push(entry);
          });
        },
        close() {
          ws.close();
        },
      });
    };

    ws.onerror = () => {
      reject(new Error('WebSocket failed to connect'));
    };
  });
}

describe('HTTP routes and quiz CRUD API', () => {
  let tempPath = '';
  let tempDirUrl = new URL('file:///tmp/');
  let previousAdminKey: string | undefined;

  beforeEach(async () => {
    tempPath = await mkdtemp(join(tmpdir(), 'comet-api-'));
    tempDirUrl = pathToFileURL(`${tempPath}/`);
    previousAdminKey = process.env['QUIZ_ADMIN_KEY'];
    process.env['QUIZ_ADMIN_KEY'] = 'test-secret-key';
  });

  afterEach(async () => {
    if (previousAdminKey === undefined) {
      delete process.env['QUIZ_ADMIN_KEY'];
    } else {
      process.env['QUIZ_ADMIN_KEY'] = previousAdminKey;
    }
    if (tempPath) {
      await rm(tempPath, { recursive: true, force: true });
    }
  });

  it('serves health, info, and default starter quizzes, and removes /api/echo', async () => {
    const app = createApp();

    const healthRes = await app.handle(
      new Request('http://localhost/api/health'),
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ status: 'ok' });

    const infoRes = await app.handle(new Request('http://localhost/api/info'));
    expect(infoRes.status).toBe(200);
    const infoBody = (await infoRes.json()) as { addresses: string[] };
    expect(Array.isArray(infoBody.addresses)).toBe(true);

    const quizzesRes = await app.handle(
      new Request('http://localhost/api/quizzes'),
    );
    expect(quizzesRes.status).toBe(200);
    const quizzesBody = (await quizzesRes.json()) as {
      quizzes: { id: string; title: string; questionCount: number }[];
    };
    expect(quizzesBody.quizzes.some((q) => q.id === 'network-basics')).toBe(
      true,
    );

    const infoQuizRes = await app.handle(
      new Request('http://localhost/api/quizzes/network-basics/info'),
    );
    expect(infoQuizRes.status).toBe(200);
    const quizInfo = (await infoQuizRes.json()) as Record<string, unknown>;
    expect(quizInfo['id']).toBe('network-basics');
    expect('questions' in quizInfo).toBe(false);

    // Removed scaffold route returns 404.
    const echoRes = await app.handle(
      new Request('http://localhost/api/echo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'hi' }),
      }),
    );
    expect(echoRes.status).toBe(404);
  });

  it('enforces QUIZ_ADMIN_KEY on quiz CRUD routes', async () => {
    const app = createApp({ quizzesDir: tempDirUrl });
    const quizPayload = {
      id: 'crud-test',
      title: 'CRUD Test Quiz',
      questions: [
        {
          id: 'q1',
          prompt: 'HTTP status for OK?',
          choices: ['200', '404', '500', '301'],
          correctChoice: 0,
        },
      ],
    };

    // Denied without header or with wrong header.
    const unauthPost = await app.handle(
      new Request('http://localhost/api/quizzes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(quizPayload),
      }),
    );
    expect(unauthPost.status).toBe(403);

    const wrongKeyPost = await app.handle(
      new Request('http://localhost/api/quizzes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-quiz-admin-key': 'wrong-key',
        },
        body: JSON.stringify(quizPayload),
      }),
    );
    expect(wrongKeyPost.status).toBe(403);

    // Create succeeds with valid key.
    const createRes = await app.handle(
      new Request('http://localhost/api/quizzes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-quiz-admin-key': 'test-secret-key',
        },
        body: JSON.stringify(quizPayload),
      }),
    );
    expect(createRes.status).toBe(200);
    expect(await createRes.json()).toEqual({ success: true });

    // Duplicate returns 409.
    const dupRes = await app.handle(
      new Request('http://localhost/api/quizzes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-quiz-admin-key': 'test-secret-key',
        },
        body: JSON.stringify(quizPayload),
      }),
    );
    expect(dupRes.status).toBe(409);

    // Full quiz GET requires admin key.
    const unauthGet = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test'),
    );
    expect(unauthGet.status).toBe(403);

    const authGet = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test', {
        headers: { 'x-quiz-admin-key': 'test-secret-key' },
      }),
    );
    expect(authGet.status).toBe(200);
    expect(await authGet.json()).toEqual(quizPayload);

    // Update succeeds.
    const updatedPayload = { ...quizPayload, title: 'Updated CRUD Quiz' };
    const putRes = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-quiz-admin-key': 'test-secret-key',
        },
        body: JSON.stringify(updatedPayload),
      }),
    );
    expect(putRes.status).toBe(200);

    const infoRes = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test/info'),
    );
    expect(await infoRes.json()).toEqual({
      id: 'crud-test',
      title: 'Updated CRUD Quiz',
      questionCount: 1,
    });

    // Delete succeeds, then GET /info returns 404.
    const deleteRes = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test', {
        method: 'DELETE',
        headers: { 'x-quiz-admin-key': 'test-secret-key' },
      }),
    );
    expect(deleteRes.status).toBe(200);

    const afterDelete = await app.handle(
      new Request('http://localhost/api/quizzes/crud-test/info'),
    );
    expect(afterDelete.status).toBe(404);

    // When QUIZ_ADMIN_KEY is unset, writes are denied.
    delete process.env['QUIZ_ADMIN_KEY'];
    const unsetKeyRes = await app.handle(
      new Request('http://localhost/api/quizzes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-quiz-admin-key': '',
        },
        body: JSON.stringify(quizPayload),
      }),
    );
    expect(unsetKeyRes.status).toBe(403);
  });
});

describe('WebSocket /api/ws integration', () => {
  it('supports ping/pong, rejects removed say scaffold, and runs a multiplayer game', async () => {
    const app = createApp({
      timings: {
        questionMs: 200,
        revealDelayMs: 15,
        nextQuestionDelayMs: 20,
      },
    });
    app.listen({ hostname: '127.0.0.1', port: 0 });
    const port = app.server?.port;
    if (!port) throw new Error('Expected ephemeral server port');

    const wsUrl = `ws://127.0.0.1:${String(port)}/api/ws`;
    const host = await connectWs(wsUrl);
    const p1 = await connectWs(wsUrl);
    const p2 = await connectWs(wsUrl);

    try {
      // Ping/pong works.
      host.send({ type: 'ping', requestId: 'req-1' });
      expect(await host.next((m) => m['type'] === 'pong')).toEqual({
        type: 'pong',
        requestId: 'req-1',
      });

      // Removed `say` scaffold is not broadcast as `said`.
      host.send({ type: 'say', text: 'hello' });
      await Bun.sleep(40);
      expect(host.messages.some((m) => m['type'] === 'said')).toBe(false);
      expect(p1.messages.some((m) => m['type'] === 'said')).toBe(false);

      // Cannot provide both server quizId and inline quiz.
      host.send({
        type: 'create-lobby',
        quizId: 'network-basics',
        quiz: {
          id: 'custom',
          title: 'Custom',
          questions: [
            {
              id: 'q1',
              prompt: 'Q?',
              choices: ['A', 'B', 'C', 'D'],
              correctChoice: 0,
            },
          ],
        },
      });
      expect(await host.next((m) => m['type'] === 'error')).toEqual({
        type: 'error',
        message: 'Choose either a server quiz or a custom quiz.',
      });

      // Host creates a lobby with a custom 1-question quiz.
      host.send({
        type: 'create-lobby',
        quiz: {
          id: 'live-1',
          title: 'Live Integration Quiz',
          questions: [
            {
              id: 'q1',
              prompt: 'What does DNS resolve?',
              choices: ['Names to IPs', 'MACs to ports', 'HTML', 'TLS keys'],
              correctChoice: 0,
            },
          ],
        },
      });
      const created = await host.next((m) => m['type'] === 'lobby-created');
      const code = created['code'];
      expect(typeof code).toBe('string');
      if (typeof code !== 'string') throw new Error('Missing lobby code');

      // Players join with lowercase/padded PIN.
      p1.send({ type: 'join', pin: ` ${code.toLowerCase()} `, name: 'Alice' });
      expect(await p1.next((m) => m['type'] === 'lobby')).toEqual({
        type: 'lobby',
      });
      expect(await host.next((m) => m['type'] === 'lobby-update')).toEqual({
        type: 'lobby-update',
        players: ['Alice'],
      });

      p2.send({ type: 'join', pin: code, name: 'Bob' });
      expect(await p2.next((m) => m['type'] === 'lobby')).toEqual({
        type: 'lobby',
      });
      expect(await host.next((m) => m['type'] === 'lobby-update')).toEqual({
        type: 'lobby-update',
        players: ['Alice', 'Bob'],
      });

      // Start game -> players receive question, host receives host-state.
      host.send({ type: 'start-game' });
      expect(await host.next((m) => m['type'] === 'game-started')).toEqual({
        type: 'game-started',
      });
      const hostQuestion = await host.next(
        (m) => m['type'] === 'host-state' && m['phase'] === 'question',
      );
      expect(hostQuestion['players']).toBe(2);

      const p1Question = await p1.next((m) => m['type'] === 'question');
      const p2Question = await p2.next((m) => m['type'] === 'question');
      expect(p1Question['index']).toBe(0);
      expect(p2Question['index']).toBe(0);

      // Both players answer -> triggers reveal and finished.
      p1.send({ type: 'answer', questionId: 'q1', choice: 0 });
      p2.send({ type: 'answer', questionId: 'q1', choice: 2 });

      const p1Reveal = await p1.next((m) => m['type'] === 'reveal');
      const p2Reveal = await p2.next((m) => m['type'] === 'reveal');
      expect(p1Reveal['correct']).toBe(true);
      expect(p2Reveal['correct']).toBe(false);

      const p1Finished = await p1.next((m) => m['type'] === 'finished');
      const p2Finished = await p2.next((m) => m['type'] === 'finished');
      expect(p1Finished['rank']).toBe(1);
      expect(p2Finished['rank']).toBe(2);

      const hostFinished = await host.next(
        (m) => m['type'] === 'host-state' && m['phase'] === 'finished',
      );
      expect(hostFinished['leaderboard']).toEqual([
        { name: 'Alice', score: p1Finished['score'] },
        { name: 'Bob', score: 0 },
      ]);
    } finally {
      host.close();
      p1.close();
      p2.close();
      await app.stop(true);
    }
  });
});

describe('production server, port config, and host share URLs', () => {
  let assetsDir = '';

  beforeEach(async () => {
    assetsDir = await mkdtemp(join(tmpdir(), 'comet-prod-'));
  });

  afterEach(async () => {
    if (assetsDir) {
      await rm(assetsDir, { recursive: true, force: true });
    }
  });

  it('parses valid ports and rejects invalid PORT values', () => {
    expect(parsePort(undefined)).toBe(3000);
    expect(parsePort('10000')).toBe(10000);
    expect(parsePort('1')).toBe(1);
    expect(parsePort('65535')).toBe(65535);
    expect(() => parsePort('0')).toThrow();
    expect(() => parsePort('65536')).toThrow();
    expect(() => parsePort('abc')).toThrow();
    expect(() => parsePort('')).toThrow();
  });

  it('throws when built UI is missing and serves SPA/assets safely when present', async () => {
    const missingError = await createProductionApp(assetsDir).then(
      () => null,
      (error: unknown) => error,
    );
    expect(missingError).toBeInstanceOf(Error);
    if (missingError instanceof Error) {
      expect(missingError.message).toContain('Missing built UI');
    }

    await mkdir(join(assetsDir, 'assets'), { recursive: true });
    await writeFile(
      join(assetsDir, 'index.html'),
      '<!doctype html><html><body>Comet Quiz</body></html>',
    );
    await writeFile(join(assetsDir, 'assets', 'app.js'), 'console.log("ok");');

    const app = await createProductionApp(assetsDir);

    const health = await app.handle(new Request('http://localhost/api/health'));
    expect(health.status).toBe(200);

    const root = await app.handle(new Request('http://localhost/'));
    expect(root.status).toBe(200);
    expect(root.headers.get('cache-control')).toBe('no-cache');
    expect(await root.text()).toContain('Comet Quiz');

    const spaRoute = await app.handle(new Request('http://localhost/host'));
    expect(spaRoute.status).toBe(200);

    const asset = await app.handle(
      new Request('http://localhost/assets/app.js'),
    );
    expect(asset.status).toBe(200);

    const missingApi = await app.handle(
      new Request('http://localhost/api/missing'),
    );
    expect(missingApi.status).toBe(404);

    const dotFile = await app.handle(
      new Request('http://localhost/quizzes/network-basics.yaml'),
    );
    expect(dotFile.status).toBe(404);

    const encodedDot = await app.handle(new Request('http://localhost/%2eenv'));
    expect(encodedDot.status).toBe(404);
  });

  it('uses deployed origin on public hosts and LAN IP on localhost', () => {
    expect(
      resolveHostShareUrls(
        {
          protocol: 'https:',
          hostname: 'comet-network-quiz.onrender.com',
          port: '',
          origin: 'https://comet-network-quiz.onrender.com',
        },
        ['10.214.0.12'],
      ),
    ).toEqual({
      shareOrigin: 'https://comet-network-quiz.onrender.com',
      joinUrls: ['https://comet-network-quiz.onrender.com/play'],
    });

    expect(
      resolveHostShareUrls(
        {
          protocol: 'http:',
          hostname: 'localhost',
          port: '5173',
          origin: 'http://localhost:5173',
        },
        ['192.168.1.42'],
      ),
    ).toEqual({
      shareOrigin: 'http://192.168.1.42:5173',
      joinUrls: ['http://192.168.1.42:5173/play'],
    });
  });
});
