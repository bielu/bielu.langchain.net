// FILES=<regex>: keep only the converted files whose path matches, in /tmp/included.txt (usage: node filter.mjs index.json)
import fs from "node:fs";
const re = new RegExp(process.env.FILES);
const index = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const keep = new Set(index.filter(i => re.test(i.file || "")).map(i => String(i.n)));
const lines = fs.readFileSync("/tmp/included.txt", "utf8").split("\n").filter(n => keep.has(n));
fs.writeFileSync("/tmp/included.txt", lines.join("\n") + "\n");
console.log("FILES matched " + lines.length + " file(s)");
