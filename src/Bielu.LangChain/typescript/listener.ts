// How an agent whose model and tools live in C# hands over its messages, without the callbacks of LangChain.

/** Takes each message of a run at the moment it is made: pieces of text, the calls a model asks for, the results of tools */
export type Push = (message: any) => void;

/**
 * Shared by an agent, its model and its tools. The agent sets push for the time of a run, and the model and the tools call it.
 * One slot is enough, because a chain serves one call at a time (reuse.ts).
 */
export interface Listener {
  push?: Push;
}
