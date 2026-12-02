const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
class Base { who() { return "base"; } }
class D extends Base {
  tag = "d";
  async run() {
    const out: string[] = [];
    for (let i = 0; i < 3; i++) { await sleep(1); if (i === 1) continue; out.push(this.tag + i); }
    try { await Promise.reject(new Error("boom")); } catch (e: any) { out.push(e.message); } finally { await sleep(1); out.push("fin"); }
    const arrow = async () => this.tag + super.who();
    out.push(await arrow());
    return out.join(",");
  }
}
new D().run().then(v => console.log(v));
async function thrower() { await null; throw new Error("later"); }
thrower().catch(e => console.log("caught", e.message));
