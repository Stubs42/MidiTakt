// select: the buttons for direct access with the + button, and the menu of the module. (Web code; see ways-view.ts.)

import { waysActivity, waysDisplay, waysMenu } from "../ways-view.ts";
import { SELECT_WAYS, addSelectInput, removeLastSelectInput } from "./ops.ts";

export const selectDisplay = waysDisplay(SELECT_WAYS, addSelectInput);
export const selectActivity = waysActivity;
export const selectMenu = waysMenu(SELECT_WAYS, removeLastSelectInput);
