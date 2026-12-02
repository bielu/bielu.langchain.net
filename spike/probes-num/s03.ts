function outer() { var d = "s"; function g() { return d; } function h(x: number) { var d = 1; return x <= d; } return h(0) + g(); } console.log(outer());
