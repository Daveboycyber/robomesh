import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { PiModule } from "../pi/pi.module.js";
import { StoreModule } from "../store/store.module.js";
import { LockService } from "./lock.service.js";
import { PaymentsController } from "./payments.controller.js";
import { PaymentsService } from "./payments.service.js";

@Module({ imports: [PiModule, StoreModule, MeshModule], controllers: [PaymentsController], providers: [PaymentsService, LockService] })
export class PaymentsModule {}
