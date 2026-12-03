const chars = "a {x} b".split("");
console.log("1 split", chars.length, chars.indexOf("{"));
const nextBracket = (bracket: string, start: number) => {
  for (let i = start; i < chars.length; i += 1) { if (bracket.includes(chars[i])) return i; }
  return -1;
};
console.log("2 closure", nextBracket("{}", 0), nextBracket("}", 2));
console.log("3 slice-join", JSON.stringify(chars.slice(3, 4).join("")));
const names = new Set<string>(); names.add("x"); names.add("y");
console.log("4 spread set", JSON.stringify([...names]), JSON.stringify(Array.from(names)));
const nodes = [{ type: "variable", name: "x" }];
const found = new Set<string>(); nodes.forEach(n => { if (n.type === "variable") found.add(n.name); });
console.log("5 forEach add", found.size);
const { fmt = "f", ...rest } = ({} as any); console.log("6 defaults", fmt, JSON.stringify(rest));
const o = new (class { a?: string; constructor(i: any) { Object.assign(this, i); } })({ a: "z" });
console.log("7 assign", o.a);
console.log("8 reduce", ["a", "b"].reduce((r, n) => r + n, ""));
