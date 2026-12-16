import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import type { Response } from "express";
import { map, type Observable } from "rxjs";

/** Successful answers are { ok: true, ... } and are never cached. */
@Injectable()
export class OkInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler<object>): Observable<object> {
    context.switchToHttp().getResponse<Response>().setHeader("Cache-Control", "no-store");
    return next.handle().pipe(map((data) => ({ ok: true, ...data })));
  }
}
