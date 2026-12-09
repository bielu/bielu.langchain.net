// Compiles every JavaScript file of the LangChain SDK, then every package as a
// whole, and writes a report of what failed and why.
// Runs inside the TsClr checkout:
//   node -r ts-node/register/transpile-only report.ts <npm project dir> <ilasm> <report.md>
import { execFileSync, fork } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { compile } from "./src/TsClr/compiler";

interface Pkg { name: string; version: string; files: string[] }
interface Job { id: number; label: string; files: string[]; ilasm: string; standIns: boolean }
interface Result { id: number; stage: "ok" | "compile" | "assemble"; causes: string[]; messages: Record<string, string>; todos: string[]; standIn?: boolean }

const unique = (items: string[]) => [...new Set(items)];

/** The message as reported, with only the temporary and build paths removed */
function withoutPaths(message: string): string {
  return message.replace(/\/(tmp|work)\/[^\s:'")]+/g, "<path>").trim().slice(0, 240);
}

/** Records a cause under its grouping key and keeps the first full message for it */
function note(result: Result, message: string, suffix = ""): void {
  const cause = normalise(message) + suffix;
  if (!result.causes.includes(cause)) result.causes.push(cause);
  result.messages[cause] ??= withoutPaths(message);
}

/** Removes the parts of a message that differ between occurrences of one problem */
function normalise(message: string): string {
  return withoutPaths(message)
    .replace(/(['"`]).*?\1/g, "<name>")
    .replace(/\bIL_\w+|\b\d+\b/g, "N")
    .trim()
    .slice(0, 200);
}

/**
 * Runs ilasm and returns its errors. A relative import of a file outside the
 * compilation becomes a reference to a class that does not exist; with standIns
 * an empty class is added for each, so that one file can be measured alone.
 */
function assemble(ilasm: string, source: string, out: string, standIns: boolean): string[] {
  const added = new Set<string>();
  for (;;) {
    try {
      execFileSync(ilasm, ["-dll", "-quiet", `-output=${path.join(out, "Report.dll")}`, source], { stdio: "pipe", maxBuffer: 64 << 20 });
      return [];
    } catch (err: any) {
      const lines = `${err.stdout ?? ""}
${err.stderr ?? ""}`.split("\n");
      const missing = standIns
        ? unique(lines.map(l => /Reference to undefined class '(\.[^']*)'/.exec(l)?.[1] ?? "")).filter(n => n && !added.has(n))
        : [];
      if (missing.length > 0) {
        for (const name of missing) {
          added.add(name);
          fs.appendFileSync(source, `
.class public auto ansi '${name}' extends [System.Runtime]System.Object {}
`);
        }
        continue;
      }
      const errors = unique(lines.filter(l => /error/i.test(l) && !/\*{3,}|error code=/.test(l))
        .map(l => l.replace(/^.*?error\s*(--)?\s*:?\s*/i, "").trim())).filter(Boolean);
      return errors.length > 0 ? errors : ["ilasm failed without an error line"];
    }
  }
}

function run(job: Job): Result {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "job-"));
  const result: Result = { id: job.id, stage: "ok", causes: [], messages: {}, todos: [] };
  try {
    let il: string;
    try {
      const compiled = compile({
        inputFiles: job.files, assemblyName: "Report", outputDir: out, packageName: "report", lowerAsync: true,
      });
      const lowering = compiled.diagnostics.filter(d => d.includes("lowering failed"));
      if (lowering.length > 0) {
        lowering.forEach(d => note(result, d.slice(d.indexOf("async lowering"))));
        return { ...result, stage: "compile" };
      }
      il = compiled.il;
    } catch (err: any) {
      const frame = /src[\\/]TsClr[\\/]([\w\\/.-]+?\.ts):(\d+)/.exec(err.stack ?? "");
      const where = frame ? ` (${frame[1]}:${frame[2]})` : "";
      note(result, String(err.message).split("\n")[0], where);
      return { ...result, stage: "compile" };
    }
    // The compiler writes a comment where it cannot emit something and carries on,
    // so the assembly is valid but does not do what the source says
    // Dynamic import() and import.meta compile to stand-ins, recognisable by these strings
    result.standIn = il.includes("Dynamic import is not supported by compiled code") || il.includes("file:///tsclr-compiled-module");
    result.todos = unique([...il.matchAll(/\/\/ TODO(?: expression)?: (\w+)/g)].map(m => m[1]));
    const source = path.join(out, "Report.il");
    fs.writeFileSync(source, il);
    const errors = assemble(job.ilasm, source, out, job.standIns);
    if (errors.length > 0) {
      result.stage = "assemble";
      errors.slice(0, 5).forEach(e => note(result, e));
    }
    return result;
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

/** Runs jobs in child processes, so a hang or crash costs one job and not the report */
function runAll(jobs: Job[], workers: number, timeoutMs: number): Promise<Result[]> {
  const results: Result[] = [];
  let next = 0;
  const lane = (): Promise<void> => new Promise(done => {
    let child: ReturnType<typeof fork> | undefined;
    const take = () => {
      if (next >= jobs.length) { child?.kill(); return done(); }
      const job = jobs[next++];
      if (!child) {
        child = fork(__filename, ["--worker"], {
          execArgv: [...process.execArgv, "--max-old-space-size=1536", "--stack-size=4000"], silent: true,
        });
        child.stdout!.resume();
        child.stderr!.resume();
      }
      const current = child;
      const finish = (result: Result, discard: boolean) => {
        clearTimeout(timer);
        current.removeAllListeners("message");
        current.removeAllListeners("exit");
        if (discard) { current.kill("SIGKILL"); child = undefined; }
        results[job.id] = result;
        console.log(`${result.stage.padEnd(8)} ${job.label}`);
        take();
      };
      const lost = (cause: string) => finish({ id: job.id, stage: "compile", causes: [cause], messages: {}, todos: [] }, true);
      const timer = setTimeout(() => lost(`timed out after ${timeoutMs / 1000} s`), timeoutMs);
      current.once("message", message => finish(message as Result, false));
      current.once("exit", (code, signal) => lost(`compiler process died (${signal ?? code})`));
      current.send(job);
    };
    take();
  });
  return Promise.all(Array.from({ length: workers }, lane)).then(() => results);
}

/** The ES module build of each installed package */
function findPackages(project: string): Pkg[] {
  const lock = JSON.parse(fs.readFileSync(path.join(project, "package-lock.json"), "utf-8"));
  return Object.keys(lock.packages).filter(Boolean).sort().map(key => {
    const root = path.join(project, key);
    const found: string[] = [];
    (function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== "node_modules") walk(full); }
        else found.push(full);
      }
    })(root);
    const js = found.filter(f => f.endsWith(".js"));
    const mjs = found.filter(f => f.endsWith(".mjs"));
    // Packages that ship both builds mark the ES one with .mjs
    const files = (mjs.length * 2 >= js.length && mjs.length > 0 ? mjs : js).sort();
    return { name: key.replace(/^node_modules\//, "").replace(/\/node_modules\//g, " > "), version: lock.packages[key].version, files };
  }).filter(p => p.files.length > 0);
}

/** Inline code in the report */
const code = (text: string) => "`" + text.replace(/`/g, "'") + "`";

function table(header: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.map(c => String(c).replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

interface Measure { label: string; done: number; total: number; measured: boolean; standIns?: number }

/** Counts the rows of the milestone table in PLAN.md, and those marked (done) */
function milestones(planFile: string): Measure {
  const rows = fs.readFileSync(planFile, "utf-8").split("\n").filter(l => /^\| \d+ \| \*\*/.test(l));
  if (rows.length === 0) throw new Error(`no milestones found in ${planFile}`);
  return { label: "Milestones", done: rows.filter(l => l.includes("(done)")).length, total: rows.length, measured: true };
}

/** One bar per measure. Percentages round down, so 100% means all of it. */
function progressSvg(measures: Measure[]): string {
  const rows = measures.map((m, i) => {
    const percent = m.measured ? Math.floor(100 * m.done / m.total) : 0;
    const value = m.measured ? `${percent}% (${m.done} of ${m.total})${m.standIns ? `, ${m.standIns} with stand-ins` : ""}` : "not measured";
    const y = 12 + i * 30;
    return [
      `<text x="12" y="${y + 13}">${m.label}</text>`,
      `<rect x="190" y="${y}" width="300" height="18" rx="4" fill="#d0d7de"/>`,
      percent > 0 ? `<rect x="190" y="${y}" width="${3 * percent}" height="18" rx="4" fill="#2da44e"/>` : "",
      `<text x="502" y="${y + 13}">${value}</text>`,
    ].join("");
  });
  const height = 18 + measures.length * 30;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="${height}" font-family="sans-serif" font-size="13" fill="#1f2328">`,
    `<rect width="780" height="${height}" rx="6" fill="#ffffff"/>`,
    ...rows,
    "</svg>",
    "",
  ].join("\n");
}

async function main(project: string, ilasm: string, reportFile: string) {
  const packages = findPackages(project);
  const relative = (file: string) => path.relative(path.join(project, "node_modules"), file);

  const files = packages.flatMap(p => p.files.map(file => ({ pkg: p, file })));
  const fileResults = await runAll(
    files.map((f, id) => ({ id, label: relative(f.file), files: [f.file], ilasm, standIns: true })), 4, 120_000);
  const packageResults = await runAll(
    packages.map((p, id) => ({ id, label: `package ${p.name}`, files: p.files, ilasm, standIns: false })), 2, 600_000);

  const rows = packages.map((p, i) => {
    const own = fileResults.filter((_, j) => files[j].pkg === p);
    const whole = packageResults[i];
    return {
      p, whole,
      clean: own.filter(r => r.stage === "ok" && r.todos.length === 0).length,
      standIn: own.filter(r => r.stage === "ok" && r.standIn).length,
      todo: own.filter(r => r.stage === "ok" && r.todos.length > 0).length,
      compile: own.filter(r => r.stage === "compile").length,
      assemble: own.filter(r => r.stage === "assemble").length,
    };
  }).sort((a, b) => b.p.files.length - a.p.files.length);
  const total = (key: "clean" | "standIn" | "todo" | "compile" | "assemble") => rows.reduce((sum, r) => sum + r[key], 0);

  const causes = new Map<string, { stage: string; message: string; files: string[] }>();
  const add = (stage: string, cause: string, message: string, file: string) => {
    const key = `${stage}\0${cause}`;
    if (!causes.has(key)) causes.set(key, { stage, message, files: [] });
    causes.get(key)!.files.push(file);
  };
  fileResults.forEach((r, i) => {
    r.causes.forEach(c => add(r.stage, c, r.messages[c] ?? c, relative(files[i].file)));
    r.todos.forEach(t => add("silently skipped", t, t, relative(files[i].file)));
  });

  const report = [
    "# Whole-SDK build report",
    "",
    "Generated by `sh build/report/run.sh`; do not edit by hand.",
    `Compiler: bielu/TsClr \`${process.env.TSCLR_COMMIT}\`. Packages: \`build/report/package-lock.json\`.`,
    "",
    "**This measures whether code compiles and assembles, not whether it runs.** `ilasm` does not verify",
    "the IL, so a file counted here as clean can still fail when loaded or return wrong results.",
    "Each file is compiled on its own, with empty stand-ins for the files it imports; the whole-package",
    "column compiles all files of a package together, without stand-ins.",
    "",
    "**Stand-ins:** dynamic `import()` compiles to a promise that rejects, and `import.meta` has a placeholder `url`.",
    "Code that reaches either does not do what it does in Node.",
    "",
    `## Summary: ${total("clean")} of ${files.length} files build cleanly`,
    "",
    table(["Package", "Version", "Files", "Clean", "Of which with stand-ins", "Silently skipped code", "Compile fails", "Assembly fails", "Whole package"],
      [
        ...rows.map(r => [r.p.name, r.p.version, r.p.files.length, r.clean, r.standIn, r.todo, r.compile, r.assemble,
          r.whole.stage !== "ok" ? `${r.whole.stage} fails` : r.whole.todos.length ? "assembles, code skipped" : r.whole.standIn ? "assembles, with stand-ins" : "assembles"]),
        ["**Total**", "", files.length, total("clean"), total("standIn"), total("todo"), total("compile"), total("assemble"), ""],
      ]),
    "",
    "## Causes in single files",
    "",
    "A file can appear under several causes.",
    "",
    table(["Stage", "Cause", "Files", "Example file", "Example message"],
      [...causes].sort(([a, x], [b, y]) => y.files.length - x.files.length || a.localeCompare(b))
        .map(([key, v]) => [v.stage, code(key.split("\0")[1]), v.files.length, v.files[0], code(v.message)])),
    "",
    "## Whole-package failures",
    "",
    "The compiler stops at its first error, so a package may have further problems behind the one shown.",
    "",
    ...rows.filter(r => r.whole.stage !== "ok").flatMap(r =>
      [`- **${r.p.name}** (${r.whole.stage}): ${r.whole.causes.map(c => code(r.whole.messages[c] ?? c)).join("; ")}`]),
    "",
    "## Files that do not build cleanly",
    "",
    ...fileResults.flatMap((r, i) => r.stage === "ok" && r.todos.length === 0 ? []
      : [`- \`${relative(files[i].file)}\`: ${r.stage === "ok" ? `skipped ${r.todos.join(", ")}` : `${r.stage} fails`}`]),
    "",
  ].join("\n");
  fs.writeFileSync(reportFile, report);

  // Loading and behaviour are measured by spike/load and build/conformance; their latest results are kept in docs/measured.json
  const measured = fs.existsSync("/plan/measured.json") ? JSON.parse(fs.readFileSync("/plan/measured.json", "utf-8")) : {};
  const fromFile = (key: string, label: string): Measure => measured[key]
    ? { label: measured[key].label ?? label, done: measured[key].done, total: measured[key].total, measured: true }
    : { label, done: 0, total: 1, measured: false };
  fs.writeFileSync(path.join(path.dirname(reportFile), "progress.svg"), progressSvg([
    milestones(process.env.PLAN_FILE!),
    { label: "Files that build", done: total("clean"), total: files.length, measured: true, standIns: total("standIn") },
    { label: "Packages that build whole", done: rows.filter(r => r.whole.stage === "ok" && r.whole.todos.length === 0).length, total: rows.length, measured: true, standIns: rows.filter(r => r.whole.stage === "ok" && r.whole.standIn).length },
    fromFile("load", "Modules that load"),
    fromFile("behave", "Tests that pass compiled"),
  ]));
}

if (process.argv[2] === "--worker") {
  process.on("message", job => process.send!(run(job as Job)));
} else {
  const [project, ilasm, reportFile] = process.argv.slice(2);
  main(project, ilasm, reportFile).catch(err => { console.error(err); process.exit(1); });
}
