export function SandboxCubeIcon({
  color = '#71717A',
  disabled = false,
  className = 'w-4 h-4',
}: {
  color?: string;
  disabled?: boolean;
  className?: string;
}) {
  const stroke = disabled ? '#64748B' : color;
  const fill = disabled ? 'rgba(100,116,139,0.18)' : `${color}2E`;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Open Sandboxie-style isometric box */}
      <path
        d="M12 3.5L20 7.5V16.5L12 20.5L4 16.5V7.5L12 3.5Z"
        fill={fill}
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M4 7.5L12 11.5L20 7.5M12 11.5V20.5"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Open box flaps */}
      <path
        d="M4 7.5L2 5.5L10 2L12 3.5M20 7.5L22 5.5L14 2L12 3.5"
        stroke={stroke}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
