// Live data for custom layouts: system stats + clock. Reads node:os and Linux
// sysfs; every field is defensive (a failed read just yields null/0). Returned
// shape matches the bindings in layout-canvas.js: { time, date, cpu, mem, temp,
// uptime }.
import os from "node:os";
import { readFileSync } from "node:fs";

let prev = sampleCpu();
function sampleCpu() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const t of Object.values(c.times)) total += t;
    idle += c.times.idle;
  }
  return { idle, total };
}
function cpuPercent() {
  const cur = sampleCpu();
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  prev = cur;
  if (dt <= 0) return 0;
  return Math.round((1 - di / dt) * 100);
}

function cpuTempC() {
  try {
    const raw = Number(readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim());
    if (Number.isFinite(raw) && raw > 0) return Math.round(raw / 1000);
  } catch {
    /* not available */
  }
  return null;
}

function fmtUptime(sec) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function layoutSnapshot(now = new Date()) {
  const memPct = Math.round((1 - os.freemem() / os.totalmem()) * 100);
  return {
    time: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    date: now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }),
    cpu: cpuPercent(),
    mem: memPct,
    temp: cpuTempC() ?? 0,
    uptime: fmtUptime(os.uptime()),
  };
}
