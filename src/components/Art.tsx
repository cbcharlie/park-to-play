import type { Cartridge } from "../lib/types";

export function CartridgeArt({ cart, compact = false }: { cart: Cartridge; compact?: boolean }) {
  const hue = cart.hue;
  const bg = `linear-gradient(150deg, hsl(${hue} 62% 42%), hsl(${(hue + 48) % 360} 55% 22%))`;
  const initials = cart.title
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <div className={`cart-art${compact ? " compact" : ""}`} style={{ background: bg }}>
      <div className="cart-art-grid" />
      <div className="cart-art-sheen" />
      <span className="cart-art-initials">{initials}</span>
      {!compact && (
        <div className="cart-art-label">
          <span className="cart-art-kicker">8-BIT CARTRIDGE</span>
          <span className="cart-art-name">{cart.title}</span>
        </div>
      )}
      {cart.builtin && <span className="cart-art-badge">Built-in</span>}
    </div>
  );
}

export function Rating({ value }: { value: number }) {
  return (
    <span className="rating">
      <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
        <path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.8L12 3.6Z" />
      </svg>
      {value.toFixed(1)}
    </span>
  );
}
