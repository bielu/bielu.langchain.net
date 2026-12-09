// A small stand-in for `vitest`, so that LangChain's own tests run in Node and in the compiled assembly alike.
// It prints one line per test: `PASS <name>`, `FAIL <name> :: <reason>` or `GAP <name> :: <what the harness lacks>`.
// A GAP is a limit of this file, not a result for the code under test, and is counted apart.

const suites = [];
const hooks = { beforeAll: [], afterAll: [], beforeEach: [], afterEach: [] };
const tests = [];
let current = { name: [], beforeEach: [], afterEach: [] };

class Gap extends Error {}

export function describe(name, body) {
  const outer = current;
  current = { name: [...outer.name, name], beforeEach: [...outer.beforeEach], afterEach: [...outer.afterEach] };
  try { body(); } finally { current = outer; }
}
describe.skip = () => {};
describe.each = table => (name, body) => { for (const row of table) describe(format(name, row), () => body(...[].concat(row))); };

function format(name, row) {
  const args = [].concat(row);
  let i = 0;
  return String(name).replace(/%[sdifjo]/g, () => String(i < args.length ? args[i++] : ""));
}

export function test(name, body, timeout) {
  tests.push({ name: [...current.name, name].join(" > "), body, beforeEach: current.beforeEach, afterEach: current.afterEach });
}
test.skip = () => {};
test.todo = () => {};
test.only = test;
test.concurrent = test;
test.each = table => (name, body) => { for (const row of table) test(format(name, row), () => body(...[].concat(row))); };
export const it = test;

export function beforeEach(fn) { current.beforeEach.push(fn); }
export function afterEach(fn) { current.afterEach.push(fn); }
export function beforeAll(fn) { hooks.beforeAll.push(fn); }
export function afterAll(fn) { hooks.afterAll.push(fn); }

// --- equality ---------------------------------------------------------------------------------

function isObject(x) { return x !== null && typeof x === "object"; }

function equals(a, b, strict) {
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof RegExp && b instanceof RegExp) return String(a) === String(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || !equals(v, b.get(k), strict)) return false;
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }
  const keys = o => Object.keys(o).filter(k => strict || o[k] !== undefined);
  const ka = keys(a), kb = keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !equals(a[k], b[k], strict)) return false;
  return true;
}

function matches(actual, expected) {
  if (expected && typeof expected.asymmetricMatch === "function") return expected.asymmetricMatch(actual);
  if (!isObject(expected) || !isObject(actual)) return Object.is(actual, expected);
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => matches(actual[i], e));
  return Object.keys(expected).every(k => matches(actual[k], expected[k]));
}

const show = v => {
  try { return typeof v === "string" ? JSON.stringify(v) : typeof v === "function" ? "[function]" : JSON.stringify(v) ?? String(v); } catch { return String(v); }
};

// --- expect -----------------------------------------------------------------------------------

function fail(message) { throw new Error(message); }

function matchersFor(actual, negate, how) {
  const check = (pass, message) => { if (pass === negate) fail((negate ? "not " : "") + message); };
  const thrown = () => {
    if (typeof actual !== "function") fail("expected a function to call");
    try { actual(); } catch (e) { return { error: e }; }
    return { error: undefined };
  };
  const errorMatches = (error, expected) => {
    if (expected === undefined) return true;
    if (typeof expected === "string") return String(error && error.message).includes(expected);
    if (expected instanceof RegExp) return expected.test(String(error && error.message));
    if (typeof expected === "function") return error instanceof expected;
    if (expected instanceof Error) return error && error.message === expected.message;
    throw new Gap("toThrow argument");
  };
  return {
    toBe: e => check(Object.is(actual, e), `expected ${show(actual)} to be ${show(e)}`),
    toEqual: e => check(equals(actual, e, false), `expected ${show(actual)} to equal ${show(e)}`),
    toStrictEqual: e => check(equals(actual, e, true), `expected ${show(actual)} to strictly equal ${show(e)}`),
    toBeDefined: () => check(actual !== undefined, "expected a defined value"),
    toBeUndefined: () => check(actual === undefined, `expected undefined, got ${show(actual)}`),
    toBeNull: () => check(actual === null, `expected null, got ${show(actual)}`),
    toBeTruthy: () => check(Boolean(actual), `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toBeNaN: () => check(Number.isNaN(actual), `expected ${show(actual)} to be NaN`),
    toBeInstanceOf: c => check(actual instanceof c, `expected ${show(actual)} to be an instance of ${c && c.name}`),
    toContain: e => check(typeof actual === "string" ? actual.includes(e) : Array.from(actual).includes(e), `expected ${show(actual)} to contain ${show(e)}`),
    toContainEqual: e => check(Array.from(actual).some(x => equals(x, e, false)), `expected ${show(actual)} to contain ${show(e)}`),
    toHaveLength: n => check(actual != null && actual.length === n, `expected length ${n}, got ${actual && actual.length}`),
    toMatch: e => check(typeof e === "string" ? String(actual).includes(e) : e.test(String(actual)), `expected ${show(actual)} to match ${String(e)}`),
    toMatchObject: e => check(matches(actual, e), `expected ${show(actual)} to match object ${show(e)}`),
    toHaveProperty: (path, ...rest) => {
      let target = actual, found = true;
      for (const part of Array.isArray(path) ? path : String(path).split(".")) {
        if (target != null && part in Object(target)) target = target[part]; else { found = false; break; }
      }
      check(found && (rest.length === 0 || rest[0] === undefined || equals(target, rest[0], false)), `expected property ${show(path)}`);
    },
    toBeGreaterThan: n => check(actual > n, `expected ${show(actual)} > ${n}`),
    toBeGreaterThanOrEqual: n => check(actual >= n, `expected ${show(actual)} >= ${n}`),
    toBeLessThan: n => check(actual < n, `expected ${show(actual)} < ${n}`),
    toBeLessThanOrEqual: n => check(actual <= n, `expected ${show(actual)} <= ${n}`),
    toBeCloseTo: (n, digits = 2) => check(Math.abs(actual - n) < Math.pow(10, -digits) / 2, `expected ${actual} close to ${n}`),
    toThrow: e => { const { error } = thrown(); check(error !== undefined && errorMatches(error, e), `expected a throw${error ? ", got " + show(error.message) : ""}`); },
    toThrowError: e => { const { error } = thrown(); check(error !== undefined && errorMatches(error, e), `expected a throw${error ? ", got " + show(error.message) : ""}`); },
  };
}

function expectation(actual, negate, how) {
  const matchers = matchersFor(actual, negate, how);
  return new Proxy({}, {
    get(_, name) {
      if (name === "not") return expectation(actual, !negate, how);
      if (name === "resolves" || name === "rejects") {
        const mode = name;
        return new Proxy({}, { get: (__, matcher) => async (...args) => {
          let value, error, threw = false;
          try { value = await actual; } catch (e) { threw = true; error = e; }
          if (mode === "resolves") { if (threw) fail("expected to resolve, rejected with " + show(error && error.message)); return expectation(value, negate)[matcher](...args); }
          if (!threw) fail("expected to reject, resolved with " + show(value));
          if (matcher === "toThrow" || matcher === "toThrowError") {
            const wrapped = () => { throw error; };
            return expectation(wrapped, negate)[matcher](...args);
          }
          return expectation(error, negate)[matcher](...args);
        } });
      }
      const matcher = matchers[name];
      if (!matcher) throw new Gap("matcher " + String(name));
      return matcher;
    },
  });
}

export function expect(actual) { return expectation(actual, false); }
expect.any = c => ({ asymmetricMatch: v => (c === String ? typeof v === "string" : c === Number ? typeof v === "number" : c === Boolean ? typeof v === "boolean" : v instanceof c) });
expect.anything = () => ({ asymmetricMatch: v => v !== null && v !== undefined });
expect.objectContaining = o => ({ asymmetricMatch: v => isObject(v) && Object.keys(o).every(k => matches(v[k], o[k])) });
expect.arrayContaining = a => ({ asymmetricMatch: v => Array.isArray(v) && a.every(x => v.some(y => equals(x, y, false))) });
expect.stringContaining = s => ({ asymmetricMatch: v => typeof v === "string" && v.includes(s) });
expect.assertions = () => {};
expect.hasAssertions = () => {};

// `vi` is only partly there: anything else is a gap
export const vi = new Proxy({}, { get: (_, name) => { throw new Gap("vi." + String(name)); } });

// --- run --------------------------------------------------------------------------------------

export async function run() {
  const counts = { PASS: 0, FAIL: 0, GAP: 0 };
  const line = (kind, name, why) => {
    counts[kind]++;
    console.log(kind + " " + name + (why ? " :: " + String(why).split("\n")[0].slice(0, 160) : ""));
  };
  // Tests named here crashed or hung the runtime before; the driver skips them and records them as failures
  const skipped = new Set(JSON.parse((typeof process !== "undefined" && process.env.CONFORMANCE_SKIP) || "[]"));
  const withTimeout = (work, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out after " + ms + " ms")), ms);
    Promise.resolve(work).then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
  for (const hook of hooks.beforeAll) await hook();
  for (const t of tests) {
    if (skipped.has(t.name)) continue;
    // The last START in the output names the test that was running if the process dies
    console.log("START " + t.name);
    const began = Date.now();
    try {
      await withTimeout((async () => {
        for (const hook of t.beforeEach) await hook();
        await t.body();
        for (const hook of t.afterEach) await hook();
      })(), 3000);
      line("PASS", t.name);
    } catch (e) {
      if (e instanceof Gap) line("GAP", t.name, e.message);
      else line("FAIL", t.name, e && e.message);
    }
    console.log("TIME " + (Date.now() - began) + " " + t.name);
  }
  for (const hook of hooks.afterAll) await hook();
  console.log(`TOTAL ${tests.length} PASS ${counts.PASS} FAIL ${counts.FAIL} GAP ${counts.GAP}`);
}

let currentFile = "";
/** Puts the name of the test file in front of the names of its tests, and starts its suite stack afresh */
export function setFile(file) {
  currentFile = file;
  current = { name: [file], beforeEach: [], afterEach: [] };
}
