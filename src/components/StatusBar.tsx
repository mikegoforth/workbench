import WhatsNew from "./WhatsNew";

/** A slim bar along the bottom of the window: the running version, which opens the release notes. */
export default function StatusBar() {
  return (
    <footer className="flex h-6 shrink-0 items-center justify-end border-t border-line bg-sidebar px-2.5 text-[11.5px] text-fg-3">
      <WhatsNew />
    </footer>
  );
}
