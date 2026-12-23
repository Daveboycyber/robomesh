import { Controller, Get, Inject } from "@nestjs/common";
import { disputeWindowMs, feeBps, MeshService } from "../mesh/mesh.service.js";
import { paymentsLive } from "../payments/payments.service.js";
import { PayoutsService } from "../payouts/payouts.service.js";
import { PiClient } from "../pi/pi.client.js";
import { Store } from "../store/store.js";

@Controller("readiness")
export class ReadinessController {
  constructor(
    @Inject(PiClient) private readonly pi: PiClient,
    @Inject(Store) private readonly store: Store,
    @Inject(MeshService) private readonly mesh: MeshService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
  ) {}

  /** Says what is set up. Never returns a key or a seed: only the wallet's public address. */
  @Get()
  readiness() {
    return {
      apiKeyConfigured: this.pi.key() !== null,
      paymentsLive: paymentsLive(),
      sharedMesh: this.store.ready,
      signedAwards: this.mesh.key.publicKey() !== null,
      escrow: { disputeWindowSeconds: disputeWindowMs() / 1000, feeBps: feeBps() },
      payouts: this.payouts.status(),
    };
  }
}
