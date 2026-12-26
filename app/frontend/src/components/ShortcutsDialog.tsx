import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: ["←", "→"], action: "Previous / next move" },
  { keys: ["Home", "End"], action: "Start / end of game" },
  { keys: ["Space"], action: "Play / pause automatic move playback" },
  { keys: ["F"], action: "Flip board orientation" },
  { keys: ["B"], action: "Toggle before-move / after-move position" },
  { keys: ["Esc"], action: "Exit engine-line preview or close dialog" },
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="w-full max-w-md rounded-panel border border-line bg-panel p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="shortcuts-title" className="text-base font-semibold text-ink">Keyboard shortcuts</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded hover:bg-panel2 text-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ul className="space-y-2.5">
          {SHORTCUTS.map((s) => (
            <li key={s.action} className="flex items-center justify-between gap-4 text-sm">
              <span className="text-muted">{s.action}</span>
              <span className="flex items-center gap-1 shrink-0">
                {s.keys.map((k) => (
                  <kbd key={k} className="rounded border border-line bg-panel2 px-2 py-0.5 font-mono text-xs text-ink">
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
