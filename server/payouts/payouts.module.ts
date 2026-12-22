import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { PiModule } from "../pi/pi.module.js";
import { StoreModule } from "../store/store.module.js";
import { AdminController, CronController } from "./admin.controller.js";
import { PayoutsService } from "./payouts.service.js";

@Module({ imports: [PiModule, StoreModule, MeshModule], controllers: [AdminController, CronController], providers: [PayoutsService], exports: [PayoutsService] })
export class PayoutsModule {}
