// Offline tests for the in-process game-lighting runner. No device, no socket:
// the device open, the lighting apply, and the provider are all injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GameLightRunner } from "./src/game-light-runner.js";

// A fake provider that captures onUpdate so the test can push GSI states.
function fakeProviders() {
  let onUpdate = null;
  const providers = {
    cs2: {
      title: "CS2",
      defaultPort: 3201,
      createProvider: (opts) => {
        onUpdate = opts.onUpdate;
        return { close: async () => {} };
      },
    },
  };
  return {
    providers,
    push: (gs) => onUpdate(gs),
    get started() {
      return onUpdate !== null;
    },
  };
}

function makeRunner() {
  const applied = [];
  const fp = fakeProviders();
  const runner = new GameLightRunner({
    open: () => ({ close() {} }),
    apply: (_dev, patch) => applied.push(patch),
    providers: fp.providers,
  });
  return { runner, applied, fp };
}

const live = (over) => ({
  inGame: true,
  hasPlayer: true,
  team: "CT",
  health: 100,
  bomb: null,
  ...over,
});

test("start wires the provider and reports running", () => {
  const { runner, fp } = makeRunner();
  const st = runner.start({ game: "cs2" });
  assert.equal(st.running, true);
  assert.equal(st.game, "cs2");
  assert.equal(st.port, 3201);
  assert.ok(fp.started);
});

test("unknown game throws", () => {
  const { runner } = makeRunner();
  assert.throws(() => runner.start({ game: "nope" }), /Unknown game/);
});

test("double start is rejected", () => {
  const { runner } = makeRunner();
  runner.start({ game: "cs2" });
  assert.throws(() => runner.start({ game: "cs2" }), /already running/);
});

test("a low-health update writes one red patch", () => {
  const { runner, applied, fp } = makeRunner();
  runner.start({ game: "cs2" });
  fp.push(live({ health: 5 }));
  assert.equal(applied.length, 1);
  assert.equal(applied[0].hue, 0); // red
  assert.equal(runner.status.rule, "lowHealth");
});

test("identical consecutive states are de-duped", () => {
  const { runner, applied, fp } = makeRunner();
  runner.start({ game: "cs2" });
  fp.push(live({ team: "CT" }));
  fp.push(live({ team: "CT" }));
  fp.push(live({ team: "CT" }));
  assert.equal(applied.length, 1);
});

test("idle states never write", () => {
  const { runner, applied, fp } = makeRunner();
  runner.start({ game: "cs2" });
  fp.push({ inGame: false });
  fp.push({ inGame: true, hasPlayer: false });
  assert.equal(applied.length, 0);
  assert.equal(runner.status.rule, "idle");
});

test("enabled mask is forwarded to the mapper", () => {
  const { runner, applied, fp } = makeRunner();
  runner.start({ game: "cs2", enabled: ["team"] });
  fp.push(live({ bomb: "planted" })); // bomb disabled → falls through to team
  assert.equal(runner.status.rule, "team");
  assert.notEqual(applied[0].hue, 0);
});

test("a write error is captured and the device is dropped for reopen", () => {
  const fp = fakeProviders();
  let opens = 0;
  const runner = new GameLightRunner({
    open: () => {
      opens++;
      return { close() {} };
    },
    apply: () => {
      throw new Error("hidraw gone");
    },
    providers: fp.providers,
  });
  runner.start({ game: "cs2" }); // opens once eagerly
  fp.push(live({ health: 5 }));
  assert.equal(runner.status.lastError, "hidraw gone");
  // Next distinct state should reopen the device.
  fp.push(live({ health: 100, team: "T" }));
  assert.equal(opens, 2);
});

test("stop closes the provider and reports not running", async () => {
  const { runner } = makeRunner();
  runner.start({ game: "cs2" });
  const st = await runner.stop();
  assert.equal(st.running, false);
  assert.equal(st.rule, null);
});

test("read(since) returns only newer log lines", () => {
  const { runner, fp } = makeRunner();
  runner.start({ game: "cs2" });
  const after = runner.status.seq;
  fp.push(live({ health: 5 }));
  const { lines } = runner.read(after);
  assert.ok(lines.length >= 1);
  assert.ok(lines.every((l) => l.seq > after));
});
