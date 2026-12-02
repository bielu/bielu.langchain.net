async function f(n: string) { console.log(n, "start"); await new Promise<void>(r => setTimeout(r, 20)); console.log(n, "end"); }
Promise.all([f("a"), f("b")]).then(() => console.log("done"));
console.log("after call");
