function outer() { function d(x: number) { var d = 1; return x <= d; } function g() { return d(0); } return g(); } console.log(outer());
