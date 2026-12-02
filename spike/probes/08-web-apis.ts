const rs = new ReadableStream({ start(c) { c.enqueue("a"); c.close(); } });
async function main() { console.log((await rs.getReader().read()).value, typeof structuredClone, typeof AbortSignal.timeout, typeof crypto.randomUUID, typeof TransformStream, /\p{L}+/u.test("ż")); }
main().catch(e => console.log("ERR", e.message));
