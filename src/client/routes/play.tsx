import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Center,
  Group,
  Loader,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { createFileRoute } from '@tanstack/react-router';
import { createGameTransport } from '../gameTransport';
import { ShapeIcon } from '../components/ShapeIcon';

export interface PlayerQuestion {
  id: string;
  prompt: string;
  choices: [string, string, string, string];
}

//structure for host to client messages
export type ServerMessage =
  | { type: 'lobby' }
  | { type: 'error'; message: string }
  | {
      type: 'question';
      index: number;
      total: number;
      question: PlayerQuestion;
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
  | { type: 'finished'; score: number; rank: number; players: number };

//structure for client to host message
export type ClientMessage =
  | { type: 'join'; pin: string; name: string }
  | { type: 'answer'; questionId: string; choice: number };

export interface Transport {
  send(msg: ClientMessage): void;
  subscribe(listener: (msg: ServerMessage) => void): () => void;
  close(): void;
}

//structure for different message types (same as server messages, but remove the type field)
type QuestionMsg = Extract<ServerMessage, { type: 'question' }>;
type RevealMsg = Extract<ServerMessage, { type: 'reveal' }>;
type FinishedMsg = Extract<ServerMessage, { type: 'finished' }>;

//structure for data used (different for each screen)
type View =
  | { name: 'join'; joining?: boolean; error?: string | undefined }
  | { name: 'lobby'; pin: string; playerName: string }
  | ({ name: 'question'; answer: number | null } & Omit<QuestionMsg, 'type'>)
  | ({ name: 'reveal'; question: PlayerQuestion } & Omit<RevealMsg, 'type'>)
  | ({ name: 'finished' } & Omit<FinishedMsg, 'type'>);

//variables for the choice buttons
const COLORS = ['red', 'blue', 'yellow', 'green'] as const;

export const Route = createFileRoute('/play')({
  validateSearch: (search: Record<string, unknown>): { pin?: string } =>
    typeof search['pin'] === 'string' ? { pin: search['pin'] } : {},
  component: PlayRoute,
});

function PlayRoute() {
  const { pin } = Route.useSearch();
  const navigate = Route.useNavigate();
  // useState keeps one transport for the lifetime of the page.
  // Creating it inline would make a new one on every render.
  const [transport] = useState(createGameTransport);

  const clearPinParam = () => {
    if (pin !== undefined) {
      void navigate({ search: {}, replace: true }).catch(() => {
        // Ignore navigation errors when clearing stale query params.
      });
    }
  };

  return (
    <PlayerView
      transport={transport}
      initialPin={pin}
      onLeave={clearPinParam}
    />
  );
}

//controller function (manages which screen is displayed)
export function PlayerView({
  transport,
  initialPin,
  onLeave,
}: {
  transport: Transport;
  initialPin?: string | undefined;
  onLeave?: () => void;
}) {
  //stores the data being used for a given screen
  const [view, setView] = useState<View>({ name: 'join' });
  const [pin, setPin] = useState(initialPin ?? '');
  const [name, setName] = useState('');
  const pendingJoinRef = useRef<{ pin: string; name: string } | null>(null);
  const [prevInitialPin, setPrevInitialPin] = useState(initialPin);

  if (initialPin !== prevInitialPin) {
    setPrevInitialPin(initialPin);
    if (initialPin !== undefined) {
      setPin(initialPin);
    }
  }

  //register listeners to change the screen based on the server messages
  useEffect(
    () =>
      transport.subscribe((msg) => {
        const joined = msg.type === 'lobby' ? pendingJoinRef.current : null;
        if (
          msg.type === 'lobby' ||
          msg.type === 'error' ||
          msg.type === 'question'
        ) {
          pendingJoinRef.current = null;
        }
        setView((prev) => {
          switch (msg.type) {
            case 'lobby':
              return prev.name === 'lobby'
                ? prev
                : {
                    name: 'lobby',
                    pin: joined ? joined.pin.toUpperCase() : '',
                    playerName: joined?.name ?? '',
                  };
            case 'error':
              return { name: 'join', error: msg.message };
            case 'question': {
              const { index, total, question, endsAt, durationMs } = msg;
              return {
                name: 'question',
                answer: null,
                index,
                total,
                question,
                endsAt,
                durationMs,
              };
            }
            case 'reveal': {
              if (prev.name !== 'question') return prev;
              const {
                correctChoice,
                yourChoice,
                correct,
                pointsEarned,
                streak,
                streakBonus,
                score,
              } = msg;
              return {
                name: 'reveal',
                question: prev.question,
                correctChoice,
                yourChoice,
                correct,
                pointsEarned,
                streak,
                streakBonus,
                score,
              };
            }
            case 'finished': {
              const { score, rank, players } = msg;
              return { name: 'finished', score, rank, players };
            }
          }
        });
      }),
    [transport],
  );

  //function that runs when the user joins a lobby
  const join = (rawPin: string, rawName: string) => {
    const trimmedPin = rawPin.trim();
    const trimmedName = rawName.trim();
    if (!trimmedPin || !trimmedName) return;
    pendingJoinRef.current = { pin: trimmedPin, name: trimmedName };
    setView({ name: 'join', joining: true });
    transport.send({ type: 'join', pin: trimmedPin, name: trimmedName });
  };

  //function that runs after the user answers a question (before the timer runs out)
  const answer = (choice: number) => {
    //exit early if the player is not on the question screen or if they already answered
    if (
      view.name !== 'question' ||
      view.answer !== null ||
      Date.now() >= view.endsAt
    )
      return;
    //send a msg to the server and change the screen
    transport.send({ type: 'answer', questionId: view.question.id, choice });
    setView({ ...view, answer: choice });
  };

  //function to leave the current lobby or finished game
  const leaveGame = () => {
    pendingJoinRef.current = null;
    transport.close();
    setPin('');
    onLeave?.();
    setView({ name: 'join' });
  };

  //change the screen based on the view useState
  switch (view.name) {
    case 'join':
      return (
        <JoinScreen
          pin={pin}
          name={name}
          onPinChange={setPin}
          onNameChange={setName}
          joining={Boolean(view.joining)}
          error={view.error}
          onJoin={join}
        />
      );
    case 'lobby':
      return (
        <LobbyScreen
          pin={view.pin}
          playerName={view.playerName}
          onLeave={leaveGame}
        />
      );
    case 'question':
      return <QuestionScreen view={view} onAnswer={answer} />;
    case 'reveal':
      return <RevealScreen view={view} />;
    case 'finished':
      return <FinishedScreen view={view} onLeave={leaveGame} />;
  }
}

function JoinScreen({
  pin,
  name,
  onPinChange,
  onNameChange,
  joining,
  error,
  onJoin,
}: {
  pin: string;
  name: string;
  onPinChange: (value: string) => void;
  onNameChange: (value: string) => void;
  joining: boolean;
  error?: string | undefined;
  onJoin: (pin: string, name: string) => void;
}) {
  const ready = pin.trim().length > 0 && name.trim().length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !joining) {
          onJoin(pin, name);
        }
      }}
    >
      <Stack gap="md">
        <Title order={2} ta="center">
          Join a quiz
        </Title>
        <TextInput
          label="Game PIN"
          autoCapitalize="characters"
          size="md"
          value={pin}
          disabled={joining}
          onChange={(e) => {
            onPinChange(e.currentTarget.value);
          }}
          error={error}
        />
        <TextInput
          label="Your name"
          size="md"
          maxLength={20}
          value={name}
          disabled={joining}
          onChange={(e) => {
            onNameChange(e.currentTarget.value);
          }}
        />
        <Button
          type="submit"
          size="lg"
          loading={joining}
          disabled={!ready || joining}
        >
          Join game
        </Button>
      </Stack>
    </form>
  );
}

function LobbyScreen({
  pin,
  playerName,
  onLeave,
}: {
  pin: string;
  playerName: string;
  onLeave: () => void;
}) {
  return (
    <Center>
      <Paper withBorder p="xl" radius="md" w="100%" maw={420}>
        <Stack align="center" gap="md">
          <Loader />
          {pin && (
            <Badge size="lg" variant="light">
              PIN: {pin}
            </Badge>
          )}
          <Title order={2} ta="center">
            {playerName ? `You're in, ${playerName}` : "You're in"}
          </Title>
          <Text c="dimmed" ta="center">
            Waiting for the host to start the game.
          </Text>
          <Button variant="default" onClick={onLeave}>
            Leave lobby
          </Button>
        </Stack>
      </Paper>
    </Center>
  );
}

//keep track of the time remaining per question
function useRemaining(endsAt: number, durationMs: number) {
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, endsAt - Date.now()),
  );

  useEffect(() => {
    const tick = () => {
      setRemainingMs(Math.max(0, endsAt - Date.now()));
    };
    tick();
    const id = setInterval(tick, 100);
    return () => {
      clearInterval(id);
    };
  }, [endsAt, durationMs]);

  const pct =
    durationMs > 0 ? Math.min(100, (remainingMs / durationMs) * 100) : 0;

  return {
    pct,
    seconds: Math.ceil(remainingMs / 1000),
  };
}

function QuestionScreen({
  view,
  onAnswer,
}: {
  view: Extract<View, { name: 'question' }>;
  onAnswer: (choice: number) => void;
}) {
  //keep track of time remaining
  const { pct, seconds } = useRemaining(view.endsAt, view.durationMs);
  //variable to stop the player from answering if they already answered or the time is up
  const locked = view.answer !== null || pct <= 0;

  return (
    <Stack gap="md">
      <Progress
        value={pct}
        size="md"
        radius="md"
        color={pct > 25 ? 'blue' : 'red'}
      />
      <Stack justify="center" py="sm" gap="xs">
        <Text
          fw={600}
          ta="center"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          Time left: {seconds}s
        </Text>
        <Text c="dimmed" ta="center" size="sm">
          Question {view.index + 1} of {view.total}
        </Text>
        <Title order={2} ta="center" maw={640} mx="auto">
          {view.question.prompt}
        </Title>
        {view.answer !== null && (
          <Text ta="center" c="dimmed">
            Answer locked in. Waiting for everyone else.
          </Text>
        )}
      </Stack>

      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
        {view.question.choices.map((choice, i) => {
          const picked = view.answer === i;
          return (
            <Button
              key={i}
              color={COLORS[i] ?? 'gray'}
              autoContrast
              mih={{ base: 72, xs: 120 }}
              h="auto"
              py="sm"
              radius="md"
              justify="flex-start"
              disabled={locked && !picked}
              variant={picked || !locked ? 'filled' : 'light'}
              onClick={() => {
                onAnswer(i);
              }}
              leftSection={<ShapeIcon index={i} />}
              styles={{
                root: { minWidth: 0 },
                inner: { minWidth: 0, width: '100%' },
                section: { flexShrink: 0 },
                label: {
                  minWidth: 0,
                  whiteSpace: 'normal',
                  overflowWrap: 'break-word',
                  textAlign: 'left',
                  lineHeight: 1.25,
                  fontSize: 'var(--mantine-font-size-lg)',
                },
              }}
            >
              {choice}
            </Button>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}

function RevealScreen({ view }: { view: Extract<View, { name: 'reveal' }> }) {
  const timedOut = view.yourChoice === null;
  const headline = view.correct
    ? 'Correct'
    : timedOut
      ? "Time's up"
      : 'Incorrect';

  return (
    <Paper p="xl" radius="md" bg={view.correct ? 'green.7' : 'red.7'} c="white">
      <Stack align="center" gap="md" maw={480} mx="auto">
        <Title order={1}>{headline}</Title>
        {view.correct ? (
          <Stack align="center" gap={4}>
            <Text size="xl">+{view.pointsEarned} base points</Text>
            {view.streakBonus > 0 && (
              <Text>Streak bonus: +{view.streakBonus} points</Text>
            )}
          </Stack>
        ) : (
          <Paper p="md" radius="md" w="100%" c="dark">
            <Text size="sm" c="dimmed">
              Correct answer
            </Text>
            <Group gap="xs" wrap="nowrap" mt={4}>
              <ShapeIcon index={view.correctChoice} size={18} />
              <Text size="lg" fw={600}>
                {view.question.choices[view.correctChoice]}
              </Text>
            </Group>
          </Paper>
        )}
        <Text>Correct answer streak: {view.streak}</Text>
        <Text>Total score: {view.score}</Text>
      </Stack>
    </Paper>
  );
}

function FinishedScreen({
  view,
  onLeave,
}: {
  view: Extract<View, { name: 'finished' }>;
  onLeave: () => void;
}) {
  return (
    <Center>
      <Paper withBorder p="xl" radius="md" w="100%" maw={420}>
        <Stack align="center" gap="sm">
          <Title order={1}>Game over</Title>
          <Text size="xl" ta="center">
            You finished {ordinal(view.rank)} of {view.players}
          </Text>
          <Text c="dimmed">Final score: {view.score}</Text>
          <Button size="lg" mt="sm" onClick={onLeave}>
            Join another game
          </Button>
        </Stack>
      </Paper>
    </Center>
  );
}

//used for the position of the player in the results screen
function ordinal(n: number) {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${String(n)}th`;
  switch (n % 10) {
    case 1:
      return `${String(n)}st`;
    case 2:
      return `${String(n)}nd`;
    case 3:
      return `${String(n)}rd`;
    default:
      return `${String(n)}th`;
  }
}
