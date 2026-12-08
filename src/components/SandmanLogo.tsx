export function SandmanLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Clean square containment frame with monochrome gray sand dunes and grains */}
      <rect
        x="3"
        y="4"
        width="26"
        height="24"
        rx="4"
        className="fill-zinc-500/10 stroke-zinc-500 dark:stroke-zinc-400"
        strokeWidth="1.9"
      />
      <path
        d="M4.5 21C9.2 17.4 13.6 18 17.6 20.1C21.2 22 24.4 20.6 27.5 18.6V25.2C27.5 26.3 26.6 27.2 25.5 27.2H6.5C5.4 27.2 4.5 26.3 4.5 25.2V21Z"
        className="fill-zinc-500/80 dark:fill-zinc-400/75"
      />
      <path
        d="M5 23.5C9.5 21 14 21.5 18 23C21.5 24.2 24.5 23.1 27 21.8"
        className="stroke-zinc-200 dark:stroke-zinc-200"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <circle cx="11" cy="12" r="1.25" className="fill-zinc-400" />
      <circle cx="16" cy="9.8" r="1.05" className="fill-zinc-300" />
      <circle cx="20.5" cy="13.2" r="1.2" className="fill-zinc-500 dark:fill-zinc-400" />
      <circle cx="15.5" cy="14.6" r="0.95" className="fill-zinc-400" />
    </svg>
  );
}
