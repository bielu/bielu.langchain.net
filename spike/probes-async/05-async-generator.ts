async function* g() { console.log("p1"); yield 1; await new Promise<void>(r => setTimeout(r, 10)); console.log("p2"); yield 2; }
async function main() { for await (const v of g()) console.log("got", v); console.log("end"); }
main().catch(e => console.log("ERR", e.message));
