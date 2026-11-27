import { useEffect, useRef, useState } from "react";
import type { Gear } from "./types";

export type MotionSensorState = "unavailable" | "idle" | "movement";

export interface VehicleState {
  gear: Gear;
  setGear: (gear: Gear) => void;
  motion: boolean;
  sensor: MotionSensorState;
  parked: boolean;
}

/**
 * Simulated vehicle bus.
 *
 * In the real head unit this state comes from the gear selector and the DSC
 * wheel-speed sensors over the vehicle's CAN/K-CAN network. A head unit app
 * cannot sample those directly without an OEM integration, so the prototype
 * exposes the same signals through the gear strip and, where the browser
 * provides it, the device motion sensor.
 */
export function useVehicle(): VehicleState {
  const [gear, setGear] = useState<Gear>("P");
  const [motion, setMotion] = useState(false);
  const [sensor, setSensor] = useState<MotionSensorState>("idle");
  const tripUntil = useRef(0);
  const hits = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.DeviceMotionEvent === "undefined") {
      setSensor("unavailable");
      return;
    }
    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const magnitude = Math.hypot(a.x, a.y, a.z);
      const delta = Math.abs(magnitude - 9.81);
      const now = performance.now();

      if (delta > 3.2) {
        hits.current += 1;
        if (hits.current >= 3) {
          setMotion(true);
          setSensor("movement");
          tripUntil.current = now + 5000;
        }
      } else {
        hits.current = Math.max(0, hits.current - 1);
        if (now > tripUntil.current) {
          setMotion(false);
          setSensor("idle");
          tripUntil.current = now + 1500;
        }
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, []);

  return {
    gear,
    setGear,
    motion,
    sensor,
    parked: gear === "P" && !motion,
  };
}
