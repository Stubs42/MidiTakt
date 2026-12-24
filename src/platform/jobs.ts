// Jobs (Progress plans in a thread of their own): long work of a module, a pure function of plain data, run by name. The engine knows no module
// kinds: a module defines its jobs, the platform runs them. By default at once (the frame, the page, the tests); the server's engine thread sets a runner that sends them to a worker of their
// own, so its timer and its MIDI are not held up.

const jobs = new Map<string, (input: unknown) => unknown>();

/** A job of a module: `fn` takes plain data and gives plain data (it may run in another thread). */
export function defineJob<I, O>(name: string, fn: (input: I) => O): void {
  jobs.set(name, fn as (input: unknown) => unknown);
}

/** The function of a job (the job worker runs it). */
export function jobFn(name: string): ((input: unknown) => unknown) | undefined {
  return jobs.get(name);
}

const atOnce = (name: string, input: unknown): unknown => {
  const fn = jobs.get(name);
  if (!fn) throw new Error(`no job ${name}`);
  return fn(input);
};

/** How jobs run: `run` gives the result, or undefined while it is being made (`key`: whose job, one at a time; `id`: names the input, equal ids are the same input). */
export interface JobRunner {
  run(name: string, key: string, input: unknown, id: string): unknown | undefined;
}

let runner: JobRunner | null = null;

/** The runner of this thread (null: at once). */
export function setJobRunner(r: JobRunner | null): void {
  runner = r;
}

/** Run a job: the result, or undefined while it is made elsewhere (ask again later with the same id). */
export function runJob<O>(name: string, key: string, input: unknown, id: string): O | undefined {
  return (runner ? runner.run(name, key, input, id) : atOnce(name, input)) as O | undefined;
}

/** The link to a job worker. */
export interface JobPort {
  post(m: { key: string; id: string; name: string; input: unknown }): void;
  onMessage(fn: (m: { key: string; id: string; value?: unknown; error?: string }) => void): void;
  onExit(fn: () => void): void;
}

/** Jobs sent to a worker, per key: one out at a time, only the newest input sent next; a result is kept while its id is the one asked for. A failure or the worker's end: at once
 *  from then on. */
export function threadedRunner(port: JobPort): JobRunner {
  type Slot = { out: string | null; next: { name: string; input: unknown; id: string } | null; wanted: string; done: { id: string; value: unknown } | null };
  const slots = new Map<string, Slot>();
  let broken = false;
  const send = (key: string, s: Slot, job: { name: string; input: unknown; id: string }): void => {
    s.out = job.id;
    s.next = null;
    port.post({ key, id: job.id, name: job.name, input: job.input });
  };
  port.onMessage((m) => {
    if (m.error !== undefined) {
      console.error(`jobs: ${m.error}; jobs run at once from now on`);
      broken = true;
      return;
    }
    const s = slots.get(m.key);
    if (!s || s.out !== m.id) return;
    s.out = null;
    if (m.id === s.wanted) s.done = { id: m.id, value: m.value };
    if (s.next) send(m.key, s, s.next);
  });
  port.onExit(() => {
    broken = true;
  });
  return {
    run(name, key, input, id) {
      if (broken) return atOnce(name, input);
      let s = slots.get(key);
      if (!s) slots.set(key, (s = { out: null, next: null, wanted: id, done: null }));
      s.wanted = id;
      if (s.done?.id === id) return s.done.value;
      if (s.out === id) {
        // (back to the input that is out: what waited after it is no longer wanted)
        s.next = null;
        return undefined;
      }
      if (s.out === null) send(key, s, { name, input, id });
      else s.next = { name, input, id };
      return undefined;
    },
  };
}
