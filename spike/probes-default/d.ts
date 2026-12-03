class A { v: string; constructor(v: string = "dflt") { this.v = v; } }
console.log("1 ctor default", new A().v, new A("x").v);
function f(v: string = "dflt") { return v; }
console.log("2 function default", f());
