import Link from "next/link";
import { ScanSearchIcon } from "lucide-react";
import { ThemeToggle } from "./ThemeProvider";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-backdrop-filter:bg-background/60">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid size-7 place-items-center rounded-lg bg-brand text-brand-foreground">
            <ScanSearchIcon className="size-4" />
          </span>
          FixLens
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <a
            href="https://github.com/sujayiyer/fixlens"
            className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            GitHub
          </a>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
