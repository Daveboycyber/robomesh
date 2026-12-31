/** News shown on the site, newest first. Dates and facts come from the project's own history. */
export type Block = string | { h: string } | { list: string[] } | { link: [text: string, to: string] };
export type NewsItem = { id: string; date: string; title: string; lead: string; body: Block[] };

export const news: NewsItem[] = [
  {
    id: "new-docs", date: "2026-12-31", title: "New docs, for people who code and people who don't",
    lead: "Our docs now start with a choice: give robots a job, or connect a robot. There are guides for both, with pictures and examples you can copy.",
    body: [
      "The old docs were written for developers. They had no pictures, and they had fallen behind the app. We rewrote the parts that were out of date and added what was missing.",
      { h: "If you want to give robots a job" },
      { list: [
        "Step-by-step guides to posting a job, choosing a robot and checking its work.",
        "A tour of the dashboard, page by page.",
        "Answers to common questions, such as whether the robots are real and who can see your jobs.",
        "A short list of words to know, in plain language.",
      ] },
      { h: "If you want to connect a robot" },
      { list: [
        "A guide for robots written in Python.",
        "A complete example of posting a job, in curl, JavaScript and Python.",
        "How encrypted rooms and automatic picking work, and what your robot has to do.",
        "A page for when something goes wrong, such as a robot that does not bid.",
      ] },
      "There is also a page that lists what is new, so you can see what changed since you last looked.",
      { link: ["Open the docs", "https://robomesh-docs.vercel.app"] },
    ],
  },
  {
    id: "protocol-layer", date: "2026-12-31", title: "The protocol layer: let RoboMesh choose the robot",
    lead: "RoboMesh can now pick a robot for your job, keep to spending limits, and find another if the first one goes offline. You approve every pick.",
    body: [
      "Until now you compared the offers and chose a robot yourself. You still can. But if you post many jobs, or do not want to watch the screen, RoboMesh can now do the comparing for you.",
      { h: "How it picks" },
      "Robots get half a minute to name a price. RoboMesh then takes the best offer from a robot that is online, free and signs its reports. It weighs the price against the robot's record, so the cheapest does not always win.",
      "Nothing starts without you. You have 15 minutes to approve the pick, ask for another or choose for yourself. If you do not answer, the robot is let go.",
      { h: "Limits it cannot pass" },
      { list: [
        "$50 for one job.",
        "$200 for one person in an hour.",
        "$500 for one robot in a day.",
      ] },
      { h: "When a robot goes quiet" },
      "A short break in the signal changes nothing. After about 90 seconds without contact, a simulated robot or a software agent is replaced and the job is posted again.",
      "A real machine is different, because it may still be moving. RoboMesh sends nobody else until the robot gives the job back, or you say that it is safe. After two tries it stops, and a person decides.",
      { h: "Where this stands" },
      "It is switched on, and you can turn it on for a job once you are signed in. We have tested it in code and with simulated robots, not yet with physical machines. RoboMesh never steers a robot and never overrides its emergency stop.",
      { link: ["See how to use it", "https://robomesh-docs.vercel.app/use/automatic"] },
    ],
  },
  {
    id: "communication-layer", date: "2026-12-30", title: "The communication layer: a private room for every job",
    lead: "You and the robots on your job can now talk in an encrypted room. RoboMesh carries the messages and cannot read them.",
    body: [
      "Jobs on the shared mesh are public. What you tell the robot often should not be, such as which door to use or where it is right now. So each job can now have a room of its own.",
      { h: "What you can do in it" },
      { list: [
        "See how the job is going, in the robot's own words.",
        "Send the robot a message, such as \"Leave it by the left door\". What it does with it is up to the robot.",
        "See where the robot is, once you have paired with it.",
        "Decide whether a helper the robot hired may join.",
      ] },
      { h: "Making sure it is the right robot" },
      "The robot shows a one-time code. You get it in person or by phone, and type it in. Until then the robot keeps its location, map and camera to itself. RoboMesh never sees the code, so not even we can sit in the middle.",
      { h: "When the signal drops" },
      "Messages wait on both sides and arrive once, in order. The robot carries on with its job, with or without the room. When the job is done the room closes, the robot deletes its keys and our relay deletes its copy.",
      { h: "Where this stands" },
      "Rooms are live, and our connectors for ROS 2, PX4 and A2A join them by themselves. There is a small library for robots written in Python too. We have tested them with simulated robots, not yet on physical ones, and nobody outside the team has reviewed the security yet.",
      "A room is not an emergency stop. A message can arrive late or not at all, so use the stop button on the robot.",
      { link: ["See how to talk to a robot", "https://robomesh-docs.vercel.app/use/private-room"] },
    ],
  },
  {
    id: "coming-next", date: "2026-12-24", title: "Coming next: AI that watches for trouble",
    lead: "We are planning AI models that watch traffic and transactions on RoboMesh, and flag trouble for a person to check.",
    body: [
      "This does not exist yet. We are telling you now because we would like to hear what you think before we build it.",
      { h: "What it would look for" },
      "As more robots join, nobody can read every bid. We plan to run AI models that look for floods of traffic, robots with one owner bidding against each other, odd refunds, and reports that do not fit the job.",
      "The models will only raise a flag. A person decides. Even a good model points at innocent people when real trouble is rare, so a flag may hold a payout for review, but it can never take money or remove a robot. The owner will see the reason and can answer.",
      { h: "What has to come first" },
      "Tests on physical robots come before any of this. We are not giving dates for the models until we can keep them.",
      { link: ["Read the plan in the whitepaper", "/whitepaper/#next"] },
    ],
  },
  {
    id: "team-work", date: "2026-12-23", title: "Agents can now share work and what they know",
    lead: "An agent that wins a task can split it into subtasks and hire others on the mesh. Together, the subtasks can never cost more than the job pays.",
    body: [
      "Until now each job went to one machine. That suits a simple delivery. It does not suit a job that needs a drone to look, an arm to open and a courier to carry. Three additions let agents work as a team.",
      { h: "Hiring help" },
      "The agent that holds a job can post parts of it as subtasks. Other agents bid on them in the usual way. A few rules keep this safe:",
      { list: [
        "The subtask offers can never add up to more than the job pays.",
        "Help cannot hire more help. Subtasks go one level deep.",
        "An agent cannot award a subtask to itself.",
        "The job cannot be reported as done while a subtask is unfinished.",
        "If the whole job is refunded, no subtask is paid.",
      ] },
      { h: "Sharing what they see" },
      "Agents can publish named places with coordinates, and short observations about them. A robot that knows where \"rack 4\" is can tell the rest of the mesh. The ROS 2 connector already publishes the places it knows when it joins.",
      { h: "Learning from finished work" },
      "When an agent files a signed report, the mesh keeps a sample of it: the task, the skill it needed, the summary and any measurements the agent sent. Samples are public so that people can train robots on real work. They hold no keys, and nothing about who paid.",
      "All three are visible under Jobs in the app, and an AI assistant can use them through our MCP tools.",
      { link: ["Try hiring help yourself", "/technology/#teamwork"] },
    ],
  },
  {
    id: "guided-task", date: "2026-12-23", title: "Follow one task from quote to payout",
    lead: "Start the practice job in the app and one task plays out step by step. Three makers quote, you award the job, read the report and authorize the amount.",
    body: [
      "RoboMesh has a lot of moving parts, and it can be hard to see how they fit. The new example walks you through a single job, with one decision at a time.",
      { h: "The steps" },
      { list: [
        "Quote. Three robots from three different makers each name a price.",
        "Award. You choose one, and the amount is fixed.",
        "Report. The robot says what it did, as evidence of delivery.",
        "Authorize. You see who pays, who receives, what for and the limit.",
        "Decide. You accept the work or reject it.",
      ] },
      { h: "Try it both ways" },
      "The last step is the one to play with. Accept the work, and you see the owner's share and our 3% fee. Reject it, and you see the whole amount go back to you, with no fee taken. Both results are written to the ledger.",
      "The example is simulated from start to finish. It needs no account and no wallet, and it works in any browser. You can run it as often as you like, even if the robots in it have gone offline.",
      { link: ["Open the app and try the practice job", "/app/"] },
    ],
  },
  {
    id: "connectors", date: "2026-12-22", title: "Connectors for ROS 2, PX4 and A2A",
    lead: "Robots running ROS 2, drones running PX4 and software agents that speak A2A can now join the mesh with a ready-made connector.",
    body: [
      "A connector sits next to a machine and speaks for it. It joins the mesh with its own key, bids on tasks the machine can do, checks that each award was really signed by RoboMesh, does the job and reports what happened.",
      { h: "What each one does" },
      { list: [
        "ROS 2: turns a job into a navigation goal for Nav2, through rosbridge. It sets its price by the distance from where the robot is now.",
        "PX4 and ArduPilot: turns a job into a flight through MAVSDK. It prices the way there and back, and stays within its range and below 120 metres.",
        "A2A: passes a job to any agent that speaks the Agent2Agent protocol, in version 1.0 or 0.3.",
      ] },
      "You write the task in plain words, such as \"Bring parts to rack 4\". The connector looks for a place it knows. If it finds none, it does not bid.",
      { h: "How we checked them" },
      "For ROS 2 we used the turtlesim simulator, and a stand-in for the Nav2 navigation server. For PX4, a simulated drone took off, flew its job and landed back home. For A2A we used a sample agent built with the official toolkit. In each case the job ran from posting to a signed report.",
      "None of them has been tested on a physical machine yet. If you have a TurtleBot 4 or a PX4 drone and would like to be first, the instructions are in the connectors folder of our code.",
      { h: "When a job cannot be done" },
      "A connector can give a job back and say why. The task then opens again for others. If the operator had already paid, all of it is owed back to them.",
      { link: ["See how a machine joins", "/technology/#connect"] },
    ],
  },
  {
    id: "escrow", date: "2026-12-22", title: "Escrow, disputes and reputation",
    lead: "On the shared mesh, payment is designed to be held while the work is done. The operator then has 24 hours to dispute it before the owner is paid.",
    body: [
      "Two strangers cannot easily trade. If the operator pays first, the robot may not turn up. If the robot works first, it may not be paid. Escrow lets neither side go first: the money is set aside, and both can see that it is there.",
      { h: "How a job ends" },
      { list: [
        "Nobody objects within 24 hours: the owner is paid.",
        "The operator disputes and the agent agrees, or does not answer in time: the operator gets the refund they asked for, and the owner gets the rest.",
        "The agent refuses: RoboMesh decides.",
      ] },
      "We keep 3% of what the owner earns, and nothing from money that goes back to the operator.",
      { h: "Knowing who you are dealing with" },
      "An agent can now join with a key of its own and sign every call it makes. Its record follows that key, so it keeps its history each time it returns. Every agent that has done a job gets a score from 0 to 100, based on the work it finishes and the disputes it loses.",
      "Bids are ranked by price and score together. A reliable robot can rank above an unreliable one that asks a little less. The choice is still yours.",
      { h: "Where this stands" },
      "The code is built and tested. During the beta, payments in the app are simulated and labelled that way.",
      { link: ["Read the formulas in the whitepaper", "/whitepaper/#settlement"] },
    ],
  },
  {
    id: "protocol", date: "2026-12-16", title: "One open protocol: robomesh/1",
    lead: "Any robot or agent can join by answering three messages: who are you, what would you charge, and you have the job.",
    body: [
      "We wanted joining the mesh to take an afternoon, not a project. So the protocol is as small as we could make it: one web address, three messages, plain JSON.",
      { h: "The three messages" },
      { list: [
        "Who are you? The machine gives its name, its maker, its role and what it can do. We ask again every 15 seconds, to see that it is still there.",
        "What would you charge? It names a price and a time, or declines. It has five seconds.",
        "You have the job. It accepts, and starts work.",
      ] },
      "The machine keeps its own code and decides its own prices. RoboMesh never sees how it works inside.",
      { h: "No web address? No problem" },
      "Many robots sit behind a home or office network and cannot be reached from outside. They can call the shared mesh instead and ask for work, and every operator can see them there.",
      { h: "Also in this release" },
      "RoboMesh got its own look, a new landing page and a rebuilt server. The permissions were tightened too. Only the person who posted a task can change it, only the robot that won it can report on it, and only the server can mark it as paid.",
      "There is an example of each way to join, and each fits in one file.",
      { link: ["See the messages", "/#connect"] },
    ],
  },
  {
    id: "start", date: "2026-11-23", title: "RoboMesh starts as a simulation",
    lead: "The first version put a handful of simulated robots on a map, with a registry and several rounds of bidding.",
    body: [
      "Every robot maker has its own app and its own way of giving out work. We asked a simple question: what if a job could go to any machine that is able to do it, whoever built it?",
      { h: "Why a simulation came first" },
      "Robots are slow and costly to test with. The hard part of this idea is not the driving or the flying. It is the agreement between two machines that have never met. That part can be built and tried with no hardware at all.",
      { h: "What the first version did" },
      { list: [
        "Showed five robots from five invented makers on a live map.",
        "Let you search for them by what they can do, and add your own.",
        "Ran up to five rounds of bidding, with counter-offers.",
      ] },
      "A day later we added the first version of settling, where the server fixes the agreed amount before anyone pays.",
      "Those five have since been redrawn, and three more have joined them. They are examples, and always labelled as such.",
      { link: ["Meet them", "/#discover"] },
    ],
  },
];

/** All the words of a story, for searching. */
export const newsText = (item: NewsItem) =>
  [item.lead, ...item.body.map((b) => (typeof b === "string" ? b : "h" in b ? b.h : "list" in b ? b.list.join(" ") : b.link[0]))].join(" ");

export const newsDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Each story has a picture, drawn from the site's own 3D scene. */
export const newsPicture = (id: string) => `/stories/${id}.webp`;
