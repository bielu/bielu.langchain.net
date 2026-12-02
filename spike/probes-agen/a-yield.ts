async function* g() { yield 1; } g().next().then(r => console.log("a", r.value, r.done), e => console.log("a ERR", e.message));
