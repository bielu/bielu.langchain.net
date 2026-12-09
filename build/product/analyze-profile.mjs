// Where a Node CPU profile spent its time.   node analyze-profile.mjs <file.cpuprofile> [top N]
// Self time is summed per function and per area (the folder of the source file, or the package in node_modules).
import fs from "node:fs";
const [file, top = "25"] = process.argv.slice(2);
const profile = JSON.parse(fs.readFileSync(file, "utf-8"));
const byId = new Map(profile.nodes.map(n => [n.id, n]));
const self = new Map();
profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
const total = [...self.values()].reduce((a, b) => a + b, 0);

const area = url => {
  if (!url) return "(native / runtime)";
  const clean = url.replace(/^file:\/\//, "");
  const nm = clean.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (nm) return "node_modules/" + nm[1];
  const m = clean.match(/src\/TsClr\/([^/]+)\//);
  return m ? "TsClr/" + m[1] : clean.split("/").slice(-2).join("/");
};
const functions = new Map();
const areas = new Map();
for (const [id, time] of self) {
  const { callFrame: f } = byId.get(id);
  const name = `${f.functionName || "(anonymous)"}  ${f.url ? f.url.split("/").slice(-2).join("/") + ":" + (f.lineNumber + 1) : ""}`;
  functions.set(name, (functions.get(name) ?? 0) + time);
  const a = area(f.url);
  areas.set(a, (areas.get(a) ?? 0) + time);
}
const show = (title, map, n) => {
  console.log(`\n${title}`);
  for (const [name, time] of [...map].sort((a, b) => b[1] - a[1]).slice(0, n))
    console.log(`${(time / 1e6).toFixed(1).padStart(8)} s  ${(100 * time / total).toFixed(1).padStart(5)}%  ${name}`);
};
console.log(`total CPU: ${(total / 1e6).toFixed(1)} s`);
show("By area", areas, 15);
show("By function", functions, Number(top));
