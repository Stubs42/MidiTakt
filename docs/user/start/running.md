# Running MidiTakt

MidiTakt runs on your own computer: a small server, started from a terminal, gives the app to your browser. Nothing goes to the internet.

## The first time

You need **Node.js** 24 or newer.

Get the folder `MidiTakt` (from its repository with `git clone`, or as a downloaded zip unpacked), then run the install script in it once:

- **Windows:** double-click `install.cmd`.
- **Linux:** `sh install.sh` in a terminal.

It checks the Node version and fetches what MidiTakt needs. `INSTALL.md` in the folder has the details.

## Starting it

- **Windows:** double-click `start.cmd`.
- **Linux:** `sh start.sh`.

Both start `ENGINE=server npm run app`, which you can also type yourself in the folder (on Windows, in PowerShell: `$env:ENGINE="server"; npm run app`).

Then open **http://127.0.0.1:8070/** in Chrome, Edge or Brave. The header shows `MIDI ✓` and how many inputs and outputs it found.

`ENGINE=server` lets the server play the MIDI, not the browser. It is steadier: a busy page cannot make the notes stumble, and the music goes on when you reload or close the tab.

- **Stop** MidiTakt with **Ctrl+C** in its terminal.
- **Restart server** in the header ends the server and starts it again, for example when a device that was switched off does not come back.
- After you update MidiTakt (a `git pull` or a new zip), stop it, run the install script again and start it again.

> **Note** Without `ENGINE=server` the MIDI runs in the browser. Chrome then asks once whether the page may use MIDI devices: allow it. If you said no, click the icon left of the address and allow MIDI there.

## Other port

`PORT=8090 ENGINE=server npm run app` uses the port 8090 instead of 8070.

## Several screens

One computer runs MidiTakt, and other screens (a laptop, a tablet) show the same project and play along. Start it so the others can reach it:

```
HOST=0.0.0.0 ENGINE=server npm run app
```

On another screen open **http://<the address of the first computer>:8070/** (on Linux `hostname -I` shows the address). A change on one screen shows on all. Each screen has its own undo, and its own view of folded modules.

A device plugged into another screen can join the patch too: **Project ▸ Remote devices**. Chrome gives MIDI to a page from another computer only when you name that address once in `chrome://flags/#unsafely-treat-insecure-origin-as-secure` (for example `http://192.168.1.20:8070`), then restart Chrome.

## HTTPS for a tablet

A page from another computer over plain `http://` may not use everything a browser keeps for secure pages. On an iPad, **Save** then cannot open the share sheet and only downloads. Over HTTPS it works as on the website. You set it up once:

1. Make the certificates: `npm run cert` in the MidiTakt folder. The first time it makes a certificate authority of your own (`certs/ca.crt`). Run it again when the computer has a new address: the tablet keeps trusting it.
2. Start MidiTakt with HTTPS: `HTTPS=1 HOST=0.0.0.0 ENGINE=server npm run app` (on Windows, in PowerShell: `$env:HTTPS="1"; $env:HOST="0.0.0.0"; $env:ENGINE="server"; npm run app`). On Windows `npm run cert` uses the OpenSSL that comes with Git for Windows.
3. On the iPad, in **Safari**, open **https://<the address of the computer>:8070/miditakt-ca.crt**. Safari warns that the connection is not private: go on (*Show Details › visit this website*). Allow the download of the profile.
4. **Settings › General › VPN & Device Management**: install the profile *MidiTakt on …*.
5. **Settings › General › About › Certificate Trust Settings**: switch on full trust for *MidiTakt on …*.

Then open **https://<the address of the computer>:8070/** in your MIDI browser app. The address now starts with **https**.

A computer trusts it the same way: import `certs/ca.crt` as a trusted authority in its browser or system settings. Chrome then gives MIDI to the page without the flag above.

> **Note** `certs/ca.key` is the key of your authority: whoever has it can make certificates your tablet trusts. Keep it on this computer; it is not in git.

## Your projects

**Project ▾ › Save** (Ctrl+S) saves the project as a file, **Open** (Ctrl+O) opens one. The server also keeps the project it plays, so a reload or a second screen finds it as it is. **Project ▾ › Application › Projects folder…** picks the folder the file dialogs start in.
