const tick = () => new Promise<void>(r => setTimeout(r, 10));
async function f() { await 0; return 2; }
f().then(v => console.log("v", v));
