# Run it with: python3 small_agent.py
import json, os
from http.server import BaseHTTPRequestHandler, HTTPServer

# The only site that may call this robot from a browser.
SITE = os.environ.get("SITE", "https://robomesh.vercel.app")

CARD = {
    "protocol": "robomesh/1",
    "name": "Scout-1",
    "maker": "You",
    "role": "Inspection robot",
    "capabilities": ["inspect"],
}

def answer(message):
    # 1. Who are you?
    if not message:
        return CARD

    # 2. What would you charge?
    if message["type"] == "bid":
        amount, limit = message["task"]["offer"] * 0.85, message["limit"]
        too_low = limit is not None and limit < amount
        return {"decline": True} if too_low else {"amount": amount, "eta": "5 min"}

    # 3. You have the job. Move the robot here.
    print("Starting:", message["task"]["title"], flush=True)
    return {"ok": True}

class Robot(BaseHTTPRequestHandler):
    def reply(self, status, data):
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", SITE)
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def handle_message(self):
        if self.headers.get("Origin", SITE) != SITE:
            return self.reply(403, {})
        try:
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            self.reply(200, {} if self.command == "OPTIONS" else answer(body and json.loads(body)))
        except (ValueError, KeyError, TypeError):
            self.reply(400, {})

    do_GET = do_POST = do_OPTIONS = handle_message

HTTPServer(("127.0.0.1", int(os.environ.get("PORT", 4000))), Robot).serve_forever()
