import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./Icons";
import type { GamepadInfo } from "../lib/usePad";
import type { VehicleState } from "../lib/useVehicle";
import type { Gear } from "../lib/types";

export type View = "store" | "library" | "player" | "settings";

const GEARS: Gear[] = ["P", "R", "N", "D"];

interface ChromeProps {
  view: View;
  onNavigate: (view: View) => void;
  vehicle: VehicleState;
  gamepad: GamepadInfo;
  activeTitle: string | null;
  onPair: () => void;
  onHelp: () => void;
  children: ReactNode;
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return {
    time: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    date: now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }),
  };
}

function shortPadName(id: string): string {
  if (!id) return "No controller";
  const cleaned = id.replace(/\s*\(.*?\)\s*/g, "").replace(/^xinput\s*/i, "").trim();
  return cleaned.length > 26 ? `${cleaned.slice(0, 24)}…` : cleaned || "Controller";
}

export function Chrome({ view, onNavigate, vehicle, gamepad, activeTitle, onPair, onHelp, children }: ChromeProps) {
  const { time, date } = useClock();

  const navItems: Array<{ id: View; label: string; icon: "store" | "library" | "play" | "settings"; disabled?: boolean }> = [
    { id: "store", label: "Store", icon: "store" },
    { id: "library", label: "Library", icon: "library" },
    { id: "player", label: "Playing", icon: "play", disabled: !activeTitle },
    { id: "settings", label: "Settings", icon: "settings" },
  ];

  return (
    <div className="mgu">
      <header className="statusbar">
        <div className="status-left">
          <span className="status-time">{time}</span>
          <span className="status-sep" />
          <span className="status-date">{date}</span>
          <span className="status-sep" />
          <span className="status-temp">7°C</span>
        </div>
        <div className="status-right">
          <button className={`status-chip${vehicle.parked ? " ok" : " warn"}`} onClick={() => onNavigate("settings")}>
            <span className="dot" />
            {vehicle.parked ? "Parked" : "Vehicle in motion"}
          </button>
          <button className="status-chip ghost" onClick={onPair} title={gamepad.connected ? gamepad.id : "Bluetooth controller"}>
            <Icon name="bluetooth" size={15} />
            {shortPadName(gamepad.id)}
          </button>
          <button className="status-chip ghost icon-only" onClick={onHelp} title="Quick guide (?)" aria-label="Quick guide">
            <Icon name="info" size={15} />
          </button>
          <span className="status-signal" aria-hidden="true">
            <i style={{ height: 5 }} />
            <i style={{ height: 9 }} />
            <i style={{ height: 13 }} />
            <i style={{ height: 17 }} />
          </span>
        </div>
      </header>

      <div className="shell">
        <nav className="rail" aria-label="Sections">
          <div className="rail-brand" title="Park To Play">
            <svg viewBox="0 0 40 40" width="30" height="30" role="img" aria-label="Park To Play">
              <circle cx="20" cy="20" r="15.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
              <path
                d="M16 28V12h4.6a5 5 0 0 1 0 10H16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="rail-items">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`rail-btn${view === item.id ? " active" : ""}`}
                onClick={() => onNavigate(item.id)}
                disabled={item.disabled}
                aria-current={view === item.id ? "page" : undefined}
                title={item.label}
              >
                <Icon name={item.icon} size={22} filled={item.icon === "play"} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <div className="rail-foot">
            <button className="rail-btn small" onClick={() => onNavigate("settings")} title="Vehicle status">
              <Icon name="car" size={20} />
              <span>{vehicle.gear}</span>
            </button>
          </div>
        </nav>

        <main className="content">{children}</main>
      </div>

      <footer className="busbar">
        <div className="bus-tag">
          <Icon name="car" size={16} />
          <span>Vehicle bus</span>
          <em>simulated</em>
        </div>
        <div className="bus-gears" role="group" aria-label="Gear selector (simulator)">
          {GEARS.map((gear) => (
            <button
              key={gear}
              className={`gear${vehicle.gear === gear ? " on" : ""}`}
              onClick={() => vehicle.setGear(gear)}
              aria-pressed={vehicle.gear === gear}
            >
              {gear}
            </button>
          ))}
        </div>
        <div className={`bus-state${vehicle.parked ? "" : " alert"}`}>
          <Icon name={vehicle.parked ? "lock" : "motion"} size={16} />
          {vehicle.parked ? "Parked — gameplay enabled" : vehicle.motion ? "Motion detected — gameplay locked" : "Not in Park — gameplay locked"}
        </div>
        <div className="bus-speed">
          <span className="bus-speed-value">{vehicle.parked ? "0" : vehicle.gear === "D" ? "48" : "0"}</span>
          <span className="bus-speed-unit">km/h</span>
        </div>
      </footer>
    </div>
  );
}
