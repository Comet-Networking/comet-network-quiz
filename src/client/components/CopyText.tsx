import { useState } from 'react';
import { Text, UnstyledButton } from '@mantine/core';

//function that runs when the copy text is clicked
async function copyToClipboard(text: string): Promise<void> {
  //if the window is secured (i.e. if accessed through localhost)
  if (window.isSecureContext) {
    //write to the clipboard and return
    await navigator.clipboard.writeText(text);
    return;
  }

  // Fallback for insecure contexts (http over LAN, etc.)
  //create a temp text area with the copied text
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);

  //select and copy the text
  ta.select();
  ta.setSelectionRange(0, text.length); // iOS Safari
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- no replacement over plain HTTP
  const ok = document.execCommand('copy');

  //delete the text area
  document.body.removeChild(ta);
  if (!ok) throw new Error('Copy failed');
}

export function CopyableText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <UnstyledButton
      onClick={() => {
        copyToClipboard(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => {
              setCopied(false);
            }, 1500);
          })
          .catch((e: unknown) => {
            console.error('Copy failed', e);
          });
      }}
      style={{ maxWidth: '100%', textAlign: 'left' }}
    >
      <Text style={{ overflowWrap: 'anywhere' }}>
        {copied ? 'Copied!' : text}
      </Text>
    </UnstyledButton>
  );
}
