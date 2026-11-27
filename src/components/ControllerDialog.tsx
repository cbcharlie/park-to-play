import { Icon } from "./Icons";
import type { GamepadInfo } from "../lib/usePad";

interface ControllerDialogProps {
  open: boolean;
  gamepad: GamepadInfo;
  onClose: () => void;
}

export function ControllerDialog({ open, gamepad, onClose }: ControllerDialogProps) {
  if (!open) return null;
  return (
    <div className="modal-veil" role="dialog" aria-modal="true" aria-label="Bluetooth controller">
      <div className="modal">
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className={`radar${gamepad.connected ? " on" : ""}`}>
          <span className="radar-ring r1" />
          <span className="radar-ring r2" />
          <span className="radar-ring r3" />
          <span className="radar-core">
            <Icon name={gamepad.connected ? "gamepad" : "bluetooth"} size={26} />
          </span>
        </div>
        <h2>{gamepad.connected ? "Controller connected" : "Pair a controller"}</h2>
        <p className="modal-sub">
          {gamepad.connected
            ? gamepad.id
            : "Put the pad in pairing mode and pair it with the vehicle's Bluetooth system. Then press any button so the browser exposes it."}
        </p>

        <div className={`modal-status${gamepad.connected ? " ok" : ""}`}>
          <span className="dot" />
          {gamepad.connected ? `Player 1 · ${gamepad.mapping || "non-standard"} mapping` : "Waiting for a controller…"}
        </div>

        <div className="modal-grid">
          <div>
            <span className="about-label">Face buttons</span>
            <span className="about-value">A → NES A · B → NES B</span>
          </div>
          <div>
            <span className="about-label">D-pad</span>
            <span className="about-value">D-pad or left stick</span>
          </div>
          <div>
            <span className="about-label">Menu</span>
            <span className="about-value">Start · Back/Select</span>
          </div>
          <div>
            <span className="about-label">Fallback</span>
            <span className="about-value">Keyboard and on-screen pad</span>
          </div>
        </div>

        <p className="modal-note">
          <Icon name="info" size={15} /> Browsers only reveal a gamepad after its first button press. Gameplay stays locked until the car
          is parked, whichever controller you use.
        </p>
        <button className="btn primary wide" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
