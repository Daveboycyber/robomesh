import type { PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";
import { ApiError } from "./api-error.js";

/** Validates a request body. Unknown fields are dropped; the first problem is reported. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) throw new ApiError(result.error.issues[0]?.message ?? "This request is not valid.");
    return result.data;
  }
}
