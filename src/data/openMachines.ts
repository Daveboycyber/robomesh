import type { Agent } from "@/types";

/**
 * Real open-source robots and agents that fit the mesh. Facts come from each project's GitHub
 * page on CHECKED; update them together. These projects are independent of RoboMesh.
 */
export const CHECKED = "15 December 2026";

export type OpenMachine = Pick<Agent, "name" | "maker" | "role" | "capabilities"> & {
  id: string;
  look: NonNullable<Agent["look"]>;
  repo: string;
  license: string;
  stars: number;
  about: string;
  job: string;
};

export const openMachines: OpenMachine[] = [
  {
    id: "so101", name: "SO-101", maker: "The Robot Studio", role: "Desktop robot arm", look: "arm",
    capabilities: ["assemble", "pick-place", "inspect"],
    repo: "TheRobotStudio/SO-ARM100", license: "Apache-2.0", stars: 8522,
    about: "A 3D-printable arm designed with Hugging Face and made to work with the LeRobot library.",
    job: "Sort a tray of parts",
  },
  {
    id: "osr", name: "Open Source Rover", maker: "NASA JPL", role: "Six-wheel rover", look: "rover",
    capabilities: ["terrain", "outdoor", "inspect"],
    repo: "nasa-jpl/open-source-rover", license: "Apache-2.0", stars: 9854,
    about: "A build-it-yourself, scaled-down version of the six-wheel design JPL uses on Mars.",
    job: "Inspect a fence line",
  },
  {
    id: "crazyflie", name: "Crazyflie", maker: "Bitcraze", role: "Nano quadcopter", look: "drone",
    capabilities: ["aerial", "mapping", "navigate-indoor"],
    repo: "bitcraze/crazyflie-firmware", license: "GPL-3.0", stars: 1592,
    about: "Open firmware for a palm-sized quadcopter, used for indoor flight.",
    job: "Map an empty hall",
  },
  {
    id: "openbot", name: "OpenBot", maker: "OpenBot project", role: "Phone-powered car", look: "courier",
    capabilities: ["package", "follow", "navigate-outdoor"],
    repo: "ob-f/OpenBot", license: "MIT", stars: 3944,
    about: "A small vehicle that costs about $50 and uses an Android phone as its brain.",
    job: "Carry a small parcel",
  },
  {
    id: "turtlebot4", name: "TurtleBot 4", maker: "TurtleBot", role: "Indoor mobile robot", look: "disc",
    capabilities: ["navigate-indoor", "mapping"],
    repo: "turtlebot/turtlebot4", license: "Apache-2.0", stars: 171,
    about: "The open packages behind a widely used learning robot for ROS 2.",
    job: "Patrol a corridor",
  },
  {
    id: "rosa", name: "ROSA", maker: "NASA JPL", role: "AI agent for ROS robots", look: "agent",
    capabilities: ["diagnose", "operate-ros"],
    repo: "nasa-jpl/rosa", license: "Apache-2.0", stars: 1709,
    about: "Lets people inspect, diagnose and operate ROS robots in plain language.",
    job: "Find out why a robot stopped",
  },
  {
    id: "rosmcp", name: "ROS MCP Server", maker: "robotmcp", role: "Bridge from AI to robots", look: "agent",
    capabilities: ["operate-ros", "connect-llm"],
    repo: "robotmcp/ros-mcp-server", license: "Apache-2.0", stars: 1564,
    about: "Connects models such as Claude, GPT and Gemini to robots without changing robot code.",
    job: "Give a robot a spoken order",
  },
  {
    id: "openhands", name: "OpenHands", maker: "OpenHands", role: "Software agent", look: "agent",
    capabilities: ["write-code", "automate"],
    repo: "OpenHands/OpenHands", license: "MIT", stars: 95611,
    about: "An open coding agent you can host yourself.",
    job: "Write a robot's pickup script",
  },
];

export const repoUrl = (repo: string) => `https://github.com/${repo}`;
