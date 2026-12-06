export function runInBackground(
  ctx: { executionCtx: { waitUntil(promise: Promise<unknown>): void } },
  promise: Promise<unknown>,
): void {
  try {
    ctx.executionCtx.waitUntil(promise);
  } catch {
    void promise;
  }
}
