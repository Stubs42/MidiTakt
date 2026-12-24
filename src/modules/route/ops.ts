// route: the ways of the module are its outputs `out 0` .. `out 11` (see ways.ts); pure.

import type { Chain, Module } from "../types.ts";
import { addWay, removeLastWay, selectedWay, waysOf } from "../ways.ts";
import type { Ways } from "../ways.ts";

export const ROUTE_WAYS: Ways = { type: "route", side: "out", prefix: "out" };

/** The names of the outputs of a Route module, in order. */
export const routeOutputs = (m: Module): string[] => waysOf(m, ROUTE_WAYS);

/** Add an output at the end (up to twelve); the selection stays. */
export const addRouteOutput = (c: Chain, id: string): Chain => addWay(c, id, ROUTE_WAYS);

/** Take the last output away (never below two); what was connected to it goes back to auto. */
export const removeLastRouteOutput = (c: Chain, id: string): Chain => removeLastWay(c, id, ROUTE_WAYS);

/** The output that the knob says is the way through: its name, or null. */
export const selectedOutput = (m: Module, value: number): string | null => selectedWay(m, ROUTE_WAYS, value);
