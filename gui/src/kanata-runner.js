// Runs a Kanata process and keeps a bounded, sequence-numbered log so the GUI
// can poll for new lines with read(since). Spawning is injectable via `bin` and
// `args` so tests can drive it with a stand-in command.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { kanataRunArgs } from "./kanata.js";

const MAX_LINES = 500;

export class KanataRunner {
  constructor() {
    this.child = null;
    this.exit = null;
    this.lines = [];
    this.seq = 0;
  }

  get status() {
    return {
      running: this.child !== null,
      pid: this.child?.pid ?? null,
      exit: this.exit,
      seq: this.seq,
    };
  }

  log(text) {
    this.seq += 1;
    this.lines.push({ seq: this.seq, text });
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
  }

  start(configPath, { bin = "kanata", args, port } = {}) {
    if (this.child) throw new Error("Kanata is already running.");
    this.exit = null;
    const argv = args ?? kanataRunArgs(configPath, { port });
    this.log(`$ ${bin} ${argv.join(" ")}`);

    const child = spawn(bin, argv, { stdio: ["ignore", "pipe", "pipe"] });
    this.child = child;
    const onLine = (text) => this.log(text);
    createInterface({ input: child.stdout }).on("line", onLine);
    createInterface({ input: child.stderr }).on("line", onLine);

    child.on("error", (err) => {
      if (this.child === child) this.child = null;
      this.exit = { code: null, error: err.message };
      this.log(`error: ${err.message}`);
    });
    child.on("exit", (code, signal) => {
      if (this.child === child) this.child = null;
      this.exit = { code, signal };
      this.log(`exited (code ${code ?? "none"}${signal ? `, signal ${signal}` : ""})`);
    });
    return this.status;
  }

  stop() {
    if (this.child) this.child.kill("SIGTERM");
    return this.status;
  }

  read(since = 0) {
    return { ...this.status, lines: this.lines.filter((l) => l.seq > since) };
  }
}
