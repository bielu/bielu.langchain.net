// What C# provides to JavaScript, and how errors cross the boundary.

/**
 * What C# provides for one answer: it settles the promise through resolve and reject (an id), on the JavaScript thread.
 * With the id of a call, a tool may give its result to the caller of the run itself; resolve then gets true as well.
 */
export type Host = (input: string, resolve: (answer: string, handedOver?: boolean) => void, reject: (id: string) => void, callId?: string) => void;

/**
 * What C# provides for a streamed answer: it calls onChunk for each piece, plain text or JSON, then done or fail (an id).
 * With direct, C# may give the pieces of text and the message with the tool calls to its caller itself; done then gets the
 * whole text, and onChunk only the tool calls.
 */
export type StreamHost = (input: string, onChunk: (piece: string, isText: boolean) => void, done: (text?: string) => void, fail: (id: string) => void, direct: boolean) => void;

/** C# keeps the exception its client threw; the id travels through JavaScript so that C# can throw the original */
export function hostError(id: string): Error {
  const error = new Error("The C# function failed");
  (error as any).hostId = id;
  return error;
}


/** Errors travel as data, with the id of a C# exception when the failure began in C# */
export async function settle(work: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify({ ok: true, value: await work() });
  } catch (error: any) {
    return JSON.stringify({
      ok: false,
      name: (error && error.name) || "Error",
      message: (error && error.message) || String(error),
      hostId: error && error.hostId,
    });
  }
}
