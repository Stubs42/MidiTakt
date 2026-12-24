// The order of every right-click menu: one list for all menus. For us, to tune the menus; not a setting of the app.
//
// - one item per line, by its key: its label without the part that changes (`range… (20 to 400)` is `range…`, `pass 3` is `pass n`, `Module: Drums` is `module`);
// - `---` is a line in a menu: it shows where the menu has items on both sides of it, never first, last or next to another line;
// - empty lines and lines that begin with `#` are comments;
// - every menu takes the items it has in this order; a run (the voices, a choice's options, lists made from data) stands at its key and keeps its own order;
// - the path up to Project stands at the end;
// - every key of every menu must be here, and nothing else (test/menu-keys.test.ts).

import { parseMenuOrder } from "./menu.ts";
import type { MenuOrder } from "./menu.ts";

export const MENU_ORDER = `
# The order of every right-click menu: the fields, the properties, the operations, the path; one key per line, --- a line, # a comment.
◂ back
---
# the fields at the top: the value, the name, the unit, then the other values
value
name
bus
in
out
unit
display unit
length
length mode
loop
loop steps
lead
tail
take n
range
display range
defaults
default n
input scale
salt
controller
key
controller it sends
spacing
CC spacing
control octave
latency
---
# ===== the properties =====
# the step's condition
condition
condition length
pass n
# the slot and the rows
output n
published as
late
# the module's face
hide input slots
show output slots
# the voice and the colour
voice n
colour
no colour
the colour of the module
gated
---
# the module's own settings (by module)
zero follows the octave of the root note
weights
latch
monophonic
module default
speed
GRAB
no scene yet
scene
DNA
scale not settable
gated: every step with a high value is a new gate
multitap inputs
sync
velocity from the click height
switch in this scene
slow
pool filter at start
value from gate
heat from gate
show unavailable tones
hide unavailable controls
option
float
empty
cell rows
on scene change
font
size
selection edit
step rows
style
Roman numerals
values
link
changed
random octave
offset
scale
Load on slot change
---
# the lane's look
enable step locks
auto lock
snap
mode
span
curve
boundary
step display
draw as
show values
show as
n bit
full range
render as
cable: S&H on change
list mode
x-grid
y-grid
column lock
scale the bars to the range
scale of the bars
bars from
# the module's lanes
on slot change
write through
follow
cue at
cue steps
goto lands
lanes in view
show hidden lanes
common voice order
---
# lock
lock
display
knobs turn
---
# ===== the operations =====
# the value
reset to default
set default
---
# the module's own actions (by module)
controller: learn
key: learn
remove point
set sustain point
clear sustain
set step point
clear step point
add point here
normalize
remove the last
write the morph now
scale preset
chord type
no chord of the list fits this scale
empty the step
chord choice
nothing to offer
---
# the methods of Progress
substitute
colour chords
chords of the home
borrow
lead into
cadence
turnaround
let go of all latched keys
copy this value
store the current value
remove from this scene
control
Remove control
swap voices
n with n
---
n
init from first
duplicate
copy the values of n
add a knob
reverse
shuffle
euclidean
remove
remove n
lock to step n
unlock step n
lock to a step
remove all locks
clear all locks
send the value now
Add Voice
Remove Voice
---
mute all
unmute all
clear solo
# the lanes
show this lane again
hide this lane
add group
remove group
group
drop group
export lane…
import lane…
duplicate lane
copy lanes
paste lanes
play now
cue legato
cue restart
store here
store
discard
cancel
copy slot
paste slot
clear slot
export sequence…
import sequence…
export sequence
import sequence
copy view
paste view
---
# rows
add row
move up
move down
remove this row
remove the row of n
remove this lane
remove this knob
remove this input
remove this pair
remove this channel
---
# connections
New remote device
connections
output
reader
not connected
---
# presets
save preset…
load preset…
initialize
save as template
remove template
---
# steps and modules: select, edit
lock step
unlock step
goto now
goto cue
goto back
insert before
insert after
record before
record after
delete
move here
select this module
paste at the end
add a module
select all modules
unselect all
copy
cut
paste
paste insert
select all steps
fill
ramp up
ramp down
interpolate
paste after this module
export selection…
import before this module…
import after this module…
---
# place
add a module before
add a module after
move left
move right
collapse this module
collapse all modules
---
# remove
remove this module
---
# scenes
scenes
pushed in scene
new scene with it pushed
sync to Cross
store in scene
remove from scene
in scene
new scene with this value
---
# cables
connect
connect to
auto
disconnect
provider module
module kind
---
# published
Control track
Published
provider
nothing to connect to
---
# watch
watch values
---
# Track files
Export this Track…
Import into this Track…
Import replacing this Track…
Import as a new Track…
Example strip: keys into a scale
---
# Track place
collapse this Track
collapse all Tracks
Move up
Move down
Duplicate
---
# Track remove
Remove this Track
---
# Project
New
Open…
Save
Save as…
Add a Track
Import a Track…
MIDI monitor
MIDI ports
Projects folder…
Remote devices
Use this screen's MIDI
remote device
---
Remove this remote device
---
# Help: the page of what the menu is about (user docs)
Help
---
# ===== the path up to Project =====
lane
module
track
project
application
`;

export const menuOrder: MenuOrder = parseMenuOrder(MENU_ORDER);

// the groups of the order rules (test/menu-keys.test.ts): the fields stand at the top, every property above every operation, the path at the end; a key in none of them is a property
export const FIELDS: ReadonlySet<string> = new Set(["value", "name", "bus", "in", "out", "unit", "display unit", "length", "length mode", "loop", "loop steps", "lead", "tail", "take n", "range", "display range", "defaults", "default n", "input scale", "salt", "controller", "key", "controller it sends", "spacing", "CC spacing", "control octave", "latency"]);
export const OPERATIONS: ReadonlySet<string> = new Set(["reset to default", "set default", "controller: learn", "key: learn", "remove point", "set sustain point", "clear sustain", "set step point", "clear step point", "add point here", "normalize", "remove the last", "write the morph now", "scale preset", "chord type", "no chord of the list fits this scale", "chord choice", "nothing to offer", "empty the step", "substitute", "colour chords", "chords of the home", "borrow", "lead into", "cadence", "turnaround", "let go of all latched keys", "copy this value", "store the current value", "remove from this scene", "control", "Remove control", "swap voices", "n with n", "n", "init from first", "duplicate", "copy the values of n", "add a knob", "reverse", "shuffle", "euclidean", "remove", "remove n", "lock to step n", "unlock step n", "lock to a step", "remove all locks", "clear all locks", "send the value now", "Add Voice", "Remove Voice", "mute all", "unmute all", "clear solo", "show this lane again", "hide this lane", "add group", "remove group", "group", "drop group", "export lane…", "import lane…", "duplicate lane", "copy lanes", "paste lanes", "play now", "cue legato", "cue restart", "store here", "store", "discard", "cancel", "copy slot", "paste slot", "clear slot", "export sequence…", "import sequence…", "export sequence", "import sequence", "copy view", "paste view", "add row", "move up", "move down", "remove this row", "remove the row of n", "remove this lane", "remove this knob", "remove this input", "remove this pair", "remove this channel", "connections", "output", "reader", "not connected", "save preset…", "load preset…", "initialize", "save as template", "remove template", "lock step", "unlock step", "goto now", "goto cue", "goto back", "insert before", "insert after", "record before", "record after", "delete", "move here", "select this module", "paste at the end", "add a module", "select all modules", "unselect all", "copy", "cut", "paste", "paste insert", "select all steps", "fill", "ramp up", "ramp down", "interpolate", "paste after this module", "export selection…", "import before this module…", "import after this module…", "add a module before", "add a module after", "move left", "move right", "collapse this module", "collapse all modules", "remove this module", "scenes", "pushed in scene", "new scene with it pushed", "sync to Cross", "store in scene", "remove from scene", "in scene", "new scene with this value", "connect", "connect to", "auto", "disconnect", "provider module", "module kind", "Control track", "Published", "provider", "nothing to connect to", "watch values", "Export this Track…", "Import into this Track…", "Import replacing this Track…", "Import as a new Track…", "Example strip: keys into a scale", "collapse this Track", "collapse all Tracks", "Move up", "Move down", "Duplicate", "Remove this Track", "New", "Open…", "Save", "Save as…", "Add a Track", "Import a Track…", "MIDI monitor", "MIDI ports", "Projects folder…", "New remote device", "Remote devices", "Use this screen's MIDI", "remote device", "Remove this remote device", "Help"]);
export const PATH: ReadonlySet<string> = new Set(["lane", "module", "track", "project", "application"]);
