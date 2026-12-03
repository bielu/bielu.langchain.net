class A { x = "a"; }
class B extends A { y = "field"; constructor() { super(); } }
console.log("1 field with ctor", new B().y);
abstract class C { abstract readonly type: string; kind() { return this.type; } }
class D extends C { readonly type = "human" as const; }
console.log("2 abstract, no ctor", new D().type, new D().kind());
class E extends C { readonly type = "human" as const; constructor() { super(); } }
console.log("3 abstract, ctor", new E().type);
abstract class F { abstract readonly type: string; v: number; constructor(v: number) { this.v = v; } }
class G extends F { static n() { return 1 } readonly type = "g" as const; constructor(v: number) { super(v); } }
console.log("4 abstract, ctor args", new G(1).type);
class H { type?: string; }
class I extends H { type = "i"; }
console.log("5 plain redeclare", new I().type);
