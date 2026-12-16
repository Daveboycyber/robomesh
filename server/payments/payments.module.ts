import { Module } from "@nestjs/common";
import { PiModule } from "../pi/pi.module.js";
import { LockService } from "./lock.service.js";
import { PaymentsController } from "./payments.controller.js";
import { PaymentsService } from "./payments.service.js";

@Module({ imports: [PiModule], controllers: [PaymentsController], providers: [PaymentsService, LockService] })
export class PaymentsModule {}
