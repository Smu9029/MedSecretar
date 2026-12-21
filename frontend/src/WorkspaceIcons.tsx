import { forwardRef, type SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };
function icon(name: string, drawing: React.ReactNode) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function WorkspaceIcon(
    { size = 22, strokeWidth = 1.7, ...props },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        {drawing}
      </svg>
    );
  });
  Icon.displayName = name;
  return Icon;
}
export type LucideIcon = ReturnType<typeof icon>;
export const LayoutDashboard = icon(
  "Home",
  <path
    className="workspace-icon-fill"
    d="m4 10 8-6 8 6v9a2 2 0 0 1-2 2h-3v-7H9v7H6a2 2 0 0 1-2-2Z"
  />,
);
export const ArrangeSheets = icon(
  "ArrangeSheets",
  <><rect x="3" y="4" width="7" height="16" rx="1.5" /><rect x="14" y="4" width="7" height="16" rx="1.5" /></>,
);
export const Scissors = icon(
  "Scissors",
  <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8 8l12 12M8 16l12-12" /></>,
);
export const Merge = icon(
  "Merge",
  <path d="M7 20v-4a4 4 0 0 1 4-4h2a4 4 0 0 0 4-4V4m-4 4 4-4 4 4M7 4v4a4 4 0 0 0 4 4" />,
);
export const Users = icon(
  "Patients",
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 21v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3M16 5a3.5 3.5 0 0 1 0 7M18 15a4 4 0 0 1 3 4v2" />
  </>,
);
export const UserRound = icon(
  "Person",
  <>
    <circle cx="12" cy="7.5" r="4" />
    <path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" />
  </>,
);
export const ClipboardList = icon(
  "Visits",
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v5l-3 2" />
  </>,
);
export const FileText = icon(
  "Document",
  <>
    <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM14 3v6h5M9 13h6M9 17h5" />
  </>,
);
export const Files = icon(
  "Documents",
  <>
    <path d="M8 4h9a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M3 16V4a3 3 0 0 1 3-3M10 10h5M10 14h5" />
  </>,
);
export const BookOpen = icon(
  "Library",
  <>
    <rect x="3" y="4" width="4" height="16" rx="1.3" />
    <rect x="9" y="4" width="4" height="16" rx="1.3" />
    <path d="m15.5 5 3-.5L21 19l-3 .5Z" />
  </>,
);
export const Search = icon(
  "Search",
  <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </>,
);
export const Plus = icon("Add", <path d="M12 5v14M5 12h14" />);
export const X = icon("Close", <path d="m6 6 12 12M6 18 18 6" />);
export const ArrowLeft = icon("Back", <path d="M20 12H4m6-6-6 6 6 6" />);
export const ArrowRight = icon("Next", <path d="M4 12h16m-6-6 6 6-6 6" />);
export const ArrowUpRight = icon("Open", <path d="M6 18 18 6M7 6h11v11" />);
export const Minimize2 = icon(
  "Collapse",
  <path d="m4 4 6 6m0-6v6H4m16 10-6-6m0 6v-6h6" />,
);
export const ChevronRight = icon("Chevron", <path d="m9 5 7 7-7 7" />);
export const Check = icon("Check", <path d="m5 12 5 5L20 7" />);
export const CheckCheck = icon(
  "Reviewed",
  <path d="m2 12 4 4L16 6m-6 9 3 3L23 8" />,
);
export const CheckCircle2 = icon(
  "Success",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m7 12 3 3 7-7" />
  </>,
);
export const AlertCircle = icon(
  "Notice",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v6M12 17h.01" />
  </>,
);
export const ShieldCheck = icon(
  "Verified",
  <>
    <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
    <path d="m8 12 3 3 5-6" />
  </>,
);
export const CalendarDays = icon(
  "Calendar",
  <>
    <rect x="3" y="5" width="18" height="16" rx="4" />
    <path d="M7 3v5m10-5v5M3 11h18M8 15h.01m4 0h.01m4 0h.01M8 18h.01m4 0h.01" />
  </>,
);
export const Settings = icon(
  "Settings",
  <>
    <path d="M3 7h18M3 17h18" />
    <circle cx="9" cy="7" r="3" fill="var(--ws-surface,currentColor)" />
    <circle cx="15" cy="17" r="3" fill="var(--ws-surface,currentColor)" />
  </>,
);
export const SlidersHorizontal = Settings;
export const Menu = icon("Menu", <path d="M5 6h14M5 12h14M5 18h14" />);
export const Globe = icon(
  "Language",
  <>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3 12h18" />
  </>,
);
export const Monitor = icon(
  "SystemTheme",
  <>
    <rect x="3" y="3" width="18" height="13" rx="3" />
    <path d="M12 16v5M8 21h8" />
  </>,
);
export const Smartphone = icon(
  "Phone",
  <>
    <rect x="6" y="2" width="12" height="20" rx="4" />
    <path d="M10 5h4m-2 14h.01" />
  </>,
);
export const Sun = icon(
  "LightTheme",
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
  </>,
);
export const Moon = icon(
  "DarkTheme",
  <path d="M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z" />,
);
export const AudioWave = icon(
  "VoiceInput",
  <path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4" />,
);
export const Mic = icon(
  "Microphone",
  <>
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3M9 21h6" />
  </>,
);
export const Square = icon(
  "Stop",
  <rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" />,
);
export const Play = icon(
  "Play",
  <path d="M8 5.5c0-1 .5-1.4 1.3-.9l10 6.3a1.2 1.2 0 0 1 0 2.2l-10 6.3c-.8.5-1.3.1-1.3-.9Z" />,
);
export const Upload = icon(
  "Upload",
  <path d="M12 16V3m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />,
);
export const Download = icon(
  "Download",
  <path d="M12 3v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />,
);
export const Paperclip = icon(
  "Attach",
  <path d="m9 13 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8" />,
);
export const Trash2 = icon(
  "Delete",
  <>
    <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
  </>,
);
export const Pencil = icon(
  "Edit",
  <>
    <path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1ZM14 6l4 4" />
  </>,
);
export const RotateCcw = icon(
  "Reset",
  <>
    <path d="M4 9a8 8 0 1 1 0 7M4 4v5h5" />
  </>,
);
export const LogOut = icon(
  "SignOut",
  <>
    <path d="M10 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h4M10 12h11m-5-5 5 5-5 5" />
  </>,
);
export const Loader2 = icon("Loading", <path d="M21 12a9 9 0 1 1-9-9" />);
export const Activity = icon(
  "Conversation",
  <path d="M3 12h4l3-7 4 14 3-7h4" />,
);
export const ClipboardCheck = icon(
  "Record",
  <>
    <rect x="5" y="5" width="14" height="17" rx="3" />
    <rect x="9" y="2" width="6" height="5" rx="2" />
    <path d="m8 14 3 3 5-6" />
  </>,
);
export const Heart = icon(
  "Favorite",
  <path d="M12 21 4 13C-2 7 7 0 12 7c5-7 14 0 8 6Z" />,
);
export const Copy = icon(
  "Copy",
  <>
    <rect x="8" y="8" width="13" height="13" rx="3" />
    <path d="M16 4H6a3 3 0 0 0-3 3v9" />
  </>,
);
export const Database = icon(
  "Storage",
  <>
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0" />
  </>,
);
export const Eye = icon(
  "Show",
  <>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </>,
);
export const EyeOff = icon(
  "Hide",
  <>
    <path d="m3 3 18 18M9 5a11 11 0 0 1 3 0c6 0 10 7 10 7a16 16 0 0 1-3 4M6 6a18 18 0 0 0-4 6s4 7 10 7c2 0 4-1 5-2M10 10a3 3 0 0 0 4 4" />
  </>,
);
export const KeyAsterisk = icon(
  "KeyAsterisk",
  <>
    <g transform="translate(0 6) scale(0.75)">
      <path d="M10.6 12.9a5.5 5.5 0 1 1 2.9-2.9l6.8 6.8a2 2 0 0 1 .6 1.4V21H17v-3h-3v-3l-3.4-2.1Z" />
      <circle cx="8.2" cy="7.8" r="0.9" />
    </g>
    <path d="M0-4v8m-3.5-6 7 4m-7 0 7-4" transform="translate(19 5) scale(0.75)" />
  </>,
);
export const LockKeyhole = icon(
  "Lock",
  <>
    <rect x="4" y="10" width="16" height="12" rx="3" />
    <path d="M8 10V6a4 4 0 0 1 8 0v4M12 15v3" />
  </>,
);
export const Palette = icon(
  "Appearance",
  <>
    <path d="M12 3a9 9 0 1 0 0 18h1.2a2.3 2.3 0 0 0 1.7-3.8 1.3 1.3 0 0 1 1-2.2H18a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z" />
    <circle cx="7.2" cy="10" r="1" fill="currentColor" stroke="none" />
    <circle cx="10.5" cy="6.9" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="7.4" r="1" fill="currentColor" stroke="none" />
    <circle cx="17.5" cy="11" r="1" fill="currentColor" stroke="none" />
  </>,
);
export const Printer = icon(
  "Print",
  <>
    <path d="M7 8V3h10v5M6 17H3V9h18v8h-3" />
    <rect x="7" y="14" width="10" height="7" rx="1.5" />
    <path d="M17 11h.01" />
  </>,
);

export const Archive = icon(
  "Archive",
  <>
    <rect x="3" y="3" width="18" height="5" rx="1.5" />
    <path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4" />
  </>,
);

export const MoreHorizontal = icon(
  "MoreHorizontal",
  <>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </>,
);
