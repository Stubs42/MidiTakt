// Exact timing of the server on Windows. Windows wakes a program only every 15.6 ms unless it asks for more, so the 10 ms tick of the engine and its wake-ups ran late (the browser asks for
// itself, plain Node does not). This asks for 1 ms for this process, through `koffi` (an optional package; without it, and on other systems, nothing happens: Linux wakes finely by itself).

/** Ask for fine timing. Returns a line that says what was done, for the terminal. */
export async function fineTiming(): Promise<string> {
  if (process.platform !== "win32") return "timing: the system's (fine by itself)";
  try {
    // (the name in a variable: the code is also checked on machines where the package is not installed)
    const name = "koffi";
    const module = await import(name);
    const koffi = module.default ?? module;
    const kernel32 = koffi.load("kernel32.dll");
    const timeBeginPeriod = koffi.load("winmm.dll").func("uint32 __stdcall timeBeginPeriod(uint32 ms)");
    if (timeBeginPeriod(1) !== 0) return "timing: Windows refused 1 ms (the engine runs late by up to 15 ms)";
    // Windows 11 may take no notice of the request of a process without a window in front: say that it must (ProcessPowerThrottling 4: version 1, IGNORE_TIMER_RESOLUTION 4 in the mask, off)
    const setInformation = kernel32.func("int __stdcall SetProcessInformation(void *process, int cls, void *info, uint32 size)");
    const currentProcess = kernel32.func("void * __stdcall GetCurrentProcess()");
    const state = Buffer.alloc(12);
    state.writeUInt32LE(1, 0);
    state.writeUInt32LE(4, 4);
    setInformation(currentProcess(), 4, state, 12);
    // (Windows takes the request back when the process ends)
    return "timing: 1 ms asked of Windows";
  } catch (e) {
    return `timing: no fine timing (${e instanceof Error ? e.message : String(e)}): the engine runs late by up to 15 ms. npm install brings koffi`;
  }
}
