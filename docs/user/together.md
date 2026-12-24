# Playing together

One computer runs {{name}} and plays the MIDI. Any number of other screens (laptops, tablets, a second monitor) open the same project in a browser and play along: everyone can change everything, and everyone sees it at once.

This works when {{name}} runs with the engine in the server (`ENGINE=server`, see [Running {{name}}](start/running.html)). The music lives in the server, not in a page: a screen that closes or reloads changes nothing, and the music goes on as long as the server runs.

## A session in the room

1. On the computer with the synths, start {{name}} so the others can reach it:

   ```
   HOST=0.0.0.0 ENGINE=server npm run app
   ```

2. Find its address: on Linux `hostname -I`, on Windows `ipconfig`. All the computers must be on the same network, by Wi-Fi or a cable.
3. On every other screen, open **http://<that address>:8070/** in Chrome. The top bar shows how many screens are connected (`2 screens`).
4. Agree on who looks after which Track. Nothing is locked, and only on the very same control does the last change win.
5. To play a keyboard or a synth that is plugged into another laptop, make it a [remote device](together/remote.html).

## In this chapter

- [Several screens](together/screens.md): what is shared and what is each screen's own, undo, files, and a lost connection.
- [Remote devices](together/remote.md): MIDI devices on other computers as part of the patch.
