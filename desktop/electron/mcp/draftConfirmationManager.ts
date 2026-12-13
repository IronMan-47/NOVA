import crypto from 'crypto';

export interface PendingDraft {
  token: string;
  to: string;
  subject: string;
  body: string;
  createdAt: number;
  expiresAt: number;
}

export class DraftConfirmationManager {
  private static instance: DraftConfirmationManager;
  private pendingDraft: PendingDraft | null = null;
  private readonly DRAFT_TTL_MS = 5 * 60 * 1000; // 5 minutes

  private constructor() {}

  public static getInstance(): DraftConfirmationManager {
    if (!DraftConfirmationManager.instance) {
      DraftConfirmationManager.instance = new DraftConfirmationManager();
    }
    return DraftConfirmationManager.instance;
  }

  /**
   * Registers a new pending draft and returns a single-use approval token.
   */
  public registerPendingDraft(to: string, subject: string, body: string): PendingDraft {
    const token = crypto.randomUUID();
    const now = Date.now();
    this.pendingDraft = {
      token,
      to: to.trim(),
      subject: subject.trim(),
      body: body.trim(),
      createdAt: now,
      expiresAt: now + this.DRAFT_TTL_MS,
    };
    return { ...this.pendingDraft };
  }

  public getPendingDraft(): PendingDraft | null {
    if (!this.pendingDraft) return null;
    if (Date.now() > this.pendingDraft.expiresAt) {
      this.pendingDraft = null;
      return null;
    }
    return { ...this.pendingDraft };
  }

  /**
   * Validates the single-use token against the pending draft.
   * If valid, immediately invalidates the token to prevent replay or duplicate creation.
   */
  public verifyAndConsume(token?: string, draftParams?: { to?: string; subject?: string; body?: string }): {
    valid: boolean;
    reason?: string;
    draft?: PendingDraft;
  } {
    if (!this.pendingDraft) {
      return { valid: false, reason: 'No pending draft authorization found.' };
    }

    if (Date.now() > this.pendingDraft.expiresAt) {
      this.pendingDraft = null;
      return { valid: false, reason: 'Draft confirmation request has expired (5-minute limit exceeded).' };
    }

    // Check token if provided
    if (token && token !== this.pendingDraft.token) {
      return { valid: false, reason: 'Invalid or mismatched approval token.' };
    }

    // Verify draft parameter consistency
    if (draftParams) {
      if (draftParams.to && draftParams.to.trim() !== this.pendingDraft.to) {
        return { valid: false, reason: 'Draft parameters do not match authorized pending draft.' };
      }
      if (draftParams.subject && draftParams.subject.trim() !== this.pendingDraft.subject) {
        return { valid: false, reason: 'Draft parameters do not match authorized pending draft.' };
      }
    }

    const consumed = { ...this.pendingDraft };
    // Invalidate immediately (single-use)
    this.pendingDraft = null;
    return { valid: true, draft: consumed };
  }

  public cancelPendingDraft(): boolean {
    if (this.pendingDraft) {
      this.pendingDraft = null;
      return true;
    }
    return false;
  }
}
