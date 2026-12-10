function t(n, f) { try { console.log(n, JSON.stringify(f())); } catch (e) { console.log(n, "ERR", String(e.message).slice(0, 90)); } }
function run() {
  t("replace cb", () => "foo_bar_baz".replace(/_+([a-z0-9])/g, (_, char) => char.toUpperCase()));
  t("replace args", () => { const a = []; "ab_c".replace(/_+([a-z0-9])/g, (...args) => { a.push(args.length, typeof args[0], typeof args[1], args[2]); return ""; }); return a; });
  t("replace cb2", () => "aXbX".replace(/(X)/g, (m, g1, off) => g1.toLowerCase() + off));
  const o = { inst: { _zod: { def: {} } } };
  t("optcall1", () => o.inst?._zod.def?.error?.(o));
  t("optcall2", () => o.inst?._zod?.def?.error?.(o));
  t("optcall3", () => { const x = {}; return x.a?.b?.(1); });
  t("optcall4", () => { const x = { a: {} }; return x.a?.b?.(1) ?? "dflt"; });
  t("optcall5", () => { const x = { a: { b: undefined } }; return x.a.b?.(1); });
  t("unwrap", () => { const unwrap = (m) => (typeof m === "string" ? m : m?.message); const cfg = {}; return unwrap(o.inst?._zod.def?.error?.(o)) ?? unwrap(cfg.customError?.(o)) ?? unwrap(cfg.localeError?.(o)) ?? "Invalid input"; });
  t("nullish assign", () => { const i = {}; (i.q ?? (i.q = 5)); return i; });
  t("traits", () => { const tr = new Set(["a"]); const iss = { inst: { _zod: { traits: tr } } }; return iss.inst?._zod?.traits?.has("a"); });
}
run();
