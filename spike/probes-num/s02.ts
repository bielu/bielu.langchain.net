function outer() { var G = { p: 1 }; var d = function d(x: number) { var d = G.p; return x <= d; }; return d(0); } console.log(outer());
