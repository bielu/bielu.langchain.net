// A server of the test suite that runs in a Node process of its own, for both sides: the tests are about the client, and the
// server's own packages (express) are not what is compiled. The fixture exports a function that gives an app with listen().
// node-server-main.mjs is that process; it prints its port.
import { spawn } from "node:child_process";

export const remoteServer = (file, name) => (...args) => ({
  listen(port, host, ready) {
    let address;
    const child = spawn(process.env.NODE_BINARY || process.execPath, [runner, file, name, JSON.stringify(args), String(port), host], { stdio: ["ignore", "pipe", "inherit"] });
    child.stdout.on("data", data => {
      if (address) return;
      address = { port: Number(String(data)) };
      ready();
    });
    return {
      address: () => address,
      close(closed) { child.on("exit", () => closed?.()); child.kill("SIGKILL"); },
    };
  },
});

const runner = "/conformance/node-server-main.mjs";
