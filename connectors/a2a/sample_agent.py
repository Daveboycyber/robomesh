"""
A sample A2A agent, built with the official A2A Python SDK, for trying the bridge.

It is a remote inspection service: it quotes for jobs (the "robomesh-quote" skill), and when it
gets one, it works on it for a few seconds and hands back a report as an A2A artifact. Replace
inspect() with your own agent, such as an LLM agent or a ROSA instance.

    pip install "a2a-sdk[http-server]" uvicorn
    python connectors/a2a/sample_agent.py            # serves on http://localhost:9999

It speaks A2A 1.0, and 0.3 on the same address.
"""
import asyncio
import hashlib
import json
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers.proto_helpers import get_message_text, new_data_part, new_message, new_task, new_text_part
from a2a.server.agent_execution.agent_executor import AgentExecutor
from a2a.server.agent_execution.context import RequestContext
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks.inmemory_task_store import InMemoryTaskStore
from a2a.server.tasks.task_updater import TaskUpdater
from a2a.types import a2a_pb2 as a2a
from google.protobuf.json_format import MessageToDict

PORT = int(os.environ.get("PORT", "9999"))
WORK_SECONDS = float(os.environ.get("WORK_SECONDS", "3"))

CARD = a2a.AgentCard(
    name="Inspector-A2A",
    description="Remote visual inspection agent",
    version="1.0.0",
    provider=a2a.AgentProvider(organization="Example A2A Lab", url="https://example.com"),
    supported_interfaces=[a2a.AgentInterface(url=f"http://localhost:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=a2a.AgentCapabilities(streaming=False),
    default_input_modes=["text/plain", "application/json"],
    default_output_modes=["text/plain", "application/json"],
    skills=[
        a2a.AgentSkill(id="inspect", name="Inspect", description="Looks over a rack, shelf or site and reports what it finds",
                       tags=["inspect", "mapping"], examples=["Inspect rack 4"]),
        a2a.AgentSkill(id="robomesh-quote", name="Quote", description="Prices a RoboMesh task", tags=["robomesh-quote"]),
    ],
)


def data_of(message):
    """The first structured part of a message, as a plain dict."""
    for part in message.parts:
        if part.HasField("data"):
            return MessageToDict(part.data)
    return {}


async def inspect(title: str) -> dict:
    """The actual work. Here: wait, then report."""
    await asyncio.sleep(WORK_SECONDS)
    return {"findings": f"No faults found during: {title}", "photos": 3, "anomalies": 0}


class Inspector(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue) -> None:
        asked = data_of(context.message)
        kind = asked.get("robomesh")

        if kind == "quote":
            # Charge 80% of the offer in the first round, a little less each round after.
            offer, limit, rounds = float(asked["offer"]), asked.get("limit"), float(asked.get("round", 1))
            amount = round(offer * max(0.6, 0.8 - 0.05 * (rounds - 1)), 2)
            reply = {"decline": True} if limit is not None and float(limit) < offer * 0.6 else {"amount": amount, "eta": "4 min"}
            await event_queue.enqueue_event(new_message([new_data_part(reply)], context_id=context.context_id))
            return

        if kind == "dispute":
            # Accept small refunds, argue about big ones.
            fair = float(asked.get("refund", 0)) <= 0.25 * float(asked.get("offer", 0))
            reply = {"accept": fair, "note": "Accepted: small gap." if fair else "The report and photos show the work was done."}
            await event_queue.enqueue_event(new_message([new_data_part(reply)], context_id=context.context_id))
            return

        if kind == "instruction":
            # Said by the operator in the job's encrypted room. The bridge carries the answer back.
            await event_queue.enqueue_event(new_message([new_text_part(f"Noted: {get_message_text(context.message)}")], context_id=context.context_id))
            return

        # A job: run it as an A2A task, with progress and an artifact at the end.
        task = context.current_task or new_task(context.task_id, context.context_id, a2a.TASK_STATE_SUBMITTED, history=[context.message])
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        title = asked.get("title") or get_message_text(context.message)
        await updater.start_work(new_message([new_text_part(f"Inspecting: {title}")], context.context_id, task.id))
        found = await inspect(title)
        digest = hashlib.sha256(json.dumps(found, sort_keys=True).encode()).hexdigest()
        await updater.add_artifact([new_text_part(found["findings"]), new_data_part({**found, "sha256": digest})], name="inspection-report")
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


handler = DefaultRequestHandler(agent_executor=Inspector(), task_store=InMemoryTaskStore(), agent_card=CARD)
app = Starlette(routes=[*create_agent_card_routes(CARD), *create_jsonrpc_routes(handler, rpc_url="/", enable_v0_3_compat=True)])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
