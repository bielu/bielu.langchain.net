// Runs the same stream scenarios with a given ReadableStream and prints what happens, in order
export async function behave(RS, WS, TS) {
  const out = [];
  const log = (...a) => out.push(a.map(x => typeof x === "object" && x !== null ? JSON.stringify(x) : String(x)).join(" "));
  const tick = () => new Promise(r => setTimeout(r, 0));
  let n = 0; const mark = s => log(`#${n++}`, s);

  // 1. pull-based, as fromAsyncGenerator, interleaved with promise ticks
  {
    const items = [1, 2, 3];
    const s = new RS({ async pull(c) { log("pull", items.length); await null; if (!items.length) c.close(); else c.enqueue(items.shift()); } });
    const r = s.getReader();
    Promise.resolve().then(() => log("t1")).then(() => log("t2")).then(() => log("t3")).then(() => log("t4")).then(() => log("t5"));
    for (;;) { const x = await r.read(); log("read", x); if (x.done) break; }
    r.releaseLock(); log("locked", s.locked);
    await tick(); mark("1");
  }
  // 2. start with enqueue and close, highWaterMark and desiredSize
  {
    let ctl;
    const s = new RS({ start(c) { ctl = c; log("start", c.desiredSize); c.enqueue("a"); log("ds", c.desiredSize); c.enqueue("b"); log("ds", c.desiredSize); } , pull(c) { log("pull2", c.desiredSize); } }, { highWaterMark: 2 });
    await tick(); log("ds after", ctl.desiredSize);
    const r = s.getReader(); log(await r.read()); log("ds", ctl.desiredSize); ctl.close(); log(await r.read()); log(await r.read());
    try { ctl.enqueue("x"); } catch (e) { log("enqueue after close", e.constructor.name); }
    log("closed", await r.closed);
    await tick(); mark("2");
  }
  // 3. error while reading and closed promise
  {
    let ctl;
    const s = new RS({ start(c) { ctl = c; } });
    const r = s.getReader();
    r.closed.then(() => log("closed ok"), e => log("closed err", e));
    const p = r.read(); p.then(v => log("read v", v), e => log("read err", e));
    ctl.error("boom");
    await tick(); log(await r.read().catch(e => "again " + e)); mark("3");
  }
  // 4. releaseLock with a pending read, then a new reader
  {
    const s = new RS({ pull() {} }, { highWaterMark: 0 });
    const r = s.getReader();
    r.read().then(v => log("pending read", v), e => log("pending read err", e.constructor.name));
    const closed = r.closed; closed.catch(e => log("closed after release", e.constructor.name));
    r.releaseLock(); log("locked", s.locked);
    const r2 = s.getReader(); log("second reader ok", s.locked); r2.releaseLock();
    await tick(); mark("4");
  }
  // 5. cancel calls the source, stream closes
  {
    const s = new RS({ start(c) { c.enqueue(1); }, cancel(reason) { log("cancel", reason); return new Promise(r => setTimeout(() => { log("cancel done"); r("ignored"); }, 0)); } });
    const r = s.getReader();
    const c = r.cancel("why"); log("after cancel call"); log("cancel result", await c); log(await r.read());
    await tick(); mark("5");
  }
  // 6. async iteration and break (cancel)
  {
    let i = 0;
    const s = new RS({ pull(c) { c.enqueue(i++); }, cancel(r) { log("iter cancel", r); } });
    for await (const v of s) { log("iter", v); if (v === 2) break; }
    log("locked after break", s.locked);
    await tick(); mark("6");
  }
  // 7. pipeThrough a TransformStream and pipeTo a WritableStream
  {
    const s = new RS({ start(c) { c.enqueue("x"); c.enqueue("y"); c.close(); } });
    const t = new TS({ transform(chunk, c) { c.enqueue(chunk.toUpperCase()); } });
    const got = [];
    await s.pipeThrough(t).pipeTo(new WS({ write(chunk) { got.push(chunk); }, close() { log("ws close"); } }));
    log("piped", got);
    await tick(); mark("7");
  }
  // 8. tee
  {
    const s = new RS({ start(c) { c.enqueue(1); c.enqueue(2); c.close(); } });
    const [a, b] = s.tee();
    const ra = a.getReader(), rb = b.getReader();
    log("a", await ra.read(), "b", await rb.read(), "a", await ra.read(), "b", await rb.read(), "a", await ra.read());
    await tick(); mark("8");
  }
  // 9. from, errors from the source, sizes
  {
    const s = RS.from((async function* () { yield 1; yield 2; })());
    const vals = []; for await (const v of s) vals.push(v); log("from", vals);
    const bad = new RS({ pull() { throw new Error("pull failed"); } });
    log(await bad.getReader().read().catch(e => "pull err " + e.message));
    const sized = new RS({ start(c) { c.enqueue("abc"); log("sized ds", c.desiredSize); } }, { highWaterMark: 10, size: ch => ch.length });
    log("locked", sized.locked, typeof sized.getReader);
    try { new RS({}, { highWaterMark: -1 }); } catch (e) { log("hwm", e.constructor.name); }
    try { s.getReader({ mode: "byob" }); } catch (e) { log("byob", e.constructor.name); }
    log("tag", Object.prototype.toString.call(s));
    await tick(); mark("9");
  }
  // 10. subclass, as IterableReadableStream
  {
    class Sub extends RS { reader; async next() { if (!this.reader) this.reader = this.getReader(); const r = await this.reader.read(); if (r.done) this.reader.releaseLock(); return r; } }
    let k = 0;
    const s = new Sub({ async pull(c) { const { value, done } = await Promise.resolve({ value: k, done: k++ > 1 }); if (done) c.close(); c.enqueue?.call; if (!done) c.enqueue(value); } });
    log("sub", s instanceof Sub, s instanceof RS, await s.next(), await s.next(), await s.next(), await s.next().catch(e => e.constructor.name));
    await tick(); mark("10");
  }
  // 11. pipeTo: signals, errors on either side, and the prevent options; each raced against a timeout so a hang is printed
  {
    const race = (p, name) => Promise.race([p.then(() => name + " resolved", e => name + " rejected " + (e?.message ?? e)), new Promise(r => setTimeout(() => r(name + " hangs"), 50))]);
    const idle = (tag) => new RS({ pull() {}, cancel(r) { log(tag, "source cancel", r?.message ?? r); } }, { highWaterMark: 0 });
    const sink = (tag, extra = {}) => new WS({ write(c) { log(tag, "write", c); }, close() { log(tag, "sink close"); }, abort(r) { log(tag, "sink abort", r?.message ?? r); }, ...extra });
    const aborted = AbortController ? new AbortController() : undefined; aborted.abort(new Error("early"));
    log(await race(idle("a").pipeTo(sink("a"), { signal: aborted.signal }), "pre-aborted"));
    const later = new AbortController();
    const p = idle("b").pipeTo(sink("b"), { signal: later.signal });
    setTimeout(() => later.abort(new Error("late")), 5);
    log(await race(p, "abort while idle"));
    let ctl;
    const errs = new RS({ start(c) { ctl = c; c.enqueue("e1"); } });
    const p2 = errs.pipeTo(sink("c")); setTimeout(() => ctl.error(new Error("source failed")), 5);
    log(await race(p2, "source errors"));
    const p3 = new RS({ start(c) { c.enqueue("d1"); c.enqueue("d2"); } , cancel(r) { log("d", "source cancel", r?.message ?? r); } }).pipeTo(sink("d", { write(c) { log("d", "write", c); throw new Error("sink failed"); } }));
    log(await race(p3, "sink errors"));
    const p4 = new RS({ start(c) { c.enqueue("e"); c.close(); } }).pipeTo(sink("e"), { preventClose: true });
    log(await race(p4, "preventClose"));
    let ctl5; const p5 = new RS({ start(c) { ctl5 = c; } }).pipeTo(sink("f"), { preventAbort: true }); setTimeout(() => ctl5.error(new Error("x")), 5);
    log(await race(p5, "preventAbort"));
    const ws6 = sink("g", { write() { throw new Error("w"); } });
    const p6 = new RS({ start(c) { c.enqueue(1); }, cancel() { log("g", "source cancel"); } }).pipeTo(ws6, { preventCancel: true });
    log(await race(p6, "preventCancel"));
    const p7 = idle("h").pipeTo(sink("h")); const s8 = idle("h2"); s8.pipeTo(sink("h2")).catch(() => {});
    log(await race(p7, "idle source, never ends"));
    await tick(); mark("11");
  }
  // 12. tee: an error reaches both branches; cancelling both cancels the source with both reasons
  {
    let ctl; const [a, b] = new RS({ start(c) { ctl = c; } }).tee();
    const ra = a.getReader(), rb = b.getReader();
    const pa = ra.read().catch(e => "a " + e), pb = rb.read().catch(e => "b " + e);
    ctl.error("bad"); log(await pa, await pb);
    const [c, d] = new RS({ pull() {}, cancel(r) { log("tee source cancel", JSON.stringify(r)); } }, { highWaterMark: 0 }).tee();
    const pc = c.cancel("one"); log("first cancel pending"); const pd = d.cancel("two");
    log("cancels", await pc, await pd);
    await tick(); mark("12");
  }
  return out.join("\n");
}
