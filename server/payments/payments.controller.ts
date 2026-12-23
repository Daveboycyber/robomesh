import { Body, Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { MeshService } from "../mesh/mesh.service.js";
import { PiUid, PiUserGuard } from "../pi/pi-user.guard.js";
import { LockService } from "./lock.service.js";
import {
  completeSchema, paymentSchema, resumeSchema, settlementSchema,
  type CompleteInput, type PaymentInput, type ResumeInput, type SettlementInput,
} from "./payments.schemas.js";
import { PaymentsService, paymentsLive } from "./payments.service.js";

@Controller()
@UseGuards(JsonOnlyGuard)
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(LockService) private readonly locks: LockService,
    @Inject(MeshService) private readonly mesh: MeshService,
  ) {}

  /** Lock an amount for the signed-in Pi user. Only a payment matching it can be approved. */
  @Post("settlement")
  @HttpCode(200)
  @UseGuards(PiUserGuard)
  async settlement(@Body(new ZodPipe(settlementSchema)) body: SettlementInput, @PiUid() uid: string) {
    if (!paymentsLive()) throw new ApiError("Live Pi payments are off while wallet approval is pending.", "config");
    if (body.task) await this.mesh.assertPayable(body.task.id, body.task.key, body.amount);
    return this.locks.create(body.title, body.amount, uid, body.task?.id);
  }

  @Post("approve")
  @HttpCode(200)
  approve(@Body(new ZodPipe(paymentSchema)) body: PaymentInput) {
    return this.payments.approve(body.paymentId);
  }

  @Post("complete")
  @HttpCode(200)
  complete(@Body(new ZodPipe(completeSchema)) body: CompleteInput) {
    return this.payments.complete(body.paymentId, body.txid);
  }

  @Post("resume")
  @HttpCode(200)
  resume(@Body(new ZodPipe(resumeSchema)) body: ResumeInput) {
    return this.payments.resume(body.paymentId, body.txid);
  }

  @Post("cancel")
  @HttpCode(200)
  cancel(@Body(new ZodPipe(paymentSchema)) body: PaymentInput) {
    return this.payments.cancel(body.paymentId);
  }
}
