import {
  Badge,
  Button,
  Group,
  List,
  Paper,
  Progress,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useEffect, useState } from 'react';

import type { HostState, LeaderboardEntry } from '../hostState';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

// Seconds left until endsAt (a server timestamp in ms), refreshed 4x a second.
function Countdown({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, []);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <Badge size="xl" tt="none" color={seconds <= 5 ? 'red' : 'blue'}>
      {seconds}s
    </Badge>
  );
}

// Ranked list of players. The server already sorts it (score high-to-low, then name).
function Leaderboard({ entries }: { entries: LeaderboardEntry[] }) {
  if (entries.length === 0) return <Text c="dimmed">No players.</Text>;
  return (
    <List type="ordered" spacing="xs">
      {entries.map((entry) => (
        <List.Item key={entry.name}>
          <Group gap="xs">
            <Text fw={500}>{entry.name}</Text>
            <Text c="dimmed">{entry.score} pts</Text>
            {entry.streak > 0 && (
              <Badge size="sm" variant="light">
                {entry.streak} streak
              </Badge>
            )}
          </Group>
        </List.Item>
      ))}
    </List>
  );
}

// Main host screen. It is a pure display: whatever `state` says is what it draws.
// `onEnd` is the button action, supplied by host.tsx (it sends 'end-game').
export function HostDashboard({
  state,
  onEnd,
}: {
  state: HostState;
  onEnd: () => void;
}) {
  if (state.phase === 'finished') {
    return (
      <Stack>
        <Title order={3}>Final standings</Title>
        <Leaderboard entries={state.leaderboard} />
        <Button w="fit-content" onClick={onEnd}>
          Host another quiz
        </Button>
      </Stack>
    );
  }
  // Width of the "answered" progress bar, 0-100. Only the question phase has these fields.
  const answeredPercent =
    state.phase === 'question' && state.players > 0
      ? (state.answered / state.players) * 100
      : 0;
  // Total answers across all four choices (reveal phase only).
  // reduce sums the array, like a Java stream's sum().
  const totalPicks =
    state.phase === 'reveal' ? state.counts.reduce((a, b) => a + b, 0) : 0;

  return (
    <Stack>
      <Group justify="space-between">
        <Text c="dimmed">
          Question {state.index + 1} of {state.total}
        </Text>
        {state.phase === 'question' && <Countdown endsAt={state.endsAt} />}
        {state.phase === 'reveal' && <Badge size="xl">Results</Badge>}
      </Group>

      <Title order={3}>{state.prompt}</Title>

      <Stack gap="xs">
        {state.choices.map((choice, i) => {
          const isCorrect =
            state.phase === 'reveal' && i === state.correctChoice;
          const count = state.phase === 'reveal' ? (state.counts[i] ?? 0) : 0;
          return (
            <Paper key={LETTERS[i]} withBorder p="xs">
              <Group justify="space-between">
                <Text
                  fw={isCorrect ? 700 : 400}
                  c={isCorrect ? 'green' : 'inherit'}
                >
                  {LETTERS[i]}. {choice}
                  {isCorrect ? ' ✓' : ''}
                </Text>
                {state.phase === 'reveal' && (
                  <Text>
                    {count} {count === 1 ? 'player' : 'players'}
                  </Text>
                )}
              </Group>
              {state.phase === 'reveal' && (
                <Progress
                  mt={4}
                  value={totalPicks > 0 ? (count / totalPicks) * 100 : 0}
                  color={isCorrect ? 'green' : 'gray'}
                />
              )}
            </Paper>
          );
        })}
      </Stack>
      {/* Standings after each question. */}
      {state.phase === 'question' && (
        <Stack gap={4}>
          <Text>
            Answered {state.answered} of {state.players}
          </Text>
          <Progress value={answeredPercent} />
        </Stack>
      )}

      {state.phase === 'reveal' && (
        <Stack gap="xs">
          <Title order={4}>Leaderboard</Title>
          <Leaderboard entries={state.leaderboard} />
        </Stack>
      )}

      <Button w="fit-content" variant="default" onClick={onEnd}>
        End game
      </Button>
    </Stack>
  );
}
