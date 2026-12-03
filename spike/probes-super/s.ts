class Base {
  kind: string;
  self: Base;
  handler: () => string;
  constructor() {
    this.self = this;
    this.handler = () => this.name();
    try { this.kind = this.name(); } catch (e: any) { this.kind = "threw " + e.message; }
  }
  name(): string { return "base"; }
}
class Child extends Base { extra = 1; name() { return "child"; } }
const c = new Child();
console.log("1 method called by parent constructor:", c.kind);
console.log("2 parent's this is the instance:", c.self === c);
console.log("3 arrow made in parent sees child:", c.handler(), (c.handler(), c.extra));
