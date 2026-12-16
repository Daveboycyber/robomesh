export type ErrorCode =
  | "config" // the server has no Pi key
  | "signin" // no valid Pi sign-in came with the request
  | "invalid" // the request itself is wrong
  | "mismatch" // the payment is not one this server signed
  | "expired" // the lock is too old to approve
  | "cancelled"
  | "forbidden" // the key or token does not allow this
  | "conflict" // things have moved on since
  | "gone" // no longer on the shared mesh
  | "limit" // too many requests
  | "paid" // already sent, so it cannot be cancelled
  | "rejected" // Pi said no
  | "unreachable"; // Pi did not answer, or is failing

const STATUS: Record<ErrorCode, number> = {
  config: 503, signin: 401, invalid: 400, mismatch: 403, expired: 409,
  forbidden: 403, conflict: 409, gone: 404, limit: 429,
  cancelled: 409, paid: 409, rejected: 502, unreachable: 503,
};

/** An error that is safe to show. `retry` means the same call may work in a moment. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, readonly code: ErrorCode = "invalid", readonly retry = false) {
    super(message);
    this.status = STATUS[code];
  }
}
