// Built-ins that the compiled runtime lacks and the SDK calls. This module is imported first.

const scope: any = globalThis;

// The agents of `langchain` call it without checking that it exists
if (scope.AbortSignal && !scope.AbortSignal.any) {
  scope.AbortSignal.any = (signals: any[]) => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
    }
    return controller.signal;
  };
}
