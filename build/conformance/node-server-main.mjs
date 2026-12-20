// The process of a server fixture, see node-server.mjs
const [file, name, args, port, host] = process.argv.slice(2);
const fixture = await import(file);
const server = fixture[name](...JSON.parse(args)).listen(Number(port), host, () => console.log(server.address().port));
