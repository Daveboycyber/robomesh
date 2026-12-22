import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { ApiErrorFilter } from "./common/api-error.filter.js";
import { OkInterceptor } from "./common/ok.interceptor.js";

/** Build the API. Used by the local server, by Vercel and by the tests, so all three match. */
export async function createApp(): Promise<NestExpressApplication> {
  // Explicit @Inject() everywhere: dependency injection then works with any TypeScript compiler.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["warn", "error"], bodyParser: false, rawBody: true });
  // rawBody: signed agent requests are checked against the exact bytes that were sent.
  app.useBodyParser("json", { limit: "10kb" });
  app.disable("x-powered-by");
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiErrorFilter());
  app.useGlobalInterceptors(new OkInterceptor());
  return app;
}
