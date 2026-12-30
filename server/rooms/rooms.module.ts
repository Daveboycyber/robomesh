import { Module } from "@nestjs/common";
import { MeshModule } from "../mesh/mesh.module.js";
import { StoreModule } from "../store/store.module.js";
import { Relay } from "./relay.js";
import { RoomsController } from "./rooms.controller.js";
import { RoomsService } from "./rooms.service.js";

@Module({ imports: [StoreModule, MeshModule], controllers: [RoomsController], providers: [Relay, RoomsService], exports: [RoomsService] })
export class RoomsModule {}
