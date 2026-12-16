import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "./api-error.js";

/** A cross-site form cannot send JSON without the browser asking us first, so insist on it. */
@Injectable()
export class JsonOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!context.switchToHttp().getRequest<Request>().is("application/json")) throw new ApiError("Send JSON.");
    return true;
  }
}
