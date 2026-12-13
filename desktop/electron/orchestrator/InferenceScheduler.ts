import type { SchedulerStatusSnapshot, SchedulerTaskKind } from '../../src/types/orchestrator';

export class SchedulerCancelledError extends Error {
  public readonly code = 'SCHEDULER_CANCELLED';
  constructor(message: string = 'Scheduled inference task cancelled.') {
    super(message);
    this.name = 'SchedulerCancelledError';
  }
}

export class SchedulerTimeoutError extends Error {
  public readonly code = 'SCHEDULER_TIMEOUT';
  constructor(timeoutMs: number) {
    super(`Scheduled inference task timed out after ${timeoutMs}ms.`);
    this.name = 'SchedulerTimeoutError';
  }
}

export class SchedulerDuplicateTaskError extends Error {
  public readonly code = 'SCHEDULER_DUPLICATE_TASK';
  constructor(taskId: string) {
    super(`Task "${taskId}" is already active or queued.`);
    this.name = 'SchedulerDuplicateTaskError';
  }
}

export interface ScheduleTaskOptions {
  taskId: string;
  requestId: string;
  kind: SchedulerTaskKind;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  /**
   * Controls behavior when another task with the exact same `taskId` is queued or active:
   * - 'reject' (default): rejects immediately without interrupting existing work.
   * - 'replace': cancels the prior queued/active task with that `taskId` and queues this task.
   */
  conflictPolicy?: 'reject' | 'replace';
}

export type ScheduledTaskExecutor<T> = (ctx: {
  signal: AbortSignal;
  waitTimeMs: number;
}) => Promise<T>;

interface InternalQueueEntry<T> {
  taskId: string;
  requestId: string;
  kind: SchedulerTaskKind;
  timeoutMs?: number;
  enqueuedAt: number;
  controller: AbortController;
  externalAbortCleanup: () => void;
  cancelled: boolean;
  cancelReason?: string;
  settled: boolean;
  executor: ScheduledTaskExecutor<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

/**
 * Orchestrator-owned sequential CPU inference scheduler (M3.0).
 *
 * Boundary note:
 * - Coordinates orchestrator-submitted inference tasks sequentially (max 1 concurrent)
 *   to prevent CPU memory/compute contention on 32GB systems running qwen3.5:4b / qwen3-vl:8b.
 * - Does NOT replace ModelManager's internal visionQueue or intercept legacy direct
 *   ChatService calls in M3.0.
 */
export class InferenceScheduler {
  private queue: Array<InternalQueueEntry<any>> = [];
  private activeEntry: {
    entry: InternalQueueEntry<any>;
    startedAt: number;
    timeoutTimer: NodeJS.Timeout | null;
  } | null = null;
  private isPumping = false;

  private completedCount = 0;
  private cancelledCount = 0;
  private failedCount = 0;
  private timedOutCount = 0;

  public getStatus(): SchedulerStatusSnapshot {
    return {
      activeTask: this.activeEntry
        ? {
            taskId: this.activeEntry.entry.taskId,
            requestId: this.activeEntry.entry.requestId,
            kind: this.activeEntry.entry.kind,
            startedAt: this.activeEntry.startedAt,
          }
        : null,
      queuedCount: this.queue.length,
      queuedTaskIds: this.queue.map((q) => q.taskId),
      completedCount: this.completedCount,
      cancelledCount: this.cancelledCount,
      failedCount: this.failedCount,
      timedOutCount: this.timedOutCount,
    };
  }

  public enqueue<T>(
    options: ScheduleTaskOptions,
    executor: ScheduledTaskExecutor<T>
  ): Promise<T> {
    const {
      taskId,
      requestId,
      kind,
      timeoutMs,
      abortSignal,
      conflictPolicy = 'reject',
    } = options;

    if (!taskId || !taskId.trim()) {
      return Promise.reject(new Error('InferenceScheduler requires a non-empty taskId.'));
    }

    if (abortSignal?.aborted) {
      this.cancelledCount += 1;
      return Promise.reject(new SchedulerCancelledError('Task aborted before scheduling.'));
    }

    const isActiveSame = this.activeEntry?.entry.taskId === taskId;
    const existingIdx = this.queue.findIndex((q) => q.taskId === taskId);

    if (isActiveSame || existingIdx !== -1) {
      if (conflictPolicy === 'replace') {
        this.cancelTask(taskId, 'Superseded by newer task with same taskId.');
      } else {
        return Promise.reject(new SchedulerDuplicateTaskError(taskId));
      }
    }

    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      const entry: InternalQueueEntry<T> = {
        taskId,
        requestId,
        kind,
        timeoutMs: typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : undefined,
        enqueuedAt: Date.now(),
        controller,
        externalAbortCleanup: () => {},
        cancelled: false,
        settled: false,
        executor,
        resolve,
        reject,
      };

      if (abortSignal) {
        const onExternalAbort = () => {
          this.cancelEntry(entry, 'Aborted via caller AbortSignal.');
        };
        abortSignal.addEventListener('abort', onExternalAbort, { once: true });
        entry.externalAbortCleanup = () => {
          abortSignal.removeEventListener('abort', onExternalAbort);
        };
      }

      this.queue.push(entry);
      this.pumpQueue();
    });
  }

  /**
   * Cancels a specific queued or active task by taskId.
   */
  public cancelTask(taskId: string, reason = 'Cancelled by caller.'): boolean {
    if (this.activeEntry?.entry.taskId === taskId) {
      this.cancelEntry(this.activeEntry.entry, reason);
      return true;
    }

    const idx = this.queue.findIndex((q) => q.taskId === taskId);
    if (idx !== -1) {
      const [entry] = this.queue.splice(idx, 1);
      this.cancelEntry(entry, reason, true);
      return true;
    }

    return false;
  }

  /**
   * Cancels all queued and active tasks associated with an orchestrator requestId.
   */
  public cancelRequest(requestId: string, reason = 'Orchestrator request cancelled.'): number {
    let count = 0;

    // Remove queued entries in reverse so indices stay valid
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].requestId === requestId) {
        const [entry] = this.queue.splice(i, 1);
        this.cancelEntry(entry, reason, true);
        count += 1;
      }
    }

    if (this.activeEntry?.entry.requestId === requestId) {
      this.cancelEntry(this.activeEntry.entry, reason);
      count += 1;
    }

    return count;
  }

  /**
   * Cancels every queued and active task cleanly.
   */
  public cancelAll(reason = 'All scheduled tasks cancelled.'): number {
    let count = 0;
    while (this.queue.length > 0) {
      const entry = this.queue.shift()!;
      this.cancelEntry(entry, reason, true);
      count += 1;
    }
    if (this.activeEntry) {
      this.cancelEntry(this.activeEntry.entry, reason);
      count += 1;
    }
    return count;
  }

  private cancelEntry(
    entry: InternalQueueEntry<any>,
    reason: string,
    alreadyRemovedFromQueue = false
  ): void {
    if (entry.cancelled || entry.settled) {
      return;
    }
    entry.cancelled = true;
    entry.cancelReason = reason;
    entry.externalAbortCleanup();
    entry.controller.abort(reason);

    if (!alreadyRemovedFromQueue) {
      const qIdx = this.queue.indexOf(entry);
      if (qIdx !== -1) {
        this.queue.splice(qIdx, 1);
      }
    }

    // If not currently executing (was still in queue), settle immediately and never execute.
    if (this.activeEntry?.entry !== entry) {
      this.settleRejection(entry, new SchedulerCancelledError(reason), 'cancelled');
    } else {
      // Active task: abort signal, clear timer and active slot, reject waiter, and advance queue.
      if (this.activeEntry.timeoutTimer) {
        clearTimeout(this.activeEntry.timeoutTimer);
        this.activeEntry.timeoutTimer = null;
      }
      this.activeEntry = null;
      this.settleRejection(entry, new SchedulerCancelledError(reason), 'cancelled');
      this.pumpQueue();
    }
  }

  private settleRejection(
    entry: InternalQueueEntry<any>,
    err: unknown,
    outcome: 'cancelled' | 'failed' | 'timed_out'
  ): void {
    if (entry.settled) return;
    entry.settled = true;
    entry.externalAbortCleanup();

    if (outcome === 'cancelled') this.cancelledCount += 1;
    else if (outcome === 'timed_out') this.timedOutCount += 1;
    else this.failedCount += 1;

    entry.reject(err);
  }

  private settleResolution<T>(entry: InternalQueueEntry<T>, value: T): void {
    if (entry.settled) return;
    entry.settled = true;
    entry.externalAbortCleanup();
    this.completedCount += 1;
    entry.resolve(value);
  }

  private pumpQueue(): void {
    if (this.isPumping || this.activeEntry !== null) {
      return;
    }

    this.isPumping = true;
    // Use microtask so multiple synchronous enqueue/cancel calls settle predictably
    queueMicrotask(() => {
      this.isPumping = false;
      this.startNext();
    });
  }

  private startNext(): void {
    if (this.activeEntry !== null) {
      return;
    }

    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next.cancelled || next.settled || next.controller.signal.aborted) {
        if (!next.settled) {
          this.settleRejection(
            next,
            new SchedulerCancelledError(next.cancelReason || 'Cancelled before start.'),
            'cancelled'
          );
        }
        continue;
      }

      const startedAt = Date.now();
      const waitTimeMs = startedAt - next.enqueuedAt;
      let timeoutTimer: NodeJS.Timeout | null = null;

      this.activeEntry = {
        entry: next,
        startedAt,
        timeoutTimer: null,
      };

      if (next.timeoutMs !== undefined) {
        const limit = next.timeoutMs;
        timeoutTimer = setTimeout(() => {
          if (this.activeEntry?.entry === next && !next.settled) {
            next.controller.abort(`timeout:${limit}ms`);
            this.activeEntry = null;
            this.settleRejection(next, new SchedulerTimeoutError(limit), 'timed_out');
            this.pumpQueue();
          }
        }, limit);
        this.activeEntry.timeoutTimer = timeoutTimer;
      }

      this.runActiveEntry(next, waitTimeMs);
      return;
    }
  }

  private runActiveEntry(entry: InternalQueueEntry<any>, waitTimeMs: number): void {
    Promise.resolve()
      .then(() => entry.executor({ signal: entry.controller.signal, waitTimeMs }))
      .then(
        (result) => {
          if (entry.cancelled || entry.controller.signal.aborted) {
            this.settleRejection(
              entry,
              new SchedulerCancelledError(entry.cancelReason || 'Cancelled during execution.'),
              'cancelled'
            );
          } else {
            this.settleResolution(entry, result);
          }
        },
        (err) => {
          if (entry.cancelled) {
            this.settleRejection(
              entry,
              new SchedulerCancelledError(entry.cancelReason || 'Cancelled during execution.'),
              'cancelled'
            );
          } else {
            this.settleRejection(entry, err, 'failed');
          }
        }
      )
      .finally(() => {
        if (this.activeEntry?.entry === entry) {
          if (this.activeEntry.timeoutTimer) {
            clearTimeout(this.activeEntry.timeoutTimer);
          }
          this.activeEntry = null;
        }
        entry.externalAbortCleanup();
        this.startNext();
      });
  }
}
