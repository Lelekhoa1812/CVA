/** One stroke icon set for the whole app: 24 px grid, 1.7 stroke. */
const paths = {
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  board: "M4 5h16v14H4zM9.5 5v14M15 5v14",
  send: "M4 12l16-8-6 16-3-7-7-1z",
  chart: "M5 19V11M12 19V5M19 19v-6",
  files: "M8 4h7l4 4v9H8zM8 7H5v13h10v-3",
  resume: "M6 3h8l4 4v14H6zM9 12h6M9 16h6M9 8h2",
  letter: "M4 6h16v12H4zM4 7l8 6 8-6",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM5 20a7 7 0 0114 0",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM9 19.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4",
  moon: "M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z",
  exit: "M14 4H6v16h8M10 12h10M17 8l4 4-4 4",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  link: "M14 5h5v5M19 5l-9 9M12 6H5v13h13v-7",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  check: "M5 12.5l4.5 4.5L19 7.5",
  arrow: "M5 12h14M13 6l6 6-6 6",
} as const;
export type IconName = keyof typeof paths;
export default function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
      <path d={paths[name]} />
    </svg>
  );
}
