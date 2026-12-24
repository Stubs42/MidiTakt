# Remote devices

A **remote device** is a MIDI device that is plugged into another screen's computer but is part of the patch: a keyboard on a laptop that plays a Track, or a synth by the sofa that a Track plays. In the patch it is a name, picked in a MIDI in, MIDI out or Clock like a port. Each screen says which of its own MIDI ports feed that name or play it.

## Making one

1. On a MIDI in, MIDI out or Clock, open the **device** menu and choose **New remote device**. Type a name (`Sofa keys`). The module now uses it, shown as not connected.
2. On the computer the device is plugged into, open **Project ▸ Remote devices** and click **Use this screen's MIDI**. Chrome asks once whether the page may use MIDI.
3. In the same menu, pick the remote device and set its **in** (the local port that plays into the patch) and its **out** (the local port the patch plays).

## The settings

- **in**: the port of this screen whose notes and controllers go to the patch, with the engine's time.
- **out**: the port of this screen that plays what the patch sends to the name.
- **latency**: how long this screen waits before it plays what comes in (10 ms to begin with; 0 … 1000). The clocks of the screen and the server are compared all the time, so an even latency keeps the network's jitter out of the timing. Raise it if notes come unevenly over Wi-Fi.
- **name**: rename it; the modules on it follow.
- **Remove this remote device**: the modules on it stay on the name, shown as not connected, as an unplugged device.

The connections are kept in each screen's browser: another laptop has other ports. The notes a screen played end when it lets go: a port set to none, the page closed or the connection lost.

## Chrome and the address

Chrome gives MIDI only to a page it trusts. A page from another computer (`http://192.168.1.20:8070`) needs that address named once in `chrome://flags/#unsafely-treat-insecure-origin-as-secure`; restart Chrome after that. On the computer that runs MidiTakt, `http://localhost:8070` needs nothing.
