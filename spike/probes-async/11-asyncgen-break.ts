async function* src() { try { for (let i = 0; ; i++) { await null; yield i; } } finally { console.log("closed"); } }
async function* map() { for await (const v of src()) yield v * 10; }
function* inner() { yield "x"; yield "y"; return "r"; }
function* outer() { const r = yield* inner(); yield r; }
async function main() { for await (const v of map()) { console.log(v); if (v >= 20) break; } console.log([...outer()].join("")); }
main();
