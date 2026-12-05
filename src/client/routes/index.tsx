import { Stack, Text, Title } from '@mantine/core';
import { createFileRoute } from '@tanstack/react-router';
import { LinkButton } from '../components/Link';

export const Route = createFileRoute('/')({ component: HomePage });

export function HomePage() {
  return (
    <Stack gap="xl">
      <Stack gap="xs">
        <Title order={2}>What is Comet Quiz?</Title>
        <Text c="dimmed">
          Comet Quiz is a quiz app that allows you to host or play games on your
          local network. The host creates a game and shares a game code. Players
          join from their own device by entering the code and their name. Once
          the quiz starts, questions appear on every screen at the same time,
          and players answer in real time. Scores update after each question,
          and everyone sees the results together.
        </Text>
      </Stack>
      <Stack gap="md">
        <Title order={2}>Ready to get started?</Title>

        <LinkButton to="/host" size="lg">
          Host a game
        </LinkButton>
        <LinkButton to="/play" size="lg">
          Join a game
        </LinkButton>
        <LinkButton to="/quizzes" size="lg">
          Create a quiz
        </LinkButton>
      </Stack>
    </Stack>
  );
}
