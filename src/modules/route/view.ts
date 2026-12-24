// route: the buttons for direct access with the + button, and the menu of the module. (Web code; see ways-view.ts.)

import { waysActivity, waysDisplay, waysMenu } from "../ways-view.ts";
import { ROUTE_WAYS, addRouteOutput, removeLastRouteOutput } from "./ops.ts";

export const routeDisplay = waysDisplay(ROUTE_WAYS, addRouteOutput);
export const routeActivity = waysActivity;
export const routeMenu = waysMenu(ROUTE_WAYS, removeLastRouteOutput);
