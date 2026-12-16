import { Module } from "@nestjs/common";
import { MeshModule } from "./mesh/mesh.module.js";
import { PaymentsModule } from "./payments/payments.module.js";
import { PiModule } from "./pi/pi.module.js";
import { ReadinessController } from "./readiness/readiness.controller.js";
import { StoreModule } from "./store/store.module.js";

@Module({ imports: [PiModule, StoreModule, MeshModule, PaymentsModule], controllers: [ReadinessController] })
export class AppModule {}
