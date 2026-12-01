/*
 * Decides whether a scheduled run should update the data (prints run=true|false for GitHub Actions).
 *
 * GitHub starts scheduled workflows late, sometimes by many hours, so the workflow is scheduled
 * several times a day and this gate makes sure exactly one of them updates the data each trading day:
 *   - weekdays only, New York time
 *   - not before the 9:30 AM open
 *   - not if today's update (at or after 9:30 AM New York) has already been made
 * Manual runs (workflow_dispatch) always run.
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const event = process.env.GITHUB_EVENT_NAME || "workflow_dispatch";
const NOW = process.env.GATE_NOW ? new Date(process.env.GATE_NOW) : new Date(); // GATE_NOW: for testing
const file = new URL("../data/shariah-ratios.json", import.meta.url).pathname;

/* Date and minutes-since-midnight in New York for a given instant. */
function newYork(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(date).map(p => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: +parts.hour * 60 + +parts.minute, weekday: parts.weekday };
}

function decide() {
  if (event !== "schedule") return [true, `manual run (${event})`];
  const now = newYork(NOW);
  if (now.weekday === "Sat" || now.weekday === "Sun") return [false, `it is ${now.weekday} in New York`];
  if (now.minutes < 9 * 60 + 30) return [false, "the market has not opened yet in New York"];
  return [true, null];
}

let [run, why] = decide();
if (run && event === "schedule" && existsSync(file)) {
  try {
    const last = JSON.parse(await readFile(file, "utf8")).quality?.checkedAt;
    if (last) {
      const then = newYork(new Date(last)), now = newYork(NOW);
      if (then.day === now.day && then.minutes >= 9 * 60 + 30) {
        run = false; why = `today's update was already made at ${Math.floor(then.minutes / 60)}:${String(then.minutes % 60).padStart(2, "0")} New York time`;
      }
    }
  } catch { /* unreadable data file: update it */ }
}
console.log(run ? "Updating the data." : `Skipping: ${why}.`);
if (process.env.GITHUB_OUTPUT) await import("node:fs").then(fs => fs.appendFileSync(process.env.GITHUB_OUTPUT, `run=${run}\n`));
