export function pick(a: string): string;
export function pick(a: number): number;
export function pick(a: any): any { return a; }
console.log(pick("x"), pick(2));
