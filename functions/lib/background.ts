import { rootLogger, type Logger } from './logger';

export function runInBackground(
  ctx: { executionCtx: { waitUntil(promise: Promise<unknown>): void } },
  promise: Promise<unknown>,
  logger: Logger = rootLogger,
  taskName = 'background_task',
): void {
  const tracked = promise.catch((err) => {
    logger.error('background.task_failed', err, { taskName });
  });

  try {
    ctx.executionCtx.waitUntil(tracked);
  } catch (err) {
    logger.debug('background.wait_until_unavailable', {
      taskName,
      reason: err instanceof Error ? err.message : String(err),
    });
    void tracked;
  }
}
