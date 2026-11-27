import { Icon } from "./Icons";
import { Rating } from "./Art";
import { INSTALLED_APPS, UPCOMING_APPS, VEHICLE_APPS, type StoreEntry } from "../data/store";
import type { Cartridge } from "../lib/types";

interface StorePageProps {
  cartridges: Cartridge[];
  last: Cartridge | null;
  onContinue: () => void;
  onOpenLibrary: () => void;
  onAddCartridge: () => void;
  onPlay: (id: string) => void;
  parked: boolean;
}

function AppCard({ app }: { app: StoreEntry }) {
  return (
    <article className="app-card">
      <div className="app-icon" style={{ ["--accent" as string]: app.accent }}>
        <Icon name={app.icon} size={24} />
      </div>
      <div className="app-copy">
        <div className="app-head">
          <h3>{app.name}</h3>
          {app.installed ? <span className="pill">{app.included ? "Included" : "Installed"}</span> : <span className="pill muted">Soon</span>}
        </div>
        <p>{app.tagline}</p>
        <div className="app-meta">
          <Rating value={app.rating} />
          <span>{app.reviews}</span>
          <span className="dot-sep" />
          <span>{app.size}</span>
          <span className="dot-sep" />
          <span>v{app.version}</span>
        </div>
      </div>
    </article>
  );
}

export function StorePage({ cartridges, last, onContinue, onOpenLibrary, onAddCartridge, onPlay, parked }: StorePageProps) {
  const demo = cartridges.find((c) => c.builtin);
  const total = cartridges.length;

  return (
    <div className="page store">
      <header className="store-bar">
        <span className="store-brand">Park To Play</span>
        <span className="store-meta">iDrive 7 · parked-only arcade</span>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            Featured · Games
          </div>
          <h1>Pocket Drive</h1>
          <p className="hero-sub">
            The Nintendo Entertainment System, in your centre console. Bluetooth pads, four suspend slots per cartridge, autosave, and
            a parking interlock that will not let the screen move while the car does.
          </p>
          <div className="hero-actions">
            {last ? (
              <button className="btn primary" onClick={onContinue}>
                <Icon name="play" size={16} />
                Continue · {last.title.length > 20 ? `${last.title.slice(0, 19)}…` : last.title}
              </button>
            ) : (
              <button className="btn primary" onClick={demo ? () => onPlay(demo.id) : onOpenLibrary}>
                <Icon name="play" size={16} />
                {demo ? "Play the demo cartridge" : "Open library"}
              </button>
            )}
            <button className="btn ghost" onClick={onAddCartridge}>
              <Icon name="plus" size={16} />
              Add a cartridge
            </button>
          </div>
          <div className="hero-facts">
            <span>
              <Icon name="gamepad" size={15} /> Controller ready
            </span>
            <span>
              <Icon name="lock" size={15} /> Parked-only
            </span>
            <span>
              <Icon name="save" size={15} /> 4 save slots
            </span>
            <span>
              <Icon name="cartridge" size={15} /> {total} in library
            </span>
          </div>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-halo" />
          <div className="hero-screen">
            <div className="hero-sky" />
            <div className="hero-road" />
            <div className="hero-dash hero-dash-a" />
            <div className="hero-dash hero-dash-b" />
            <div className="hero-car" />
            <div className="hero-screen-foot">PARKED PROTO · 60 FPS</div>
          </div>
          <div className="hero-cart">
            <span className="hero-cart-grip" />
            <span className="hero-cart-label">
              POCKET
              <br />
              DRIVE
            </span>
            <span className="hero-cart-pins" />
          </div>
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2>Installed on this vehicle</h2>
          <span className="block-note">{INSTALLED_APPS.length} apps · 17.8 MB</span>
        </div>
        <div className="app-grid">
          {INSTALLED_APPS.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2>Vehicle essentials</h2>
          <span className="block-note">Included with iDrive 7</span>
        </div>
        <div className="app-grid">
          {VEHICLE_APPS.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </div>
      </section>

      <section className="split">
        <div className="safety-card">
          <div className="safety-head">
            <span className="safety-icon">
              <Icon name="shield" size={22} />
            </span>
            <div>
              <h3>Parked-only, enforced at the core</h3>
              <p>Not a banner. Not a warning dialog. The emulator is fed zero cycles unless the transmission is in P.</p>
            </div>
          </div>
          <ul className="safety-list">
            <li>
              <Icon name="check" size={15} /> Gear signal + wheel-speed check gates every frame
            </li>
            <li>
              <Icon name="check" size={15} /> Shifting out of Park pauses instantly and mutes audio
            </li>
            <li>
              <Icon name="check" size={15} /> Resume requires the car to be parked again and a fresh input
            </li>
          </ul>
          <span className={`safety-state${parked ? " ok" : " warn"}`}>
            <span className="dot" />
            {parked ? "All conditions met — gameplay available" : "Conditions not met — gameplay locked"}
          </span>
        </div>

        <div className="block upcoming">
          <div className="block-head">
            <h2>Coming soon</h2>
            <span className="block-note">Pre-release</span>
          </div>
          <div className="app-grid one">
            {UPCOMING_APPS.map((app) => (
              <AppCard key={app.id} app={app} />
            ))}
          </div>
        </div>
      </section>

      <p className="legal">
        Park To Play interface prototype. Not affiliated with BMW AG. Nintendo Entertainment System is a trademark of Nintendo.
        Pocket Drive ships no game ROMs — import cartridges you own.
      </p>
    </div>
  );
}
