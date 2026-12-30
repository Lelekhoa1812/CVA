"use client";

import { isSignedOutPage } from "@/lib/signed-out-pages";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "@/components/app/Icon";
import { useNewJobCount } from "@/components/search/useNewJobCount";
import { useTheme } from "@/contexts/ThemeContext";
import { buildApiUrl } from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import { cn } from "@/lib/utils";

const groups: Array<{ label: string; links: Array<{ href: string; label: string; icon: IconName }> }> = [
  { label: "", links: [{ href: "/", label: "Home", icon: "home" }] },
  {
    label: "Jobs",
    links: [
      { href: "/search", label: "Find jobs", icon: "search" },
      { href: "/jobs", label: "My jobs", icon: "board" },
      { href: "/auto-apply", label: "Auto Apply", icon: "send" },
    ],
  },
  {
    label: "Documents",
    links: [
      { href: "/documents", label: "Documents", icon: "files" },
      { href: "/resume", label: "Resume Lab", icon: "resume" },
      { href: "/generate", label: "Cover letter", icon: "letter" },
    ],
  },
  {
    label: "You",
    links: [
      { href: "/profile", label: "Profile", icon: "person" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

function Brand() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5 px-2" aria-label="CV Assistant home">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Icon name="resume" className="h-[1.1rem] w-[1.1rem]" /></span>
      <span className="text-lg font-semibold text-foreground">CV Assistant</span>
    </Link>
  );
}

function NavLinks({ newJobs, onNavigate }: { newJobs: number; onNavigate?: () => void }) {
  const pathname = usePathname() || "/";
  return (
    <div className="space-y-5">
      {groups.map((group, index) => (
        <div key={index}>
          {group.label ? <p className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">{group.label}</p> : null}
          <ul className="space-y-0.5">
            {group.links.map((link) => {
              const active = link.href === "/" ? pathname === "/" : pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <li key={link.href}>
                  <Link href={link.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
                    className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm", active ? "bg-[hsl(var(--surface-2))] font-semibold text-foreground" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}>
                    <Icon name={link.icon} className={cn("h-[1.15rem] w-[1.15rem]", active && "text-primary")} />
                    {link.label}
                    {link.href === "/search" && newJobs ? <span className="status-chip status-info ml-auto">{newJobs}<span className="sr-only"> new jobs from your alerts</span></span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Footer() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [problem, setProblem] = useState("");
  async function logout() {
    setProblem("");
    const done = await fetch(buildApiUrl("/api/auth/logout"), { method: "POST" }).then((response) => response.ok, () => false);
    // Showing the sign-in page while the session is still open would leave the account open on a shared computer.
    if (!done) return setProblem("You are still signed in. Check your connection and try again.");
    // Drafts (job descriptions, generated letters) are stored per browser, so they are cleared on sign-out for the next person on this device.
    clearDrafts();
    router.push("/login");
  }
  const row = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div className="space-y-0.5 border-t border-border pt-3">
      <button type="button" onClick={toggleTheme} className={row}>
        <Icon name={theme === "dark" ? "sun" : "moon"} className="h-[1.15rem] w-[1.15rem]" /> {theme === "dark" ? "Light theme" : "Dark theme"}
      </button>
      <button type="button" onClick={logout} className={row}>
        <Icon name="exit" className="h-[1.15rem] w-[1.15rem]" /> Sign out
      </button>
      {problem ? (
        <div role="alert" className="space-y-2 px-3 pt-1 text-sm leading-6 text-[hsl(var(--danger))]">
          <p>{problem}</p>
          <button type="button" className="button-secondary min-h-11" onClick={() => void logout()}>Try again</button>
        </div>
      ) : null}
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Sidebar on wide screens, a top bar with a menu on small ones. The sign-in page has neither. */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const newJobs = useNewJobCount(!isSignedOutPage(pathname));
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    // Move focus into the menu when it opens, so keyboard users start inside it.
    menu.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !menu.current || !button.current) return;
      // Tab cycles between the menu button and the links inside the menu; it never leaves the menu while open.
      const items = [button.current, ...Array.from(menu.current.querySelectorAll<HTMLElement>(FOCUSABLE))];
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !items.includes(active as HTMLElement);
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (isSignedOutPage(pathname)) return <main id="content">{children}</main>;
  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#content" className="sr-only z-[70] min-h-11 items-center rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:inline-flex">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r border-border bg-[hsl(var(--surface-1))] px-3 py-4 lg:flex">
        <Brand />
        <nav aria-label="Main" className="flex-1"><NavLinks newJobs={newJobs} /></nav>
        <Footer />
      </aside>
      <header className="sticky top-0 z-50 border-b border-border bg-[hsl(var(--surface-1))] lg:hidden">
        <div className="flex h-14 items-center justify-between px-2">
          <Brand />
          <button ref={button} type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="mobile-navigation" aria-label={open ? "Close menu" : "Open menu"} className="flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:bg-muted">
            <Icon name={open ? "close" : "menu"} />
          </button>
        </div>
        {open ? (
          <nav ref={menu} id="mobile-navigation" aria-label="Main" className="absolute inset-x-0 top-14 max-h-[calc(100dvh-3.5rem)] space-y-5 overflow-y-auto border-b border-border bg-[hsl(var(--surface-1))] px-3 pb-6 pt-3 shadow-elevated">
            <NavLinks newJobs={newJobs} onNavigate={() => setOpen(false)} />
            <Footer />
          </nav>
        ) : null}
      </header>
      <main id="content" tabIndex={-1} inert={open} className="min-w-0 outline-none focus-visible:outline-none">{children}</main>
    </div>
  );
}
