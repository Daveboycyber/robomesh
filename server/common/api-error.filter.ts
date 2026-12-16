import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";
import { ApiError } from "./api-error.js";

/**
 * Every failure leaves as { ok: false, error, code, retry }. Only errors written to be shown are
 * passed on; anything unexpected is logged and answered with a plain message.
 */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly log = new Logger("Api");

  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof ApiError) {
      res.status(error.status).json({ ok: false, error: error.message, code: error.code, retry: error.retry });
      return;
    }
    const status = error instanceof HttpException ? error.getStatus() : (error as { status?: number })?.status;
    if (status && status >= 400 && status < 500) {
      const message = status === 404 ? "There is nothing at this address." : "This request could not be read.";
      res.status(status).json({ ok: false, error: message, code: "invalid", retry: false });
      return;
    }
    this.log.error(`Unexpected error: ${error instanceof Error ? error.name : "unknown"}`);
    res.status(500).json({ ok: false, error: "Something went wrong on our side.", code: "unreachable", retry: true });
  }
}
