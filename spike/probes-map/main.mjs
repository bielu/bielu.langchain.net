class Root { constructor(f) { this.kw = f; } }
var L = class extends Root { re; m() {} };
class N extends L { ns = ["x"]; re = /\d/g; }
var L2 = class extends Root { re = undefined; };
class N2 extends L2 { re = /\d/g; }
var L3 = class extends Root { };
class N3 extends L3 { re = /\d/g; }
var Named = class Named extends Root { re; };
class N4 extends Named { re = /\d/g; }
function run() {
  for (const [n, K] of [["N", N], ["N2", N2], ["N3", N3], ["N4", N4]]) { const o = new K({}); console.log(n, String(o.re), Object.keys(o).join(",")); }
}
run();
