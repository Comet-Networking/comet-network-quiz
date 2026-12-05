import { Badge, CopyButton, Group, Text, UnstyledButton } from '@mantine/core';

export function CopyableText({ text }: { text: string }) {
  return (
    <CopyButton value={text} timeout={1500}>
      {({ copied, copy }) => (
        <UnstyledButton
          type="button"
          onClick={copy}
          style={{ maxWidth: '100%', textAlign: 'left' }}
        >
          <Group gap="xs" wrap="wrap">
            <Text ff="monospace" size="sm" style={{ overflowWrap: 'anywhere' }}>
              {text}
            </Text>
            <Badge size="sm" variant="light" color={copied ? 'green' : 'gray'}>
              {copied ? 'Copied' : 'Copy'}
            </Badge>
          </Group>
        </UnstyledButton>
      )}
    </CopyButton>
  );
}
