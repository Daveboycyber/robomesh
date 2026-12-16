import { Module } from "@nestjs/common";
import { PiClient } from "./pi.client.js";

@Module({ providers: [PiClient], exports: [PiClient] })
export class PiModule {}
