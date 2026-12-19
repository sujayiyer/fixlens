export function SiteFooter() {
  return (
    <footer className="border-t text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 sm:flex-row sm:justify-between">
        <p>
          Repair guides from{" "}
          <a className="underline underline-offset-2 hover:text-foreground" href="https://www.ifixit.com">
            iFixit
          </a>
          , licensed{" "}
          <a
            className="underline underline-offset-2 hover:text-foreground"
            href="https://creativecommons.org/licenses/by-nc-sa/3.0/"
          >
            CC BY-NC-SA 3.0
          </a>
          . Authors are credited on every page.
        </p>
        <p>FixLens is a non-commercial demo. Always follow the original guide and work safely.</p>
      </div>
    </footer>
  );
}
