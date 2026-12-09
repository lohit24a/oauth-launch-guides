// One small set of hand-authored 24px stroke icons. Decorative by default (hidden from assistive technology); pass `title`
// for the rare icon that carries meaning on its own. No icon library.
export type IconName =
  | "route" | "key" | "flask" | "rocket" | "shield" | "shield-check" | "building" | "user" | "clock" | "wrench" | "calendar"
  | "quote" | "external" | "link" | "check" | "minus" | "question" | "chevron" | "file" | "sparkle" | "branch" | "alert" | "arrow" | "search" | "copy";

const PATHS: Record<IconName, string> = {
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h3.5a4.5 4.5 0 0 0 4.5-4.5V11",
  key: "M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm3 1 9-9m-4 4 3 3m-5-1 2 2",
  flask: "M9 3h6m-5 0v6l-5.5 10a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9V3M7.5 14h9",
  rocket: "M12 3c3 2 5 5 5 9l-2 4H9l-2-4c0-4 2-7 5-9ZM9 16l-2 4m8-4 2 4m-5-11h.01",
  shield: "M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z",
  "shield-check": "M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Zm-3 9 2 2 4-4",
  building: "M4 21V5l8-2v18m0-13h8v13M7 8h2m-2 4h2m-2 4h2m6-4h2m-2 4h2M3 21h18",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2",
  wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z",
  calendar: "M4 6h16v14H4zm0 4h16M8 3v4m8-4v4",
  quote: "M7 7h4v5c0 3-1 4-4 5m8-10h4v5c0 3-1 4-4 5",
  external: "M14 4h6v6m0-6-9 9m7 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  check: "m5 12 4 4 10-10",
  minus: "M6 12h12",
  question: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01",
  chevron: "m6 9 6 6 6-6",
  file: "M7 3h7l5 5v13H7zm7 0v5h5",
  sparkle: "M12 4l1.8 4.7L18.5 10.5l-4.7 1.8L12 17l-1.8-4.7L5.5 10.5l4.7-1.8Z",
  branch: "M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 0c0 4-4 5-8 6",
  alert: "M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3",
  copy: "M9 9h11v11H9zM5 15V5a1 1 0 0 1 1-1h10",
};

export function Icon({ name, size = 18, title, className }: { name: IconName; size?: number; title?: string; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true, focusable: false })}>
      <path d={PATHS[name]} />
    </svg>
  );
}
