import type { PublicPage } from '../domain/publicRoutes.ts'

type Page = { title: string; description: string; sections?: string[][]; draft?: boolean }

export const pages: Record<PublicPage, Page> = {
  players: {
    title: 'IPL auction player directory 2027',
    description: 'Compare Mini and Mega Auction availability, starting prices and set assignments for every cricketer in Auction Arena.',
  },
  'mini-auction-players': {
    title: 'Mini Auction players and sets 2027',
    description: 'Plan around your retained squad. Explore the Mini Auction pool in set order, from capped specialists to uncapped picks.',
  },
  'mega-auction-players': {
    title: 'Mega Auction players and sets 2027',
    description: 'Build a squad from scratch. Scout the four marquee sets, compare opening prices and find later alternatives by role.',
  },
  'how-to-play': {
    title: 'How to play an IPL auction with friends',
    description: 'Host a room, invite friends and take a franchise from its first bid to a finished squad in Auction Arena.',
    sections: [
      ['Create a room', 'On the home screen, choose Create, enter a display name and create your room. Claim a franchise before starting. Share the six-character room code or invitation link with friends. Only people play here. Vacant teams never bid.'],
      ['Join your friends', 'Open an invitation to fill in the code automatically, or choose Join and type the code. Connect, enter your name and pick an available franchise. You can switch to a vacant team during play unless you lead the current lot.'],
      ['Choose your challenge', 'In Mini, check the retained players and the purse left for vacancies. In Mega, everyone starts empty. Agree on the pool and clock before the host starts. Try the relaxed clock for a first game.'],
      ['Follow a set', 'Wait for the set introduction to finish. Upcoming shows possible draws, so an alphabetical neighbour may be several lots away. Watch the stage for the actual player and check Teams to see who else needs the same role.'],
      ['Bid or pass', 'Bid at the displayed price to take the lead. If a rival bids higher you can raise again. Pass only when you are done with that player for this lot. If you lead at closing, the player joins your squad and the price comes out of your purse.'],
      ['Finish your squad', 'Count overseas slots before chasing another overseas star. Keep a second choice for scarce roles such as wicketkeeper. After the opening pool, unsold players get one more chance. At completion, compare the final squads and spending.'],
    ],
  },
  'auction-rules': {
    title: 'Auction Arena bidding and squad rules',
    description: 'Check purse limits, price increments, clocks and the second chance round before you bid.',
    sections: [
      ['Who controls the room?', 'Only the creator can start, pause, resume, reset or edit settings. The host must claim a franchise to start. Switching modes resets play to the lobby. A disconnect preserves the claim and host role.'],
      ['Purses', 'Mini uses franchise balances and retained squads. Mega starts at ₹120 crore per team by default. The host can choose common or individual budgets from ₹100 to ₹180 crore. Live edits preserve spending. Pool and retained starting price edits leave completed sales intact.'],
      ['How much can I bid?', 'Each squad has an 18-player minimum target, a hard limit of 25 and up to eight overseas players, including retentions. The engine reserves ₹0.30 crore for each slot still needed to reach 18 after a purchase. With 15 players and ₹5 crore left, you can spend up to ₹4.40 crore on player 16.'],
      ['Bid increments in crore', 'The first bid opens at the base price with a ₹0.30 crore floor. Below ₹1, add ₹0.05. From ₹1 to below ₹2, add ₹0.10. From ₹2 to below ₹5, add ₹0.25. From ₹5 to below ₹10, add ₹0.50. At ₹10 and above, add ₹1. The leader cannot raise their own bid.'],
      ['Set order and draws', 'Mini keeps the listed groups and runs capped sets first. Mega opens with Indian and overseas marquees, then capped Indian, capped overseas, uncapped Indian and uncapped overseas role groups. Draws are random within a set. Bids and passes are locked during introductions.'],
      ['The two clocks', 'Fast gives 8 seconds to open and 6 after each bid. Standard gives 12 and 9, relaxed gives 16 and 12. Custom values range from 3 to 60 seconds. Live clock changes adjust the countdown. Passing rules you out for that lot and can close it early if no active rival can bid.'],
      ['Unsold players', 'A lot with no bids goes unsold. After the opening round these players return once, with each clock halved and rounded up to whole seconds. A player still without a bid stays unsold.'],
    ],
  },
  about: {
    title: 'About Auction Arena',
    description: 'A multiplayer cricket auction simulator for friends who want to try their hand at running a franchise.',
    sections: [
      ['The decisions behind a squad', 'Would you spend a quarter of your purse on one opener? In Auction Arena the answer depends on who else is bidding, how many slots you need and which sets are still to come. Every opposing bid comes from another person in your room.'],
      ['Two ways to play', 'Use Mini to fill gaps in a retained squad or Mega to rebuild from the first marquee draw. The public directory lets friends compare options before anyone starts a room. Prices and purchases are simulated.'],
      ['Independent project', 'Auction Arena is an independent, unofficial simulator. It is not affiliated with or endorsed by the IPL, BCCI or any IPL franchise.'],
    ],
  },
  privacy: {
    title: 'Auction Arena privacy policy',
    description: 'How room data, browser storage, reconnect credentials and optional analytics work in Auction Arena.',
    draft: true,
    sections: [
      ['Playing in a room', 'The server processes your connection, room code, participant identifier, display name, team, bids, passes and chat to synchronise play. Other members receive shared game state including names, claims and messages. Anyone with the code can request the room phase, mode and participation counts. Share invitations carefully.'],
      ['On your device', 'The game uses local storage for your name, client ID, theme and a private reconnect credential per room and participant. Session storage remembers the active room in the tab. Local data can persist across visits. Leaving revokes the credential and clears the active session. Clearing site data can prevent you from reclaiming a team.'],
      ['Server memory and logs', 'The server stores a SHA-256 hash of the reconnect credential. Rooms live in memory and are lost on restart. Rooms with no connections become eligible for cleanup after six hours of inactivity. Administrator authentication is required for traffic counters and live room and user details. Periodic metric logs help monitor load.'],
      ['External services', 'Google Fonts receives browser requests for typefaces. Hosting and font requests can include your IP address and browser information. Optional Sentry error reporting sends error categories and numeric code locations without messages, request details or breadcrumbs. Service providers receive network information such as your IP address.'],
      ['Optional analytics', 'When available, analytics starts only if you opt in on the game entry screen. PostHog receives a random browser ID stored locally, a visit ID, visit duration, returning browser status, device and referral categories, room actions, connection outcomes and auction counts. It may infer country from your IP address. We exclude names, room codes, invitation URLs, credentials and chat. We do not record sessions. Uncheck the option to stop future collection and delete the browser ID. This does not delete past events. You can play without opting in.'],
      ['Your choices', 'Use a nickname and keep personal details out of chat. Public guides and lists work without connecting to a room or starting the game analytics client. Never share credentials or copies of browser storage.'],
    ],
  },
  terms: {
    title: 'Auction Arena terms of use',
    description: 'Guidelines for simulated auctions, responsible room hosting, fair bidding and respectful participation.',
    draft: true,
    sections: [
      ['Simulation only', 'Use Auction Arena for recreational cricket simulations. Purses, contracts and sales have no cash value and confer no rights to real players or teams. Do not use rooms to collect stakes or arrange wagers.'],
      ['Play fairly', 'Control your own team. Do not automate bids, impersonate a participant, reuse another person’s credentials or disrupt rooms or servers. Hosts should agree on settings with the group before changing budgets or resetting a game.'],
      ['Respect the room', 'Share links only with intended guests. Avoid abusive names, harassment, spam and posting private information. Leave a room when you finish on a shared device.'],
      ['Availability and accuracy', 'A restart or connection failure can interrupt play or lose progress. Player information and prices may differ from official records. Team and competition names imply no endorsement.'],
    ],
  },
  contact: {
    title: 'Contact Auction Arena',
    description: 'Prepare a report about a connection issue, a bid or a player listing while keeping room information private.',
    draft: true,
    sections: [
      ['Contact availability', 'A public contact channel has yet to be announced. This page does not collect or send messages.'],
      ['Reporting a game issue', 'Note the approximate time and time zone, device, browser, mode and what happened just before the problem. For an unexpected bid limit, include the remaining purse and squad size.'],
      ['Player corrections', 'Record the name, set code, mode and field you believe needs correction. Include a public reference if available. Keep room codes, invite links, chat, credentials and other players’ names out of reports.'],
    ],
  },
}
