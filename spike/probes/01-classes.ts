class A { #x = 2; get x() { return this.#x; } static lc_name() { return "A"; } }
class B<T> { v: T; constructor(v: T) { this.v = v; } }
class E extends Error {}
console.log(new A().x, A.lc_name(), new A().constructor.name, new B<number>(3).v, new E("m") instanceof E);
