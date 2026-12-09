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
for (const [, r] of [...rows]) for (const d of r.differ.slice(0, 2)) console.log("  " + d.slice(0, 240));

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
