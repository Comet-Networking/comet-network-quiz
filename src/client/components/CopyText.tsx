import { Button, Group, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';

const COPY_RESET_MS = 1500;

type CopyStatus = 'idle' | 'copied' | 'failed';

// Fallback for non-secure contexts (such as plain HTTP over a LAN IP) where
// navigator.clipboard is unavailable. Preserves the caller's active focus.
function copyWithExecCommand(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.readOnly = true;
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  document.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length); // iOS Safari
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- no replacement over plain HTTP
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand when Clipboard API is unavailable or blocked.
    }
  }

  return copyWithExecCommand(text);
}

export function CopyableText({ text }: { text: string }) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const timeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const clearResetTimer = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearResetTimer();
    };
  }, []);

  const showTimedStatus = (next: Exclude<CopyStatus, 'idle'>) => {
    if (!mountedRef.current) return;
    clearResetTimer();
    setStatus(next);
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null;
      setStatus('idle');
    }, COPY_RESET_MS);
  };

  const handleCopy = () => {
    copyToClipboard(text)
      .then((ok) => {
        showTimedStatus(ok ? 'copied' : 'failed');
      })
      .catch(() => {
        showTimedStatus('failed');
      });
  };

  const label =
    status === 'copied'
      ? 'Copied'
      : status === 'failed'
        ? 'Copy failed'
        : 'Copy';
  const color =
    status === 'copied' ? 'green' : status === 'failed' ? 'red' : 'gray';

  return (
    <Group gap="xs" wrap="wrap" align="center" style={{ maxWidth: '100%' }}>
      <Text ff="monospace" size="sm" style={{ overflowWrap: 'anywhere' }}>
        {text}
      </Text>
      <Button
        type="button"
        size="compact-xs"
        variant="light"
        color={color}
        onClick={handleCopy}
      >
        {label}
      </Button>
    </Group>
  );
}
