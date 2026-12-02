const tick = () => new Promise<void>(r => setTimeout(r, 10));
async function f() { return 1; }
f().then(v => console.log("v", v));
