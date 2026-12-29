/**
 * Tasks on the mesh are plain text, like "Inspect rack 4" or "Go to 3.5, 2". A connector finds
 * where to go in the title: first a named place it knows, then coordinates written out.
 * A title with neither is not a job for this machine, so it does not bid.
 */
import { readFileSync } from "node:fs";

export function loadPlaces(file, fallback) {
  if (!file) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}

const words = (s) => s.toLowerCase().replace(/[^a-z0-9.\- ]+/g, " ").replace(/\s+/g, " ").trim();
const NUMBER = String.raw`(-?\d+(?:\.\d+)?)`;

/** A named place in the title, longest name first so "rack 10" wins over "rack 1". */
export function namedPlace(title, places) {
  const text = ` ${words(title)} `;
  const names = Object.keys(places).sort((a, b) => b.length - a.length);
  const name = names.find((n) => text.includes(` ${words(n)} `));
  return name ? { name, ...places[name] } : null;
}

/** "3.5, 2" or "x 3.5 y 2": a point on a ground robot's map, in metres. */
export function mapPoint(title) {
  const t = title.toLowerCase();
  const xy = new RegExp(String.raw`x\s*=?\s*${NUMBER}[ ,]+y\s*=?\s*${NUMBER}`).exec(t) ?? new RegExp(String.raw`${NUMBER}\s*,\s*${NUMBER}`).exec(t);
  return xy ? { name: `(${+xy[1]}, ${+xy[2]})`, x: +xy[1], y: +xy[2] } : null;
}

/** "40m north 20m east" or "30 m south", optionally "at 15m": metres from home, for a drone. */
export function flightOffset(title) {
  const t = title.toLowerCase();
  const leg = (dir) => new RegExp(String.raw`${NUMBER}\s*m(?:etres|eters)?\s+${dir}`).exec(t)?.[1];
  const north = leg("north") ?? (leg("south") && -leg("south"));
  const east = leg("east") ?? (leg("west") && -leg("west"));
  if (north == null && east == null) return null;
  const alt = new RegExp(String.raw`(?:at|altitude)\s*${NUMBER}\s*m`).exec(t)?.[1];
  return { name: `${+(north ?? 0)} m north, ${+(east ?? 0)} m east`, north: +(north ?? 0), east: +(east ?? 0), ...(alt ? { alt: +alt } : {}) };
}
