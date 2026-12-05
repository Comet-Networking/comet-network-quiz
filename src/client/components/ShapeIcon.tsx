const DEFAULT_SIZE = 24;

const shapes = [
  <polygon points="16,3 30,29 2,29" />, // ▲
  <polygon points="16,2 30,16 16,30 2,16" />, // ◆
  <circle cx="16" cy="16" r="13" />, // ●
  <rect x="3" y="3" width="26" height="26" />, // ■
];

export function ShapeIcon({
  index,
  size = DEFAULT_SIZE,
}: {
  index: number;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
    >
      {shapes[index]}
    </svg>
  );
}
