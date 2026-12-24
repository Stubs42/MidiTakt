// Tests that put values on the published names of a LivePath by hand: its reader is a stream there (the engine gives it a view).
import type { BusReader } from "../src/engine/buses.ts";
import { Stream } from "../src/engine/stream.ts";

/** The stream a test gave a live path as its published names. */
export function onBuses(p: { buses: BusReader }): Stream {
  if (!(p.buses instanceof Stream)) throw new Error("the published names of this live path are not a stream of the test");
  return p.buses;
} 
