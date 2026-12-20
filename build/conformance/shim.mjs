// A small stand-in for `vitest`, so that LangChain's own tests run in Node and in the compiled assembly alike.
// It prints one line per test: `PASS <name>`, `FAIL <name> :: <reason>` or `GAP <name> :: <what the harness lacks>`.
// A GAP is a limit of this file, not a result for the code under test, and is counted apart.

const suites = [];
const registered = [];
let currentFile = "";
// beforeAll and afterAll, per test file: several files share one process
const fileHooks = new Map();
const hooksOf = file => { if (!fileHooks.has(file)) fileHooks.set(file, { beforeAll: [], afterAll: [] }); return fileHooks.get(file); };
let current = { name: [], beforeEach: [], afterEach: [] };

export class Gap extends Error {}

export function describe(name, body) {
  const outer = current;
  current = { name: [...outer.name, name], beforeEach: [...outer.beforeEach], afterEach: [...outer.afterEach] };
  try { body(); } finally { current = outer; }
}
describe.skip = () => {};
describe.only = describe;
describe.skipIf = condition => (condition ? describe.skip : describe);
describe.runIf = condition => (condition ? describe : describe.skip);
describe.each = table => (name, body) => { for (const row of table) describe(format(name, row), () => body(...[].concat(row))); };

function format(name, row) {
  const args = [].concat(row);
  let i = 0;
  // $channel.name reads a property of a row that is an object
  const read = path => path.split(".").reduce((value, key) => (value === null || value === undefined ? value : value[key]), args[0]);
  return String(name)
    .replace(/\$([A-Za-z_][\w.]*)/g, (whole, path) => (isObject(args[0]) && path.split(".")[0] in args[0] ? String(read(path)) : whole))
    .replace(/%[sdifjo]/g, () => { const arg = i < args.length ? args[i++] : ""; return isObject(arg) || typeof arg === "function" ? show(arg) : String(arg); });
}

const names = new Map();
/** test(name, body, timeout) or test(name, options, body) */
export function test(name, body, third) {
  let timeout = third;
  if (typeof body !== "function") { timeout = body && body.timeout; body = third; }
  if (typeof timeout === "object" && timeout !== null) timeout = timeout.timeout;
  let full = [...current.name, name].join(" > ");
  // The results are compared by name, so a name that comes back gets a number
  const seen = (names.get(full) || 0) + 1;
  names.set(full, seen);
  if (seen > 1) full += " #" + seen;
  registered.push({ name: full, body, timeout, file: currentFile, beforeEach: current.beforeEach, afterEach: current.afterEach });
}
test.skip = () => {};
test.todo = () => {};
test.only = test;
test.skipIf = condition => (condition ? test.skip : test);
test.runIf = condition => (condition ? test : test.skip);
test.concurrent = test;
test.each = table => (name, body) => { for (const row of table) test(format(name, row), () => body(...[].concat(row))); };
export const it = test;

export function beforeEach(fn) { current.beforeEach.push(fn); }
export function afterEach(fn) { current.afterEach.push(fn); }
export function beforeAll(fn) { hooksOf(currentFile).beforeAll.push(fn); }
export function afterAll(fn) { hooksOf(currentFile).afterAll.push(fn); }

// --- equality ---------------------------------------------------------------------------------

function isObject(x) { return x !== null && typeof x === "object"; }

const isAsymmetric = x => x !== null && x !== undefined && typeof x === "object" && typeof x.asymmetricMatch === "function";

function equals(a, b, strict) {
  if (isAsymmetric(b)) return Boolean(b.asymmetricMatch(a));
  if (isAsymmetric(a)) return Boolean(a.asymmetricMatch(b));
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof RegExp && b instanceof RegExp) return String(a) === String(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== b.length) return false;
  if (a instanceof Error && b instanceof Error && (a.name !== b.name || a.message !== b.message)) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) { if (b.has(k) ? !equals(v, b.get(k), strict) : ![...b].some(([bk, bv]) => equals(k, bk, strict) && equals(v, bv, strict))) return false; }
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v) && ![...b].some(x => equals(v, x, strict))) return false;
    return true;
  }
  const keys = o => Object.keys(o).filter(k => strict || o[k] !== undefined);
  const ka = keys(a), kb = keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !equals(a[k], b[k], strict)) return false;
  return true;
}

function matches(actual, expected) {
  if (isAsymmetric(expected)) return Boolean(expected.asymmetricMatch(actual));
  if (!isObject(expected) || !isObject(actual)) return Object.is(actual, expected);
  if (expected instanceof Map || expected instanceof Set || expected instanceof Date || expected instanceof RegExp || expected instanceof Error) return equals(actual, expected, false);
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => matches(actual[i], e));
  return Object.keys(expected).every(k => matches(actual[k], expected[k]));
}

const show = v => {
  try { return typeof v === "string" ? JSON.stringify(v) : typeof v === "function" ? "[function]" : JSON.stringify(v) ?? String(v); } catch { return String(v); }
};

/** How vitest writes a value in a snapshot, for what data holds */
function snapshot(value, indent = "") {
  const inner = indent + "  ";
  const list = (open, items, close) => (items.length === 0 ? open + close : open + "\n" + items.map(i => inner + i + ",\n").join("") + indent + close);
  if (typeof value === "string") return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  if (typeof value === "function") return "[Function" + (value.mock ? " mock" : value.name ? " " + value.name : "") + "]";
  if (Array.isArray(value)) return list("[", value.map(v => snapshot(v, inner)), "]");
  if (!isObject(value)) return String(value);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Gap("snapshot of a " + (prototype.constructor && prototype.constructor.name));
  return list("{", Object.keys(value).sort().map(k => snapshot(k) + ": " + snapshot(value[k], inner)), "}");
}
/** An inline snapshot is indented like the code around it */
function unindented(text) {
  const lines = text.split("\n");
  if (lines.length < 2) return text;
  const [margin] = /^ */.exec(lines[1]);
  return lines.slice(1, -1).map(l => (l.startsWith(margin) ? l.slice(margin.length) : l)).join("\n");
}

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
    if (isAsymmetric(expected)) return Boolean(expected.asymmetricMatch(error));
    if (isObject(expected)) return matches(error, expected);
    throw new Gap("toThrow argument");
  };
  const calls = () => {
    if (!actual || !actual.mock) fail("expected a mock function");
    return actual.mock.calls;
  };
  const called = (list, args) => list.some(c => equals(c, args, false));
  return {
    toHaveBeenCalled: () => check(calls().length > 0, "expected the mock to have been called"),
    toHaveBeenCalledOnce: () => check(calls().length === 1, `expected 1 call, got ${calls().length}`),
    toHaveBeenCalledTimes: n => check(calls().length === n, `expected ${n} calls, got ${calls().length}`),
    toHaveBeenCalledWith: (...args) => check(called(calls(), args), `expected a call with ${show(args)}, got ${show(calls())}`),
    toHaveBeenCalledExactlyOnceWith: (...args) => check(calls().length === 1 && called(calls(), args), `expected one call with ${show(args)}, got ${show(calls())}`),
    toHaveBeenLastCalledWith: (...args) => check(called(calls().slice(-1), args), `expected the last call with ${show(args)}, got ${show(calls())}`),
    toHaveBeenNthCalledWith: (n, ...args) => check(called(calls().slice(n - 1, n), args), `expected call ${n} with ${show(args)}, got ${show(calls())}`),
    toBeTypeOf: type => check(typeof actual === type, `expected a ${type}, got ${typeof actual}`),
    toSatisfy: predicate => check(Boolean(predicate(actual)), `expected ${show(actual)} to satisfy the predicate`),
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
    toMatchInlineSnapshot: text => {
      if (text === undefined) throw new Gap("an inline snapshot without text");
      check(snapshot(actual) === unindented(text), `expected ${snapshot(actual)} to match the snapshot`);
    },
    toThrow: e => { const { error } = thrown(); check(error !== undefined && errorMatches(error, e), `expected a throw${error ? ", got " + show(error.message) : ""}`); },
    toThrowError: e => { const { error } = thrown(); check(error !== undefined && errorMatches(error, e), `expected a throw${error ? ", got " + show(error.message) : ""}`); },
  };
}

// What expect.extend added
const extended = {};

function expectation(actual, negate, how) {
  const matchers = matchersFor(actual, negate, how);
  return new Proxy({}, {
    get(_, name) {
      if (name === "not") return expectation(actual, !negate, how);
      if (name === "resolves" || name === "rejects") {
        const mode = name;
        return new Proxy({}, { get: (__, matcher) => async (...args) => {
          let value, error, threw = false;
          try { value = await (mode === "rejects" && typeof actual === "function" ? actual() : actual); } catch (e) { threw = true; error = e; }
          if (mode === "resolves") { if (threw) fail("expected to resolve, rejected with " + show(error && error.message)); return expectation(value, negate)[matcher](...args); }
          if (!threw) fail("expected to reject, resolved with " + show(value));
          if (matcher === "toThrow" || matcher === "toThrowError") {
            const wrapped = () => { throw error; };
            return expectation(wrapped, negate)[matcher](...args);
          }
          return expectation(error, negate)[matcher](...args);
        } });
      }
      if (extended[name]) return (...args) => {
        const settle = result => { if (Boolean(result.pass) === negate) fail(String(typeof result.message === "function" ? result.message() : name)); };
        const result = extended[name].call({ equals: (a, b) => equals(a, b, false), isNot: negate }, actual, ...args);
        return result && typeof result.then === "function" ? result.then(settle) : settle(result);
      };
      const matcher = matchers[name];
      if (!matcher) throw new Gap("matcher " + String(name));
      return matcher;
    },
  });
}

export function expect(actual) { return expectation(actual, false); }
expect.any = c => ({ asymmetricMatch: v => (c === String ? typeof v === "string" : c === Number ? typeof v === "number" : c === Boolean ? typeof v === "boolean" : c === Function ? typeof v === "function" : c === Object ? isObject(v) : c === BigInt ? typeof v === "bigint" : c === Symbol ? typeof v === "symbol" : v instanceof c) });
expect.anything = () => ({ asymmetricMatch: v => v !== null && v !== undefined });
expect.objectContaining = o => ({ asymmetricMatch: v => isObject(v) && Object.keys(o).every(k => matches(v[k], o[k])) });
expect.arrayContaining = a => ({ asymmetricMatch: v => Array.isArray(v) && a.every(x => v.some(y => equals(x, y, false))) });
expect.stringContaining = s => ({ asymmetricMatch: v => typeof v === "string" && v.includes(s) });
expect.stringMatching = r => ({ asymmetricMatch: v => typeof v === "string" && (typeof r === "string" ? v.includes(r) : new RegExp(r.source, r.flags.replace("g", "")).test(v)) });
expect.not = {
  objectContaining: o => ({ asymmetricMatch: v => !expect.objectContaining(o).asymmetricMatch(v) }),
  arrayContaining: a => ({ asymmetricMatch: v => !expect.arrayContaining(a).asymmetricMatch(v) }),
  stringContaining: s => ({ asymmetricMatch: v => !expect.stringContaining(s).asymmetricMatch(v) }),
};
expect.extend = matchers => { for (const name of Object.keys(matchers)) extended[name] = matchers[name]; };
expect.soft = expect; // stops at the first failure instead of collecting them; the verdict is the same
// Asks again until the assertion holds
expect.poll = (read, { timeout = 1000, interval = 50 } = {}) => new Proxy({}, { get: (_, matcher) => async (...args) => {
  const until = Date.now() + timeout;
  for (;;) {
    try { return expect(await read())[matcher](...args); } catch (e) { if (Date.now() > until) throw e; }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
} });
expect.fail = message => fail(message || "expect.fail()");
expect.unreachable = message => fail(message || "expected not to get here");
expect.assertions = () => {};
expect.hasAssertions = () => {};

// Types are gone by the time a test runs: every type assertion passes
const typeAssertion = new Proxy(() => {}, { get: () => typeAssertion, apply: () => typeAssertion });
export const expectTypeOf = () => typeAssertion;
export const assertType = () => {};

// --- mocks ------------------------------------------------------------------------------------

const spies = [];
const mocks = [];

function makeMock(implementation) {
  let base = implementation;
  let once = [];
  const state = { calls: [], results: [], instances: [], contexts: [], invocationCallOrder: [] };
  const mock = function (...args) {
    state.calls.push(args);
    state.instances.push(this);
    state.contexts.push(this);
    state.invocationCallOrder.push(++makeMock.order);
    const run = once.length > 0 ? once.shift() : base;
    const result = { type: "incomplete", value: undefined };
    state.results.push(result);
    try {
      result.value = run ? (new.target ? Reflect.construct(run, args, new.target) : run.apply(this, args)) : undefined;
      result.type = "return";
      return result.value;
    } catch (e) {
      result.type = "throw";
      result.value = e;
      throw e;
    }
  };
  mock.mock = state;
  mock.mockImplementation = fn => { base = fn; return mock; };
  mock.mockImplementationOnce = fn => { once.push(fn); return mock; };
  mock.mockReturnValue = v => mock.mockImplementation(() => v);
  mock.mockReturnValueOnce = v => mock.mockImplementationOnce(() => v);
  mock.mockReturnThis = () => mock.mockImplementation(function () { return this; });
  mock.mockResolvedValue = v => mock.mockImplementation(async () => v);
  mock.mockResolvedValueOnce = v => mock.mockImplementationOnce(async () => v);
  mock.mockRejectedValue = v => mock.mockImplementation(async () => { throw v; });
  mock.mockRejectedValueOnce = v => mock.mockImplementationOnce(async () => { throw v; });
  mock.mockClear = () => { for (const key of Object.keys(state)) state[key].length = 0; return mock; };
  mock.mockReset = () => { mock.mockClear(); once = []; base = implementation; return mock; };
  mock.mockRestore = () => mock.mockReset();
  mock.getMockImplementation = () => base;
  mocks.push(mock);
  return mock;
}
makeMock.order = 0;

const savedEnv = new Map();
const savedGlobals = new Map();
const viMembers = {
  fn: implementation => makeMock(implementation),
  mocked: x => x,
  useRealTimers: () => vi, // fake ones are a gap, so the timers are always real
  isMockFunction: x => typeof x === "function" && Boolean(x.mock),
  spyOn: (target, name, access) => {
    if (access) throw new Gap("vi.spyOn of a getter or setter");
    const original = target[name];
    if (original && original.mock) return original;
    const own = Object.prototype.hasOwnProperty.call(target, name);
    const spy = makeMock(original);
    target[name] = spy;
    spy.mockRestore = () => { spy.mockReset(); if (own) target[name] = original; else delete target[name]; return spy; };
    spies.push(spy);
    return spy;
  },
  restoreAllMocks: () => { for (const spy of spies.splice(0)) spy.mockRestore(); return vi; },
  clearAllMocks: () => { for (const mock of mocks) mock.mockClear(); return vi; },
  resetAllMocks: () => { for (const mock of mocks) mock.mockReset(); return vi; },
  stubEnv: (name, value) => {
    if (!savedEnv.has(name)) savedEnv.set(name, process.env[name]);
    if (value === undefined) delete process.env[name]; else process.env[name] = String(value);
    return vi;
  },
  stubGlobal: (name, value) => {
    if (!savedGlobals.has(name)) savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
    return vi;
  },
  unstubAllGlobals: () => {
    for (const [name, property] of savedGlobals) { if (property) Object.defineProperty(globalThis, name, property); else delete globalThis[name]; }
    savedGlobals.clear();
    return vi;
  },
  waitFor: async (check, options = {}) => {
    const { timeout = 1000, interval = 50 } = typeof options === "number" ? { timeout: options } : options;
    const until = Date.now() + timeout;
    for (;;) {
      try { return await check(); } catch (e) { if (Date.now() > until) throw e; }
      await new Promise(resolve => setTimeout(resolve, interval));
    }
  },
  unstubAllEnvs: () => {
    for (const [name, value] of savedEnv) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    savedEnv.clear();
    return vi;
  },
};
// Anything else (fake timers, module mocks) is a gap
export const vi = new Proxy({}, { get: (_, name) => { 
  if (viMembers[name]) return viMembers[name];
  if (name === "then") return undefined; // a hook may return vi, and a promise asks what it resolves with for this
  throw new Gap("vi." + String(name)); } });

// --- run --------------------------------------------------------------------------------------

export async function run() {
  // The tests start Node programs with process.execPath, which in a compiled program is not Node
  if (process.env.NODE_BINARY) process.execPath = process.env.NODE_BINARY;
  // CONFORMANCE_PART=1/4: the second of four processes that share the files between them
  const [part, parts] = ((typeof process !== "undefined" && process.env.CONFORMANCE_PART) || "0/1").split("/").map(Number);
  const files = [...new Set(registered.map(t => t.file))];
  const tests = registered.filter(t => files.indexOf(t.file) % parts === part);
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
  // Several files share the process; a rejection nobody handles is logged by vitest and does not stop the others
  if (typeof process !== "undefined" && typeof process.on === "function") process.on("unhandledRejection", () => {});
  const testMs = Number((typeof process !== "undefined" && process.env.TEST_MS) || 30000);
  const entered = new Map(); // file -> the error of its beforeAll, if any
  const leave = async file => { for (const hook of hooksOf(file).afterAll) { try { await hook(); } catch (e) { console.log("AFTERALL " + file + " :: " + (e && e.message)); } } };
  let previous;
  for (const t of tests) {
    if (skipped.has(t.name)) continue;
    if (previous !== undefined && previous !== t.file) await leave(previous);
    previous = t.file;
    // The last START in the output names the test that was running if the process dies
    console.log("START " + t.name);
    const began = Date.now();
    try {
      if (!entered.has(t.file)) {
        entered.set(t.file, undefined);
        try { for (const hook of hooksOf(t.file).beforeAll) await hook(); } catch (e) { entered.set(t.file, e); }
      }
      if (entered.get(t.file)) throw entered.get(t.file);
      await withTimeout((async () => {
        try {
          for (const hook of t.beforeEach) await hook();
          await t.body({ expect });
        } finally {
          for (const hook of t.afterEach) await hook();
        }
      })(), Math.max(testMs, Math.min(t.timeout || 0, 15000)));
      line("PASS", t.name);
    } catch (e) {
      if (e instanceof Gap) line("GAP", t.name, e.message);
      else line("FAIL", t.name, e && e.message);
    }
    console.log("TIME " + (Date.now() - began) + " " + t.name);
  }
  if (previous !== undefined) await leave(previous);
  console.log(`TOTAL ${tests.length} PASS ${counts.PASS} FAIL ${counts.FAIL} GAP ${counts.GAP}`);
}

/** Puts the name of the test file in front of the names of its tests, and starts its suite stack afresh */
export function setFile(file) {
  currentFile = file;
  current = { name: [file], beforeEach: [], afterEach: [] };
}

// Some suites use vitest's globals instead of importing them
Object.assign(globalThis, { describe, test, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach });
