async function main() { const v = await new Promise<string>(r => setTimeout(() => r("value"), 32000)); console.log("got", v); }
main();
