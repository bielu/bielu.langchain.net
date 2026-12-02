class S { i = 0; [Symbol.asyncIterator]() { return this; } async next() { this.i++; return { value: this.i, done: this.i > 3 }; } }
async function main() { let n = 0; for await (const v of new S()) { console.log("got", v); if (++n > 10) break; } console.log("end"); }
main().catch(e => console.log("ERR", e.message));
