import { useEffect, useRef } from "react";
import { Icon } from "./Icons";

interface GuideDialogProps {
  open: boolean;
  /** first run shows a welcome message and a shortcut into the library */
  firstRun: boolean;
  onClose: () => void;
  onOpenLibrary: () => void;
}

const STEPS = [
  {
    title: "Add cartridges from the drive",
    body: (
      <>
        Plug the USB drive in and add its <code>NES</code> folder from the library. Loose <code>.nes</code> files and{" "}
        <code>.zip</code> archives are both read; one archive can hold several games. You can also drag a folder onto the library.
      </>
    ),
  },
  {
    title: "Pick up a controller — or use the keys",
    body: (
      <>
        Pair a Bluetooth pad in Settings, then press any button so the head unit can see it. Without a pad, the arrows steer,{" "}
        <code>X</code> is A, <code>Z</code> is B and <code>Enter</code> is Start. The on-screen pad works too.
      </>
    ),
  },
  {
    title: "Shift to P, then play",
    body: (
      <>
        The console is gated on the gear signal: no frames are produced unless the transmission reads <code>P</code> and the car is
        stationary. Shift out of Park and the screen locks itself instantly.
      </>
    ),
  },
  {
    title: "Never lose your place",
    body: (
      <>
        Every cartridge reopens where you left it, and four manual save slots are available per game. Autosave runs when you pause,
        leave the player or switch away.
      </>
    ),
  },
];

export function GuideDialog({ open, firstRun, onClose, onOpenLibrary }: GuideDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // focus the dialog itself: the sheet opens by itself on first run, so a
    // focus ring on the close button would look like a stuck button
    dialogRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-veil" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <div className="modal guide" ref={dialogRef} tabIndex={-1}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Close guide">
          ✕
        </button>

        <div className="guide-head">
          <span className="guide-mark" aria-hidden="true">
            P
          </span>
          <h2 id="guide-title">{firstRun ? "Welcome to Park To Play" : "Quick guide"}</h2>
          <p className="modal-sub">
            {firstRun
              ? "A retro console for the moments the car is standing still. Four things to know before your first game."
              : "How cartridges, controllers and the parking interlock fit together."}
          </p>
        </div>

        <div className="guide-steps">
          {STEPS.map((step, index) => (
            <div className="guide-step" key={step.title}>
              <span className="guide-num" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="guide-keys">
          <div>
            <span>Move</span>
            <kbd>Arrows</kbd>
          </div>
          <div>
            <span>A / B</span>
            <kbd>X / Z</kbd>
          </div>
          <div>
            <span>Start</span>
            <kbd>Enter</kbd>
          </div>
          <div>
            <span>Pause</span>
            <kbd>Esc</kbd>
          </div>
        </div>

        <div className="guide-actions">
          {firstRun ? (
            <button
              className="btn primary"
              onClick={() => {
                onOpenLibrary();
              }}
            >
              <Icon name="drive" size={16} /> Add my games
            </button>
          ) : null}
          <button className="btn ghost" onClick={onClose}>
            {firstRun ? "Start without importing" : "Close"} <span className="kbd-hint">Esc</span>
          </button>
        </div>

        <p className="guide-note">
          <Icon name="info" size={14} /> This is a prototype running in a browser. It ships no games — import copies you own.
        </p>
      </div>
    </div>
  );
}
