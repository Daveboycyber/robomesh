import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { PiModule } from "../pi/pi.module.js";
import { RoomsModule } from "../rooms/rooms.module.js";
import { StoreModule } from "../store/store.module.js";
import { PriceEngine } from "./price.js";
import { ProtocolController } from "./protocol.controller.js";
import { ProtocolService } from "./protocol.service.js";

@Module({ imports: [StoreModule, PiModule, MeshModule, RoomsModule], controllers: [ProtocolController], providers: [PriceEngine, ProtocolService], exports: [ProtocolService] })
export class ProtocolModule {}
