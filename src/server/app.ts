import { Elysia, t } from 'elysia';
import { GameManager } from './game';
import { lanAddresses } from './network';
import {
  deleteQuiz,
  listQuizzes,
  loadQuiz,
  QuizError,
  saveQuiz,
  updateQuiz,
} from './quizzes';

// Fail closed: quiz reads with answer keys and all writes stay disabled until
// QUIZ_ADMIN_KEY is configured on the server.
function canEditQuiz(request: Request): boolean {
  const key = process.env['QUIZ_ADMIN_KEY'];
  return Boolean(key) && request.headers.get('x-quiz-admin-key') === key;
}

// Reject unexpected fields on all WebSocket payloads at the protocol boundary.
const strict = { additionalProperties: false } as const;
const Id = t.String({ minLength: 1, maxLength: 64 });

const Pong = t.Object({ type: t.Literal('pong'), requestId: Id }, strict);
const Choice = t.String({ minLength: 1 });
const Choices = t.Tuple([Choice, Choice, Choice, Choice]);
const LeaderboardEntry = t.Object(
  { name: t.String(), score: t.Integer(), streak: t.Integer() },
  strict,
);
const HostState = t.Union([
  t.Object(
    {
      type: t.Literal('host-state'),
      phase: t.Literal('question'),
      index: t.Integer(),
      total: t.Integer(),
      prompt: t.String(),
      choices: Choices,
      endsAt: t.Number(),
      durationMs: t.Number(),
      answered: t.Integer(),
      players: t.Integer(),
    },
    strict,
  ),
  t.Object(
    {
      type: t.Literal('host-state'),
      phase: t.Literal('reveal'),
      index: t.Integer(),
      total: t.Integer(),
      prompt: t.String(),
      choices: Choices,
      correctChoice: t.Integer({ minimum: 0, maximum: 3 }),
      counts: t.Tuple([t.Integer(), t.Integer(), t.Integer(), t.Integer()]),
      leaderboard: t.Array(LeaderboardEntry),
    },
    strict,
  ),
  t.Object(
    {
      type: t.Literal('host-state'),
      phase: t.Literal('finished'),
      leaderboard: t.Array(LeaderboardEntry),
    },
    strict,
  ),
]);

const Question = t.Object(
  {
    id: Id,
    prompt: t.String({ minLength: 1 }),
    choices: t.Tuple([Choice, Choice, Choice, Choice]),
    correctChoice: t.Integer({ minimum: 0, maximum: 3 }),
  },
  strict,
);
const HostedQuiz = t.Object(
  {
    id: Id,
    title: t.String({ minLength: 1, maxLength: 100 }),
    questions: t.Array(Question, { minItems: 1 }),
  },
  strict,
);

function createApi() {
  const game = new GameManager();
  return new Elysia()
    .onError(({ error, set }) => {
      if (error instanceof QuizError) {
        set.status = error.status;
        return { error: error.message };
      }
      return undefined;
    })
    .get('/health', () => ({ status: 'ok' as const }))
    .get('/info', () => ({ addresses: lanAddresses() }))
    .get('/quizzes', async () => ({ quizzes: await listQuizzes() }))
    .get('/quizzes/:id/info', async ({ params }) => {
      const quiz = await loadQuiz(params.id);

      return {
        id: quiz.id,
        title: quiz.title,
        questionCount: quiz.questions.length,
      };
    })
    .get('/quizzes/:id', async ({ request, params, set }) => {
      if (!canEditQuiz(request)) {
        set.status = 403;
        return { error: 'Not authorized' };
      }

      return await loadQuiz(params.id);
    })
    .post(
      '/quizzes',
      async ({ request, body, set }) => {
        if (!canEditQuiz(request)) {
          set.status = 403;
          return { error: 'Not authorized' };
        }

        await saveQuiz(body);
        return { success: true };
      },
      {
        // Accepted as unknown here; Ajv validates against quiz.schema.yaml in quizzes.ts.
        body: t.Unknown(),
      },
    )
    .put(
      '/quizzes/:id',
      async ({ request, params, body, set }) => {
        if (!canEditQuiz(request)) {
          set.status = 403;
          return { error: 'Not authorized' };
        }

        await updateQuiz(params.id, body);
        return { success: true };
      },
      {
        body: t.Unknown(),
      },
    )
    .delete('/quizzes/:id', async ({ request, params, set }) => {
      if (!canEditQuiz(request)) {
        set.status = 403;
        return { error: 'Not authorized' };
      }

      await deleteQuiz(params.id);
      return { success: true };
    })
    .ws('/ws', {
      // Inbound client -> server JSON frames (discriminated by `type`).
      // `create-lobby` accepts either a server `quizId` or an inline custom `quiz`, not both.
      body: t.Union([
        t.Object({ type: t.Literal('ping'), requestId: Id }, strict),
        t.Object(
          {
            type: t.Literal('create-lobby'),
            quiz: t.Optional(HostedQuiz),
            quizId: t.Optional(Id),
            questionTimeLimitSeconds: t.Optional(
              t.Union([
                t.Literal(10),
                t.Literal(15),
                t.Literal(20),
                t.Literal(30),
              ]),
            ),
            shuffleQuestions: t.Optional(t.Boolean()),
          },
          strict,
        ),
        t.Object(
          {
            type: t.Literal('kick-player'),
            playerId: Id,
          },
          strict,
        ),
        t.Object({ type: t.Literal('start-game') }, strict),
        t.Object({ type: t.Literal('end-game') }, strict),
        t.Object(
          {
            type: t.Literal('join'),
            pin: t.String({ minLength: 1, maxLength: 16 }),
            name: t.String({ minLength: 1, maxLength: 32 }),
          },
          strict,
        ),
        t.Object(
          {
            type: t.Literal('answer'),
            questionId: Id,
            choice: t.Integer({ minimum: 0, maximum: 3 }),
          },
          strict,
        ),
      ]),
      // Outbound server -> client JSON frames (mirrors `GameEvent` in gameTypes.ts).
      response: t.Union([
        Pong,
        HostState,
        t.Object({ type: t.Literal('game-ended') }, strict),
        t.Object(
          {
            type: t.Literal('lobby-created'),
            code: t.String(),
            quizId: t.Optional(Id),
            quizTitle: t.Optional(t.String()),
          },
          strict,
        ),
        t.Object({ type: t.Literal('lobby') }, strict),
        t.Object({ type: t.Literal('error'), message: t.String() }, strict),
        t.Object(
          {
            type: t.Literal('lobby-update'),
            players: t.Array(t.Object({ id: Id, name: t.String() }, strict)),
          },
          strict,
        ),
        t.Object({ type: t.Literal('game-started') }, strict),
        t.Object(
          {
            type: t.Literal('question'),
            index: t.Integer(),
            total: t.Integer(),
            question: t.Object(
              {
                id: Id,
                prompt: t.String(),
                choices: t.Tuple([Choice, Choice, Choice, Choice]),
              },
              strict,
            ),
            endsAt: t.Number(),
            durationMs: t.Number(),
          },
          strict,
        ),
        t.Object(
          {
            type: t.Literal('reveal'),
            correctChoice: t.Integer({ minimum: 0, maximum: 3 }),
            yourChoice: t.Union([
              t.Integer({ minimum: 0, maximum: 3 }),
              t.Null(),
            ]),
            correct: t.Boolean(),
            pointsEarned: t.Integer(),
            streak: t.Integer(),
            streakBonus: t.Integer(),
            score: t.Integer(),
          },
          strict,
        ),
        t.Object(
          {
            type: t.Literal('finished'),
            score: t.Integer(),
            rank: t.Integer(),
            players: t.Integer(),
          },
          strict,
        ),
      ]),

      open(socket) {
        game.connect(socket.id, (message) => socket.send(message));
      },
      close(socket) {
        game.disconnect(socket.id);
      },
      async message(socket, message) {
        if (message.type === 'ping') {
          socket.send({ type: 'pong', requestId: message.requestId });
          return;
        }
        if (message.type === 'create-lobby') {
          if (message.quiz && message.quizId) {
            socket.send({
              type: 'error',
              message: 'Choose either a server quiz or a custom quiz.',
            });
            return;
          }
          let quiz = message.quiz;
          if (message.quizId) {
            try {
              const loaded = await loadQuiz(message.quizId);
              quiz = { ...loaded, id: message.quizId };
            } catch (error) {
              // Bail if the socket closed while reading the quiz file from disk.
              if (!game.isConnected(socket.id)) return;
              socket.send({
                type: 'error',
                message:
                  error instanceof QuizError
                    ? error.message
                    : 'Could not load quiz.',
              });
              return;
            }
            if (!game.isConnected(socket.id)) return;
          }
          const lobby = game.create(socket.id, quiz, {
            questionTimeLimitSeconds: message.questionTimeLimitSeconds,
            shuffleQuestions: message.shuffleQuestions,
          });
          if (!lobby) return;
          socket.send({
            type: 'lobby-created',
            code: lobby.code,
            ...(lobby.quizId && lobby.quizTitle
              ? { quizId: lobby.quizId, quizTitle: lobby.quizTitle }
              : {}),
          });
          return;
        }
        if (message.type === 'start-game') {
          game.start(socket.id);
          return;
        }
        if (message.type === 'kick-player') {
          game.kickPlayer(socket.id, message.playerId);
          return;
        }
        if (message.type === 'end-game') {
          game.endGame(socket.id);
          return;
        }
        if (message.type === 'join') {
          game.join(
            socket.id,
            message.pin.trim().toUpperCase(),
            message.name.trim(),
          );
          return;
        }
        game.answer(socket.id, message.questionId, message.choice);
      },
    });
}

// Factory with no listener or shared state: production wraps this app and Eden derives types from it.
export function createApp() {
  // 1 MiB cap bounds inline browser-saved quizzes sent in `create-lobby` (matched in host.tsx).
  const app = new Elysia({ websocket: { maxPayloadLength: 1048576 } });
  return app.group('/api', (api) => api.use(createApi()));
}

export type App = ReturnType<typeof createApp>;
