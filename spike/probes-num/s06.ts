function outer() { var k: number = 1; function g() { return 0 <= k; } return g(); } console.log(outer());
