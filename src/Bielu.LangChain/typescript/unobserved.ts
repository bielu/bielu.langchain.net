// Whether a call of our own model or tool can go straight to C#, past the callbacks and the settings of LangChain.
import { CallbackManager } from "@langchain/core/callbacks/manager";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";

/**
 * True when no handler would hear of the call: none in the options, none of the run around it, none that the environment or a
 * hook asks for. A timeout is left to LangChain, which makes a signal of it.
 */
export function isUnobserved(runnable: any, options: any): boolean {
  return options !== undefined
    && options.callbacks === undefined
    && options.timeout === undefined
    && runnable.callbacks === undefined
    && AsyncLocalStorageProviderSingleton.getRunnableConfig()?.callbacks === undefined
    && (CallbackManager as any)._configureSync(undefined, undefined, undefined, undefined, undefined, undefined, { verbose: runnable.verbose }) === undefined;
}
