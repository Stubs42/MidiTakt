// The names of MIDI ports as the app keeps them: the projects were made in Chrome, which names a port by its own name (`Synth A MIDI 1`). The MIDI package
// of the server gives ALSA's full name on Linux (`Synth A:Synth A MIDI 1 24:0`: the client, the port, the numbers of both); the server lists and finds the ports by the name as
// Chrome writes it. Pure.

/** A port name as Chrome writes it: ALSA's `client:port c:p` becomes `port`; any other name stays as it is. */
export function chromeName(raw: string): string {
  const m = /^(.*?):(.*) \d+:\d+$/.exec(raw);
  return m ? m[2] : raw;
}

/** The ports of the server's own MIDI clients (RtMidi opens one for each port it listens to): never listed. */
export const isOwnPort = (raw: string): boolean => /^RtMidi /.test(raw) || /^RtMidi/.test(chromeName(raw));
