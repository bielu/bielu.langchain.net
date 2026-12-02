const tick = () => new Promise<void>(r => setTimeout(r, 10));
async function f() { await tick(); return 3; }
f().then(v => console.log("v", v), e => console.log("rejected", e.message));
