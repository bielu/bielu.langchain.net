// Compares the output of the stand-in in Node and in the compiled assembly, per test file.
//   node compare.mjs <node output> <.NET output> <index.json> <excluded.json>
import fs from "node:fs";

const [nodeFile, netFile, indexFile, excludedFile] = process.argv.slice(2);
const read = file => fs.readFileSync(file, "utf-8").split("\n").map(l => l.match(/^(PASS|FAIL|GAP) (.*?)(?: :: (.*))?$/)).filter(Boolean)
  .map(([, status, name, why]) => ({ status, name, why }));
const node = new Map(read(nodeFile).map(t => [t.name, t]));
const net = new Map(read(netFile).map(t => [t.name, t]));
const index = JSON.parse(fs.readFileSync(indexFile, "utf-8"));
const excluded = JSON.parse(fs.readFileSync(excludedFile, "utf-8"));
const fileOf = name => name.split(" > ")[0];

const rows = new Map();
const row = file => { if (!rows.has(file)) rows.set(file, { node: 0, same: 0, differ: [] }); return rows.get(file); };
for (const [name, t] of node) {
  if (t.status !== "PASS") continue; // the baseline: what Node passes
  const r = row(fileOf(name));
  r.node++;
  const other = net.get(name);
  if (other && other.status === "PASS") r.same++;
  else r.differ.push(`${name} -> ${other ? other.status + (other.why ? " :: " + other.why : "") : "did not run"}`);
}
const total = [...rows.values()].reduce((a, r) => ({ node: a.node + r.node, same: a.same + r.same }), { node: 0, same: 0 });
console.log(`CONFORMANCE: ${total.same} of ${total.node} tests that pass in Node also pass compiled (${(100 * total.same / Math.max(1, total.node)).toFixed(1)}%)`);
console.log(`files: ${index.filter(i => i.status === "converted").length} converted, ${index.filter(i => i.status === "unmapped").length} with an import that has no published file, ${excluded.length} that do not run in Node under the stand-in`);
console.log("\nFiles where the compiled assembly differs:");
for (const [file, r] of [...rows].sort()) if (r.same !== r.node) console.log(`  ${file}: ${r.same}/${r.node}`);
console.log("\nFirst differences:");
for (const [, r] of [...rows]) for (const d of r.differ.slice(0, Number(process.env.DETAIL) || 2)) console.log("  " + d.slice(0, 240));

// The reasons, most frequent first: what to fix next
const reasons = new Map();
for (const [name, t] of node) {
  if (t.status !== "PASS") continue;
  const other = net.get(name);
  if (other && other.status === "PASS") continue;
  const why = other ? (other.status === "FAIL" ? other.why : other.status) : "did not run";
  const key = String(why ?? "").replace(/\(called from.*$/, "").replace(/\d+/g, "N").slice(0, 110);
  reasons.set(key, (reasons.get(key) ?? 0) + 1);
}
console.log("\nWhy the tests differ, most frequent first:");
for (const [why, n] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${String(n).padStart(4)}  ${why}`);

// Where the time of the compiled run goes: tests that hit the timeout, and the slowest that did not
const hung = new Set([...net.values()].filter(t => t.status === "FAIL" && /^timed out/.test(t.why ?? "")).map(t => t.name));
const times = fs.readFileSync(netFile, "utf-8").split("\n").map(l => l.match(/^TIME (\d+) (.*)$/)).filter(Boolean).map(m => ({ ms: Number(m[1]), name: m[2] }));
const sum = list => list.reduce((a, t) => a + t.ms, 0);
const finished = times.filter(t => !hung.has(t.name));
console.log("");
console.log(`Time in tests, compiled: ${(sum(times) / 1000).toFixed(0)} s over ${times.length} tests; ${hung.size} hit the timeout (${(sum(times.filter(t => hung.has(t.name))) / 1000).toFixed(0)} s). Slowest that finished:`);
for (const t of finished.sort((a, b) => b.ms - a.ms).slice(0, 10)) console.log(`  ${String(t.ms).padStart(6)} ms  ${t.name.slice(0, 150)}`);
