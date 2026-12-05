import {
  AppShell,
  Container,
  Group,
  Stack,
  Text,
  Image,
  Burger,
} from '@mantine/core';
import { createRootRoute, Outlet } from '@tanstack/react-router';

import { Link } from '../components/Link';
import classes from '../css/Link.module.css';
import cometsLogo from '../assets/comets-logo.svg';
import { useDisclosure } from '@mantine/hooks';

export const Route = createRootRoute({
  component: Layout,
  notFoundComponent: () => <Text>Page not found.</Text>,
});

export function Layout() {
  const [opened, { toggle, close }] = useDisclosure();

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{
        width: 250,
        breakpoint: 'sm',
        collapsed: { desktop: true, mobile: !opened },
      }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" gap={10}>
          <Burger
            opened={opened}
            onClick={toggle}
            hiddenFrom="sm"
            size="sm"
            aria-label="Toggle navigation"
          />
          <Link
            to="/"
            onClick={close}
            underline="never"
            c="var(--mantine-color-text)"
            fw={700}
            size="lg"
            pr={10}
          >
            <Group gap={8} wrap="nowrap">
              <Image src={cometsLogo} alt="" h={36} w="auto" />
              <span>Comet Quiz</span>
            </Group>
          </Link>

          <Group
            component="nav"
            aria-label="Main navigation"
            gap={0}
            h="100%"
            align="stretch"
            visibleFrom="sm"
          >
            <Link to="/host" className={classes['link']} underline="never">
              Host
            </Link>
            <Link to="/play" className={classes['link']} underline="never">
              Play
            </Link>
            <Link to="/quizzes" className={classes['link']} underline="never">
              Quizzes
            </Link>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="md">
        <Stack component="nav" aria-label="Mobile navigation">
          <Link
            to="/host"
            className={classes['mobileLink']}
            underline="never"
            onClick={close}
          >
            Host
          </Link>
          <Link
            to="/play"
            className={classes['mobileLink']}
            underline="never"
            onClick={close}
          >
            Play
          </Link>
          <Link
            to="/quizzes"
            className={classes['mobileLink']}
            underline="never"
            onClick={close}
          >
            Quizzes
          </Link>
        </Stack>
      </AppShell.Navbar>
      <AppShell.Main>
        <Container size="sm" py="md">
          <Outlet />
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
