"""
Flies one RoboMesh job on a PX4 or ArduPilot drone with MAVSDK: take off, fly to a point given in
metres north and east of home, hold there, return and land. connectors/px4/agent.mjs runs it for
each job it wins; you can also run it by hand.

    pip install mavsdk
    python connectors/px4/fly.py '{"north": 40, "east": 20, "alt": 15, "hold": 5}'

It prints one JSON line per event: {"event": "progress", "text": ...}, then {"event": "done", ...}
or {"event": "error", "message": ...}. MAVSDK_URL is the drone's address (udpin://0.0.0.0:14540 for the
PX4 simulator). The flight log is fingerprinted, so the report can be matched to it later.
"""
import asyncio
import hashlib
import json
import math
import os
import sys
import time

from mavsdk.asyncio import (  # pyright: ignore[reportMissingImports]
    ComponentType,
    Configuration,
    Mavsdk,
)
from mavsdk.asyncio.plugins.action import ActionAsync  # pyright: ignore[reportMissingImports]
from mavsdk.asyncio.plugins.telemetry import TelemetryAsync  # pyright: ignore[reportMissingImports]

URL = os.environ.get("MAVSDK_URL", "udpin://0.0.0.0:14540")
EARTH_M = 6378137.0
ARRIVED_M = 2.0


def say(event, **fields):
    print(json.dumps({"event": event, **fields}), flush=True)


def offset(lat, lon, north, east):
    """A point `north` and `east` metres from (lat, lon)."""
    dlat = north / EARTH_M
    dlon = east / (EARTH_M * math.cos(math.radians(lat)))
    return lat + math.degrees(dlat), lon + math.degrees(dlon)


def distance(lat1, lon1, lat2, lon2):
    north = math.radians(lat2 - lat1) * EARTH_M
    east = math.radians(lon2 - lon1) * EARTH_M * math.cos(math.radians(lat1))
    return math.hypot(north, east)


async def until(check, what, timeout_s):
    end = time.monotonic() + timeout_s
    while time.monotonic() < end:
        if await check():
            return
        await asyncio.sleep(0.5)
    raise TimeoutError(f"{what} did not happen within {timeout_s:.0f} s")


async def fly(job):
    north, east = float(job.get("north", 0)), float(job.get("east", 0))
    alt, hold = float(job.get("alt", 15)), float(job.get("hold", 5))
    log = []  # (t, lat, lon, relative altitude): the flight, fingerprinted at the end

    config = Configuration.create_with_component_type(ComponentType.GROUND_STATION)
    async with Mavsdk(config) as mavsdk:
        await mavsdk.add_any_connection(URL)
        say("progress", text=f"connecting to the drone at {URL}")
        system = await mavsdk.first_autopilot(timeout_s=30.0)
        if system is None:
            raise ConnectionError(f"no drone answered at {URL} within 30 s")
        action, telemetry = ActionAsync(system), TelemetryAsync(system)

        say("progress", text="waiting for GPS and a home position")
        await until(telemetry.health_all_ok, "the drone's preflight checks", 90)
        home = await telemetry.home()
        target = offset(home.latitude_deg, home.longitude_deg, north, east)

        async def record():
            while True:
                p = await telemetry.position()
                log.append((round(time.time(), 2), round(p.latitude_deg, 7), round(p.longitude_deg, 7), round(p.relative_altitude_m, 2)))
                # For the job's encrypted room. RoboMesh itself never sees it.
                if len(log) % 10 == 1:
                    say("at", lat=log[-1][1], lon=log[-1][2], alt=log[-1][3])
                await asyncio.sleep(1)

        recorder = asyncio.create_task(record())
        start = time.time()
        try:
            await action.set_takeoff_altitude(alt)
            await arm(action)
            say("progress", text=f"armed, taking off to {alt:.0f} m")
            await action.takeoff()
            await until(lambda: alt_at_least(telemetry, alt * 0.9), "take-off", 60)

            say("progress", text=f"flying {north:.0f} m north, {east:.0f} m east")
            await action.goto_location(target[0], target[1], home.absolute_altitude_m + alt, 0)

            async def arrived():
                p = await telemetry.position()
                left = distance(p.latitude_deg, p.longitude_deg, *target)
                if int(time.time()) % 5 == 0:
                    say("progress", text=f"{left:.0f} m to go")
                return left < ARRIVED_M

            await until(arrived, "reaching the point", 300)
            say("progress", text=f"over the point, holding {hold:.0f} s")
            await asyncio.sleep(hold)

            say("progress", text="returning home")
            await action.return_to_launch()

            async def landed():
                return not await telemetry.in_air()

            await until(landed, "landing back home", 300)
            await asyncio.sleep(2)
        finally:
            recorder.cancel()

        battery = await telemetry.battery()
        p = await telemetry.position()
        back = distance(p.latitude_deg, p.longitude_deg, home.latitude_deg, home.longitude_deg)
        flown = sum(distance(a[1], a[2], b[1], b[2]) for a, b in zip(log, log[1:]))
        say("done",
            summary=f"Flew to {north:.0f} m N, {east:.0f} m E at {alt:.0f} m, held {hold:.0f} s, landed home",
            telemetry=f"px4 {flown:.0f} m flown in {time.time() - start:.0f} s, landed {back:.1f} m from home, battery {battery.remaining_percent:.0f}%, {len(log)} fixes",
            outputHash=hashlib.sha256(json.dumps(log).encode()).hexdigest())


async def arm(action, tries=15):
    """PX4 refuses to arm until it has seen this ground station for a moment; keep asking."""
    for attempt in range(tries):
        try:
            return await action.arm()
        except Exception as error:
            if attempt == tries - 1:
                raise
            if attempt == 0:
                say("progress", text=f"drone not ready to arm yet ({error}), retrying")
            await asyncio.sleep(2)


async def alt_at_least(telemetry, metres):
    return (await telemetry.position()).relative_altitude_m >= metres


if __name__ == "__main__":
    try:
        asyncio.run(fly(json.loads(sys.argv[1] if len(sys.argv) > 1 else "{}")))
    except Exception as error:  # reported as a line, so the agent can give the job back
        say("error", message=f"{type(error).__name__}: {error}")
        sys.exit(1)
