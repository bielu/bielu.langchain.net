async function* g() { await 0; yield 1; } g().next().then(r => console.log("b", r.value, r.done), e => console.log("b ERR", e.message));
