// Built chains, kept for the next call with the same description: making an agent takes longer than many of its steps.
import { build } from "./chains.js";
import type { Step } from "./chains.js";

/** A built chain and the functions of the call that uses it. The parts of the chain look a function up in hosts when they call it. */
interface Built {
  chain: any;
  hosts: any[];
  reusable: boolean;
}

/** So many descriptions are kept, and so many idle chains of each: as many as ran at once, up to this */
const MAX_DESCRIPTIONS = 32;
const MAX_IDLE = 16;

const idle = new Map<string, Built[]>();

/**
 * A model of a provider package is made for each call: its options hold the key of the service, which must not stay in memory
 * after the call, and next to a request over the network the time to make it is nothing.
 */
function usesProvider(step: Step): boolean {
  return step.provider != null || (step.steps !== undefined && step.steps !== null && step.steps.some(usesProvider));
}

/**
 * Runs work with the chain of a description. A chain serves one call at a time. It is kept only when the call succeeded:
 * after a failure something of the call may still run, and it must not find the functions of another call.
 */
export async function withChain<T>(spec: string, hosts: any[], work: (chain: any) => Promise<T>): Promise<T> {
  const waiting = idle.get(spec);
  let built = waiting === undefined ? undefined : waiting.pop();
  if (built === undefined) {
    const own = hosts.slice();
    const step = JSON.parse(spec) as Step;
    built = { chain: build(step, own), hosts: own, reusable: !usesProvider(step) };
  } else {
    for (let i = 0; i < hosts.length; i++) built.hosts[i] = hosts[i];
  }
  const result = await work(built.chain);
  if (!built.reusable) return result;
  // The functions belong to C# and hold on to the call
  for (let i = 0; i < built.hosts.length; i++) built.hosts[i] = undefined;
  keep(spec, built);
  return result;
}

function keep(spec: string, built: Built): void {
  let list = idle.get(spec);
  if (list === undefined) {
    // A Map lists its keys in the order they were added: the first one is the oldest
    if (idle.size >= MAX_DESCRIPTIONS) idle.delete(idle.keys().next().value as string);
    list = [];
    idle.set(spec, list);
  }
  if (list.length < MAX_IDLE) list.push(built);
}
