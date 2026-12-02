function outer() { var G = { p: 1 }; function d(x: number) { var d = G.p; return x <= d; } return d.bind(null)(0); } console.log(outer());
