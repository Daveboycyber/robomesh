import { Module } from "@nestjs/common";
import { PaymentsModule } from "./payments/payments.module.js";
import { PiModule } from "./pi/pi.module.js";
import { ReadinessController } from "./readiness/readiness.controller.js";

@Module({ imports: [PiModule, PaymentsModule], controllers: [ReadinessController] })
export class AppModule {}
