// THE DIALOGUE TREE: what Starby says when you right-click him, and the answers you can pick.
// Edit freely: this file is just data. ./dialogue.js shows it and runs the actions.
//
// RULE: at most 7 answers per node (MAX_OPTIONS in ./dialogue.js): they sit in a horseshoe around
// him, 3 on each side. With an odd count, the last answer sits centered under him. Split bigger
// lists into sub-nodes (see the games: Action / Chill).
//
// A node:
//   nodeId: {
//     line: 'what he says',            // shown in the box above his head
//                                      // or an array: one picked at random each time
//                                      // or a function (ctx) => string, for lines that depend on state
//     options: [ ...answers ],         // the boxes around him: left, right, left, right, ...
//     pose: 'wink',                    // optional: a face he makes while saying it ('wink',
//                                      // 'glistening', 'playful', 'spittle', 'grumpy'...), or
//                                      // { face, for: seconds }
//   }
//
// An answer (option):
//   { label: 'what you say',
//     next: 'nodeId',                  // go to another node (his reply; the new boxes burst out of
//                                      // the box you picked), and/or...
//     action: 'shop',                  // ...do something, then close (see runAction in ./dialogue.js):
//                                      //   'close'  'shop'  'settings'  'admin'  'quit'  'devtools'
//                                      //   'focus'  'unfocus'  'stop-event'
//                                      //   'game:<name>'          ask him to play that game (events/games.js)
//                                      //   'starby:<fn>[:<arg>]'  call a DevTools helper, window.starby.<fn>(arg)
//     say: 'okay!',                    // optional: a line he says (speech bubble) after the boxes close
//                                      //   (or a function (ctx) => string, picked each time)
//     pose: 'playful',                 // optional: the face he makes saying it (same forms as a node's
//                                      //   pose, or a list played in order: ['happy', 'wink'])
//     secret: { lead, text, next },    // optional: the boxes go, he does the secret lean-in
//                                      //   (events/secret.js) saying `lead`, then `text` up close,
//                                      //   then the chat opens again at node `next`
//     show: (ctx) => true,             // optional: only show this answer when it returns true
//   }
//   More actions: 'starbits:<n>' (he throws n starbits out), 'sleep' (falls asleep right there).
//
// Chat stage directions (optional, on a node):
//   options: (ctx, from) => [...]      a function instead of a list (the random chat topics below)
//   spin: 2                            after his line pops, he spins 2 quick turns; then the answers
//   more: [{ line, pose }, ...]        more lines AFTER his line, one replacing the other (each stays
//                                      up long enough to read), then the answers
//   A node with NO options plays its line (+ spin / more) and then closes on its own:
//   then: 'sleep'                      ...running this action as it closes
//   endPose: 'wink'                    ...and making this face
//   endSay: 'line'                     ...and saying this (speech bubble)
//
// 'start' is the node right-clicking opens. 'busy' opens instead while a game / sky event is on,
// and 'focus' while he's in focus mode.
// To write the chat: fill in the 'chat' node and add your own nodes, linking them with `next`.
import { GAMES, restLeft, gameEnabled } from '../events/games.js';
import { emotionOn } from '../behaviors/mood.js';
// Settings → Emotions: the nap answers only show while Asleep is on.
const canNap = () => emotionOn('asleep');

const focusing = (ctx) => ctx.activeEvent() === 'focus';
// Lonely-sad (behaviors/mood.js: bored and sad instead of sleepy). Unlocks the "What's wrong?" talk.
const lonely = (ctx) => ctx.pet.mood === 'sad' && ctx.pet.sadKind === 'lonely';

// Games, split in two so no menu has more than 7 answers (each list + Back ≤ 7, dialogue.js MAX_OPTIONS).
// A game added to GAMES (events/games.js) also needs adding to one of these lists.
const ACTION_GAMES = ['tag', 'pong', 'catch', 'hoop-shot', 'volleyball', 'runner'];
const CHILL_GAMES = ['hide-seek', 'starby-says', 'constellation', 'memory', 'shuffle'];
// Games switched off in Settings → Games are hidden (show), and so is a list with none left on.
const gameOptions = (names) => names
  .map((name) => GAMES.find((g) => g.name === name))
  .filter(Boolean)
  .map((g) => ({ label: g.label, action: `game:${g.name}`, show: () => gameEnabled(g.name) }));
const anyOn = (names) => () => names.some((name) => gameEnabled(name));

// While he needs a rest after a game he just says he's tired (no countdown shown), else `fresh`.
const TIRED = ["i'm still a little tired...", 'phew... still catching my breath', 'still a bit sleepy from that last game...'];
const restOr = (fresh) => (ctx) => pick(restLeft(ctx) > 0 ? TIRED : fresh);

// "Wanna play a game?": rested → the game menu; still resting after a game → he says he's tired
// right away (node gamesTired, which then closes), instead of only after you've picked a game.
// Two answers with opposite `show`s, so only one is ever on screen (still one box).
const tired = (ctx) => restLeft(ctx) > 0;
const anyGameOn = anyOn([...ACTION_GAMES, ...CHILL_GAMES]);
const playGame = (label = 'Wanna play a game?') => [
  { label, next: 'games', show: (ctx) => anyGameOn() && !tired(ctx) },
  { label, next: 'gamesTired', show: (ctx) => anyGameOn() && tired(ctx) },
];

// The end of a chat branch: answers that close the chat (no Back). `goodbye` (optional) = a line he
// says as the boxes go back in, on the second answer ("Talk to you later!" -> "byeee!").
function end(first, second = 'Talk to you later!', goodbye = null) {
  return [
    { label: first, action: 'close' },
    { label: second, action: 'close', say: goodbye || randomBye },
  ];
}
// (A function, so it's picked fresh every time instead of once when the app starts.)
const randomBye = () => pick(['byeee!', 'talk soon!', 'see ya! *twinkle*']);
// A lone "Talk to you later!" ending (with his goodbye line, or a random one).
const later = (goodbye = null) => ({ label: 'Talk to you later!', action: 'close', say: goodbye || randomBye });

// ---- Chat topics ----
// "Let's chat!" shows CHAT_PICKS of these, picked at random (+ Back = 6, the most that fit). Add a
// topic here and write its nodes in the Chat section of TREE below.
const CHAT_TOPICS = [
  { label: 'Do you miss your star friends?', next: 'chatFriends' },
  { label: "What's your favorite moon?", next: 'chatMoon' },
  { label: 'How long have you been a star?', next: 'chatAge' },
  { label: 'Is there alien life out there?', next: 'chatAliens' },
  { label: "How's my desktop?", next: 'chatDesktop' },
  { label: 'Can you grant wishes?', next: 'chatWish' },
  { label: 'Are you a real star?', next: 'chatReal' },
  { label: 'Can I go to space?', next: 'chatSpace' },
  { label: "What's your favorite animal?", next: 'chatAnimal' },
  { label: 'Is space scary?', next: 'chatScary' },
  { label: "What do you eat?", next: 'chatEat' },
  { label: "Do you ever sleep?", next: 'chatSleep' },
  { label: "Have you been to a black hole?", next: 'chatBlackHole' },
  { label: "Is the sun your mom?", next: 'chatSun' },
  { label: "What's Pluto up to?", next: 'chatPluto' },
  { label: "What do you do when I'm away?", next: 'chatAway' },
  { label: "Where do starbits come from?", next: 'chatStarbits' },
  { label: "Who's the best at games?", next: 'chatBest' },
  { label: "Would you rather be a planet or a star?", next: 'chatRather' },
  { label: "Do you believe in ghosts?", next: 'chatGhosts' },
  { label: "I'm supposed to be working...", next: 'chatWork' },
];
const CHAT_PICKS = 5;
let chatPicked = null; // the topics showing right now
// New picks each time the chat opens from the main menu ('start'); Back from a topic keeps them.
function chatOptions(from) {
  if (!chatPicked || from === 'start' || from === null) {
    const deck = [...CHAT_TOPICS];
    for (let i = deck.length - 1; i > 0; i--) { // shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    chatPicked = deck.slice(0, CHAT_PICKS);
  }
  return [...chatPicked, { label: 'Back', next: 'start' }];
}
// "I give up..." in the flurpzles talk: closes, and he sticks his tongue out.
const GIVE_UP = { label: 'I give up...', action: 'close', pose: 'playful' };

export const TREE = {
  start: {
    line: (ctx) => {
      const { mood } = ctx.pet;
      if (focusing(ctx)) return pick(['oh! hi! need something?', 'hm? what is it?']);
      if (mood === 'mad') return pick(['...what.', 'hmph. what do you want?']);
      if (mood === 'sleepy') return pick(["*yawn* huh? what's up?", 'mmh... hi...']);
      if (lonely(ctx)) return pick(['oh... you came to talk to me?', 'hi... *sniff*', "oh. hey. didn't think anyone would stop by."]);
      if (mood === 'sad') return pick(['oh... hey.', 'hi...']);
      return pick(["hey, what's up?", "hi hi! what's up?", "ooh, hi! what's going on?"]);
    },
    options: [
      // Lonely: "What's wrong?" takes Let's chat!'s spot (same box, so still at most 6 answers).
      { label: "What's wrong?", next: 'sad', show: lonely },
      { label: "Let's chat!", next: 'chat', show: (ctx) => !lonely(ctx) },
      { label: 'Wanna shop?', action: 'shop', say: 'ooh, shopping!' },
      ...playGame(),
      { label: 'It\'s time to focus', action: 'focus', show: (ctx) => !focusing(ctx) },
      { label: "Okay, I'm done focusing!", action: 'unfocus', show: focusing }, // (focusing opens 'focus' instead)
      { label: 'Never mind', action: 'close' },
      { label: 'Settings', next: 'settings' },
    ],
  },

  // ---- Focus menu ----
  // Right-clicking him WHILE he's in focus mode opens this instead of 'start' (dialogue.js).
  // The toggles read pet.focusWander / pet.focusTalk, which events/focus.js keeps up to date, and
  // switch them through window.starby.focusWander / focusTalk (set up in events/focus.js).
  focus: {
    line: ['oh! hi! need something?', 'hm? what is it?'],
    options: [
      // Walk around along the bottom of the screen (dragging still works; focus keeps going)...
      { label: 'Stretch your legs!', action: 'starby:focusWander:on', show: (ctx) => !ctx.pet.focusWander },
      // ...or stand still in one spot again (the usual focus mode).
      { label: 'Stay still', action: 'starby:focusWander:off', show: (ctx) => Boolean(ctx.pet.focusWander) },
      // Opens the study timer window (src/renderer/timer/; style: Settings → UI → Study Timer).
      { label: 'Start a timer', action: 'starby:openTimer' },
      // Opens the goals checklist window (src/renderer/goals/; saved as goals.md).
      { label: "Let's set goals!", action: 'starby:openGoals' },
      // Lets him chat now and then (speech.js idle chatter) instead of staying quiet...
      { label: 'Talk to me', action: 'starby:focusTalk:on', show: (ctx) => !ctx.pet.focusTalk },
      // ...and back to quiet.
      { label: 'Quiet please', action: 'starby:focusTalk:off', show: (ctx) => Boolean(ctx.pet.focusTalk) },
      // 5th shown, so it sits in the same box as 'start''s Never mind (5th once filtered).
      { label: 'Never mind', action: 'close' },
      { label: "Okay, I'm done focusing!", action: 'unfocus' },
    ],
  },

  // ---- Sad talk ----
  // Only while he's lonely-sad ('start' shows "What's wrong?" instead of "Let's chat!").
  // Answers that comfort him end with action 'starby:cheerUp' (behaviors/mood.js): he's happy again,
  // and the answer's `say` is his thank-you. Leaving ("Sorry, I have to go") keeps him sad.
  sad: {
    line: ["i just... feel kinda lonely.", "i was sitting here by myself for ages. it's fine. ...it's not fine.", "everyone's always so busy..."],
    pose: 'sad',
    options: [
      { label: "I'm here now!", next: 'sadHere' },
      { label: 'Want to talk about it?', next: 'sadTalk' },
      ...playGame(), // a game cheers him up too
      { label: 'Sorry, I have to go', action: 'close', say: 'oh... okay. bye...' },
    ],
  },
  sadHere: {
    line: ['you mean it? ...okay. that helps. a lot, actually.', 'really? you came over just for me?'],
    pose: 'glistening',
    options: [
      { label: 'Of course!', action: 'starby:cheerUp', say: "hehe. okay! i feel way better!" },
      { label: 'Always, buddy', action: 'starby:cheerUp', say: 'buddy! ...i like that. thanks!' },
    ],
  },
  sadTalk: {
    line: "it's just... up there, stars are never alone. there's billions of us. down here it's just me and your cursor.",
    pose: 'sad',
    options: [
      { label: "You've got me!", action: 'starby:cheerUp', say: "...yeah. i do, huh? hehe" },
      { label: 'My cursor is a great friend', next: 'sadCursor' },
      { label: "I'm sorry, Starby", action: 'starby:cheerUp', say: "it's okay. talking helps. thanks for asking" },
    ],
  },
  sadCursor: {
    line: "it is pretty great. it never sits still though. ...hey, you're kinda funny.",
    pose: 'wink',
    options: [
      { label: 'Hehe, I try', action: 'starby:cheerUp', say: "okay, you cheered me up. don't tell anyone" },
      { label: 'Feel better?', action: 'starby:cheerUp', say: 'yeah! way better. thanks, friend!' },
    ],
  },

  // ---- Chat ----
  // Written in chat-script.txt (project root) and copied in here. Starby is fun, outgoing and
  // excited, but he's seen basically everything (he's made of starlight), so your questions are a
  // little bit silly to him. All lowercase, no emojis, never "ai" / bots / programs.
  // "Let's chat!" shows CHAT_PICKS topics picked at random from CHAT_TOPICS (+ Back); coming Back
  // from a topic keeps the same ones, opening the chat again from the main menu picks new ones.
  // Middle nodes have a Back; nodes where every answer ends the chat don't (end(), later()).
  // `pose` = a face he makes while saying the line (frames.js faces: happy, wink, glistening,
  // playful, spittle, sad, up, grumpy, mad, dizzy, yawning, sleepy, ...).
  chat: {
    line: [
      'ooh, chat time! ask me anything!',
      "ask away! i've seen it all, probably.",
      'yay, questions! go go go!',
      "chat time! i've been saving up stuff to say for like a billion years.",
    ],
    options: (ctx, from) => chatOptions(from),
  },

  // -- Do you miss your star friends? --
  chatFriends: {
    line: "sometimes! but i'm made of light, so i can visit them whenever i want. zoom!",
    options: [
      { label: 'What are their names?', next: 'chatFriendNames' },
      { label: "Wait, you're light speed?", next: 'chatLightSpeed' },
      { label: 'Can I meet them?', next: 'chatFriendsMeet' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatFriendNames: {
    line: 'gavin, jeremy, ian and legrand! rock stars, all four of them.',
    pose: 'glistening',
    options: end('They sound awesome!'),
  },
  chatFriendsMeet: {
    line: "they're kinda far... like, really far. but i'll tell them you said hi!",
    options: [
      { label: 'Aww, thanks!', action: 'close' },
      { label: 'Tell them hi!', action: 'close', say: 'will do! *twinkle*' },
      { label: 'How far?', action: 'close', say: 'ehh about like 43 of your lifetimes or something like that', pose: 'playful' },
    ],
  },
  chatLightSpeed: {
    line: 'yep! wanna see me go to the moon and back? ...done. wanna see it again?',
    pose: 'playful',
    options: [
      { label: 'Do it again!', next: 'chatLightSpeedAgain' },
      { label: "I didn't see anything...", next: 'chatLightSpeedBlink' },
      { label: 'Back', next: 'chatFriends' },
    ],
  },
  chatLightSpeedAgain: {
    line: '...and back! that was the fastest one yet. you blinked, huh?',
    pose: 'wink',
    options: [
      { label: "I don't believe you", next: 'chatLightSpeedDoubt' },
      { label: 'Wow, okay!', action: 'close' },
      later(),
      { label: 'Back', next: 'chatLightSpeed' },
    ],
  },
  chatLightSpeedBlink: {
    line: "exactly! that's how fast i am. hehe.",
    pose: 'playful',
    options: [
      { label: 'Liar!', next: 'chatLightSpeedDoubt' },
      later(),
      { label: 'Back', next: 'chatLightSpeed' },
    ],
  },
  // From "I don't believe you" and "Liar!". No Back (the script's [NO BACK]).
  chatLightSpeedDoubt: {
    line: 'rejecting the evidence of your eyes and ears... sad!',
    pose: [{ face: 'spittle', for: 1.92 }, 'playful'], // spit-laugh, then tongue out
    options: end('Fine, I believe you!'), // (the script had no answers here yet)
  },

  // -- What's your favorite moon? --
  chatMoon: {
    line: "mmm... io! it's fun to say. io. io... io!",
    pose: 'playful',
    options: [
      { label: "That's Jupiter's moon, right?", next: 'chatMoonJupiter' },
      { label: 'Say it again!', next: 'chatMoonAgain' },
      { label: 'What about our moon?', next: 'chatMoonOurs' },
      { label: 'I disagree', action: 'close', say: "and i don't care!", pose: { face: 'spittle', for: 1.92 } },
      { label: 'Was our moon landing faked?', next: 'chatMoonLanding' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatMoonJupiter: {
    line: 'look at you! the volcano one. 10/10 moon.',
    pose: 'glistening',
    options: end('Got it.'),
  },
  chatMoonAgain: {
    line: 'io! ...okay, that one was just for you.',
    pose: 'wink',
    options: end('Haha, thanks!', 'Talk to you later!', 'io! io! byeee!'),
  },
  chatMoonOurs: {
    line: "the moon? classic. a little dusty, but i'd never say that to its face.",
    options: end('Haha, okay!'),
  },
  chatMoonLanding: {
    line: 'nah, that was real. wrong moon tho',
    pose: 'wink',
    options: [ // (no Back)
      { label: 'What?', action: 'close', say: "i've said too much" }, // he clams up
      { label: 'Which one is made of cheese?', next: 'chatMoonCheese' },
    ],
  },
  chatMoonCheese: {
    line: 'idk, ask wallace and gromit',
    pose: 'playful',
    options: end('Haha, okay!'),
  },

  // -- How long have you been a star? --
  chatAge: {
    line: "rude! you can't just ask a star that!",
    pose: { face: 'grumpy', for: 1.2 }, // (the mad frames, slower)
    options: [
      { label: 'Hey! I was just wondering!', next: 'chatAgeWondering' },
      { label: "Oh, my bad, I'm sorry!", next: 'chatAgeSorry' },
      { label: "I didn't know!", action: 'close', say: 'curiosity killed the cosmic cat or something idk' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatAgeWondering: {
    line: 'okay, okay... about one zabillion years. give or take a weekend.',
    options: end('Wow, okay!'),
  },
  chatAgeSorry: {
    line: "it's okay! you're still my friend :)",
    pose: 'glistening',
    options: end('Yay!', 'Talk to you later!', 'bye, friend!'),
  },

  // -- Is there alien life out there? --
  chatAliens: {
    line: "bruh. you're looking at one.",
    options: [
      { label: 'No, like ALIEN aliens', next: 'chatAliensReal' },
      { label: 'Space must be scary alone', next: 'chatAliensAlone' },
      { label: 'I mean like scary aliens', next: 'chatAliensScary' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatAliensReal: {
    line: 'yes, duh! have you never seen e.t.?',
    options: [
      { label: 'Wait, that was real?!', next: 'chatAliensDocumentary' },
      { label: 'Back', next: 'chatAliens' },
    ],
  },
  chatAliensDocumentary: {
    line: 'of course! it was a documentary.',
    pose: 'wink',
    options: [
      { label: 'Huh.', action: 'close' },
      { label: 'What.', action: 'close' },
    ],
  },
  chatAliensAlone: {
    line: 'nah, space is cozy! and aliens are sooo chill.',
    options: [
      { label: 'How chill?', next: 'chatAliensChill' },
      { label: 'Back', next: 'chatAliens' },
    ],
  },
  chatAliensChill: {
    line: "let's just say... martians know how to party.",
    pose: 'playful',
    options: end('Haha, okay!', 'Talk to you later!', 'party on!'),
  },
  chatAliensScary: {
    line: "it's all relative... you're prob scary to aliens too!",
    options: [
      { label: "I'm not scary!", action: 'close', say: "i'm just trying to be wise and stuff..." },
      { label: "Good! I don't want to meet an alien!", action: 'close', say: 'how closed-minded... sad!', pose: 'mad' },
    ],
  },

  // -- How's my desktop? --
  chatDesktop: {
    line: 'pretty neat! honestly one of my favorites.',
    options: [
      { label: 'Aww, thanks!', next: 'chatDesktopThanks' },
      { label: "You've seen others?", next: 'chatDesktopOthers' },
      { label: 'Favorite thing on here?', next: 'chatDesktopFavorite' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatDesktopThanks: {
    line: 'of course! *wink*',
    pose: { face: 'wink', for: 1.2 },
    options: end('Hehe, okay!'),
  },
  chatDesktopOthers: {
    line: 'oh, tons. speed of light and all. yours is top ten though!',
    options: [
      { label: 'Only top ten?!', action: 'close', say: 'make that top 20!' },
      later(),
    ],
  },
  chatDesktopFavorite: {
    line: "the cursor! it's always running around. we're basically best friends.",
    pose: 'glistening',
    options: end('Aww!'),
  },

  // -- Can you grant wishes? --
  chatWish: {
    line: "technically? yes. officially? i'm not allowed to talk about it.",
    pose: 'wink',
    options: [
      { label: 'Please? Just one wish?', next: 'chatWishGo' },
      { label: "I won't tell anyone", next: 'chatWishGo' },
      { label: 'Officially?', action: 'close', say: "official star business... 'nuff said" },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatWishGo: {
    line: 'okay, fine. one tiny wish. go!',
    options: [
      { label: 'I wish for more starbits!', action: 'starbits:5', say: 'done!' }, // a ring of 5 starbits
      { label: 'I wish you could stay forever', action: 'close', say: "aww. that one's easy. i'm not going anywhere" },
      { label: 'I wish for more wishes!', action: 'close', say: 'booooooooooooooooring... wish denied!', pose: 'yawning' },
      { label: 'I wish for world peace!', action: 'close', say: 'why not universal peace... wish denied!', pose: 'yawning' },
      { label: 'I wish to be a star!', action: 'close', say: "easy, you're already a star!", pose: ['happy', 'wink'] },
    ],
  },

  // -- Are you a real star? --
  chatReal: {
    line: "i can't believe you asked me that",
    pose: 'mad',
    options: [
      { label: "Sorry! I'm just in disbelief", next: 'chatRealSpin' },
      { label: 'How can I be so sure though?', next: 'chatRealSecret' },
      { label: 'Then tell me something only a star would know...', next: 'chatRealSecret' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatRealSpin: {
    line: 'well believe! could a fake star do this?',
    spin: 1, // a quick spin, then the answers
    options: [
      { label: 'Uh, probably...', next: 'chatRealSpin2' },
      { label: 'I guess not...', action: 'close', say: 'exactly!', pose: 'happy' },
      { label: 'Back', next: 'chatReal' },
    ],
  },
  chatRealSpin2: {
    line: 'what about this?',
    spin: 2,
    options: [
      { label: 'Uh, probably...', next: 'chatRealFinalTrick' },
      { label: 'You just did it twice!', next: 'chatRealFinalTrick' },
      { label: 'Back', next: 'chatRealSpin' },
    ],
  },
  chatRealFinalTrick: { // no answers: three spins, a wink, and the chat closes
    line: 'fine! behold, my final trick!',
    spin: 3,
    endPose: 'wink',
  },
  chatRealSecret: {
    line: "fine... i'll tell you a star super secret to prove it",
    options: [
      // The secret lean-in (events/secret.js): "okay fine" as he leans in, the secret up close,
      // back to normal size, then the answers come up.
      { label: "I won't tell anyone!", secret: { lead: 'okay fine', text: 'the earth will explode in 3 days', next: 'chatRealEarth' } },
      { label: 'No, actually I believe you', action: 'close', say: 'good answer!', pose: 'playful' },
      { label: 'Back', next: 'chatReal' },
    ],
  },
  chatRealEarth: {
    line: 'the earth will explode in 3 days',
    options: [
      { label: '????????', action: 'close', say: 'relax! i totally lied! serves you right', pose: 'playful' },
      { label: 'WHAT?!', action: 'close', say: 'relax! i totally lied! serves you right', pose: 'playful' },
      { label: 'NOOOOOOOOOOOOO', action: 'close', say: 'relax! i totally lied! serves you right', pose: 'playful' },
      { label: 'HOW DO YOU KNOW!?', action: 'close', say: 'source: i made it up! serves you right', pose: 'playful' },
      { label: "THERE'S NO WAY", action: 'close', say: "you're right, i lied! serves you right", pose: 'playful' },
    ],
  },

  // -- Can I go to space? --
  chatSpace: {
    line: 'nope sorry! humans stay on earth',
    pose: { face: 'spittle', for: 1.92 },
    options: [
      { label: 'Why not!', next: 'chatSpaceWhy' },
      { label: 'No fair!', next: 'chatSpaceFair' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatSpaceWhy: {
    line: "learn ftl travel first... it's simple!",
    options: end('Oh yeah, super simple.'), // (the script's first answer here was blank)
  },
  chatSpaceFair: {
    line: 'what... i love fairs...',
    pose: 'sad',
    options: [
      { label: 'Not that fair!', next: 'chatSpaceCarnival' },
      { label: 'uhhh what', action: 'close', say: 'you gotta keep up...', pose: { face: 'spittle', for: 1.92 } },
      { label: 'Back', next: 'chatSpace' },
    ],
  },
  chatSpaceCarnival: {
    line: 'what fair then? the carnival?',
    options: [
      { label: 'What are you talking about?', action: 'close', say: 'you gotta keep up...', pose: { face: 'spittle', for: 1.92 } },
    ],
  },

  // -- What's your favorite animal? --
  // The sheep ones: he lists them, yawns, and nods off mid-sentence (falls asleep for real: right-
  // clicking does nothing until you shake or throw him awake, like any nap).
  chatAnimal: {
    line: 'on earth?',
    pose: 'playful',
    options: [
      { label: 'Yeah!', next: 'chatAnimalSheep' },
      { label: 'Anywhere!', next: 'chatAnimalSheep' },
      { label: 'No, only alien animals!', next: 'chatAnimalAlien' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatAnimalSheep: {
    line: 'definitely sheep! baaaaa!',
    options: [
      { label: 'You know sheep?', next: 'chatSheepNames' },
      { label: 'What kind of sheep?', next: 'chatSheepKinds' },
      { label: 'Back', next: 'chatAnimal' },
    ],
  },
  chatSheepNames: {
    line: 'yeah! i know tons of sheep!',
    more: [
      { line: "there's sue and sean and sam and sally", pose: { face: 'yawning', for: 3 } },
      { line: 'and... sous... and... ...', pose: { face: 'sleepy', for: 3 } },
    ],
    then: 'sleep',
  },
  chatSheepKinds: {
    line: 'oooooh good question, where do i start...',
    more: [
      { line: "there's merino sheep and suffolk sheep and...", pose: { face: 'yawning', for: 3 } },
      { line: 'dorper... sheep... and... ...', pose: { face: 'sleepy', for: 3 } },
    ],
    then: 'sleep',
  },
  chatAnimalAlien: {
    line: 'definitely green sheep!',
    options: [
      { label: "There's green alien sheep?", next: 'chatAlienSheep' },
      { label: 'Something other than sheep!', next: 'chatFlurp' },
      { label: 'Back', next: 'chatAnimal' },
    ],
  },
  chatAlienSheep: {
    line: "oh yeah there's tons of types too!",
    more: [
      { line: "there's zeep sheep and beezoop sheep and...", pose: { face: 'yawning', for: 3 } },
      { line: 'glarbit... sheep... and... ...', pose: { face: 'sleepy', for: 3 } },
    ],
    then: 'sleep',
  },
  chatFlurp: {
    line: 'hmm... probably flurpzles!',
    options: [
      { label: 'What a weird name!', action: 'close', say: "i wouldn't be talking, human...", pose: 'playful' },
      { label: 'What are those?', next: 'chatFlurpWhat' },
      { label: 'Back', next: 'chatAnimalAlien' },
    ],
  },
  chatFlurpWhat: {
    line: 'like white fluffy four-legged mammals with wool.',
    options: [
      { label: "That's a sheep!", next: 'chatFlurpSheep' },
      GIVE_UP,
      { label: 'Back', next: 'chatFlurp' },
    ],
  },
  chatFlurpSheep: {
    line: "they couldn't be more different",
    options: [
      { label: 'How?', next: 'chatFlurpHow' },
      GIVE_UP,
      { label: 'Back', next: 'chatFlurpWhat' },
    ],
  },
  chatFlurpHow: {
    line: 'well flurpzles say baah but sheep say baaa',
    options: [
      { label: "That's the same", next: 'chatFlurpSame' },
      GIVE_UP,
      { label: 'Back', next: 'chatFlurpSheep' },
    ],
  },
  chatFlurpSame: {
    line: "they're literally spelled differently",
    options: [
      { label: 'any other differences?', action: 'close', say: "nope! that's it", pose: { face: 'spittle', for: 1.92 } },
      GIVE_UP,
    ],
  },

  // -- Is space scary? --
  chatScary: {
    line: 'nahh, the space serpents are pretty chill',
    options: [
      { label: 'Space serpents?!', next: 'chatSerpents' },
      { label: "Uh... that's good to hear.", next: 'chatSerpentsOkay' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatSerpents: {
    line: 'yeah giant alien snakes that eat planets and stuff',
    pose: { face: 'yawning', for: 1.6 },
    options: [
      { label: 'They eat planets?!', next: 'chatSerpentsEat' },
      { label: 'Is Earth safe?!', action: 'close', say: 'totally! earth has no flavor at all!', pose: 'playful' },
      { label: 'Back', next: 'chatScary' },
    ],
  },
  chatSerpentsEat: {
    line: "yeah... they're hungry",
    options: [
      { label: "That can't taste good...", action: 'close', say: 'they offered me a planet once, so good!!', pose: 'glistening' }, // (the script's "twinkling")
      { label: 'Why planets?', next: 'chatSerpentsWhy' },
      { label: 'Back', next: 'chatSerpents' },
    ],
  },
  chatSerpentsWhy: {
    line: 'cuz, the flavor!',
    options: [
      { label: 'What flavor is that?!', action: 'close', say: 'planet flavor', pose: 'wink' },
      { label: 'What about our planet?!', action: 'close', say: 'oh nah. earth is gross! no flavor at all!', pose: 'playful' },
    ],
  },
  chatSerpentsOkay: {
    line: "yeahh, as long as you don't annoy them you're all good!",
    options: [
      { label: 'Is Earth annoying them?', action: 'close', say: "not as long as you don't send any more cars to space!", pose: 'wink' },
    ],
  },

  // ---- More chat topics (first drafts: change freely) ----

  // -- What do you eat? --
  chatEat: {
    line: "starlight, mostly. sometimes a comet if i'm feeling fancy.",
    options: [
      { label: 'What do comets taste like?', next: 'chatEatComet' },
      { label: 'Do you eat starbits?', next: 'chatEatStarbits' },
      { label: 'Do you like pizza?', next: 'chatEatPizza' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatEatComet: {
    line: "like a snow cone that's going way too fast.",
    pose: 'playful',
    options: [
      { label: 'Can I try one?', action: 'close', say: 'one comet coming up! ...in about 4,000 years', pose: 'wink' },
      { label: 'Brain freeze?', action: 'close', say: 'every time. worth it.', pose: { face: 'spittle', for: 1.92 } },
      { label: 'Back', next: 'chatEat' },
    ],
  },
  chatEatStarbits: {
    line: 'no way! those are for you. ...okay, i licked one once.',
    pose: 'playful',
    options: [
      { label: 'How was it?', action: 'close', say: 'crunchy. 3/10. would not lick again' },
      { label: 'Gross!', action: 'close', say: 'you asked!', pose: 'grumpy' },
      { label: 'Back', next: 'chatEat' },
    ],
  },
  chatEatPizza: {
    line: "pizza is the best thing on your whole planet. don't tell the moon i said that.",
    pose: 'glistening',
    options: [
      { label: 'Pineapple on it?', action: 'close', say: "i've seen pineapple pizza on saturn. it's a whole thing there", pose: 'wink' },
      { label: 'Agreed!', action: 'close', say: 'pizza buddies!' },
      { label: 'Back', next: 'chatEat' },
    ],
  },

  // -- Do you ever sleep? --
  chatSleep: {
    line: "stars don't sleep. we just twinkle quieter.",
    options: [
      { label: 'Then what were you doing earlier?', next: 'chatSleepEarlier' },
      { label: 'Do you dream?', next: 'chatSleepDream' },
      { label: 'Wanna take a nap?', action: 'starby:getSleepy', show: canNap }, // "yeah... *yawn*" and off to his nap spot
      { label: 'Back', next: 'chat' },
    ],
  },
  chatSleepEarlier: {
    line: 'resting my eyes. very different.',
    pose: { face: 'grumpy', for: 1.2 },
    options: [
      { label: 'You were snoring!', action: 'close', say: 'that was a solar wind. totally different', pose: 'playful' },
      { label: 'Okay, okay', action: 'close' },
      { label: 'Back', next: 'chatSleep' },
    ],
  },
  chatSleepDream: {
    line: 'all the time! last night i dreamed i was a lamp. it was very bright.',
    pose: 'glistening',
    options: [
      { label: "That's a weird dream", action: 'close', say: "you should see the one where i'm a sock" },
      { label: 'Sounds nice', action: 'close', say: 'it was! people kept turning me on and off though' },
      { label: 'Back', next: 'chatSleep' },
    ],
  },

  // -- Have you been to a black hole? --
  chatBlackHole: {
    line: 'once. 0/10. very clingy.',
    pose: { face: 'grumpy', for: 1.2 },
    options: [
      { label: "What's inside?", next: 'chatBlackHoleInside' },
      { label: 'How did you get out?', next: 'chatBlackHoleOut' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatBlackHoleInside: {
    line: "honestly? a lot of socks. that's where they all go.",
    pose: 'wink',
    options: [
      { label: 'I KNEW it!', action: 'close', say: "mystery solved. you're welcome", pose: 'playful' },
      { label: 'No way', action: 'close', say: "check your drawer. one's missing, right?", pose: 'wink' },
      { label: 'Back', next: 'chatBlackHole' },
    ],
  },
  chatBlackHoleOut: {
    line: "i'm made of light, so... technically i didn't. i'm still in there. hi!",
    pose: 'playful',
    options: [
      { label: 'WHAT', action: 'close', say: 'kidding! ...probably', pose: 'wink' },
      { label: "That's not how it works", action: 'close', say: "you don't know how it works either!", pose: { face: 'spittle', for: 1.92 } },
      { label: 'Back', next: 'chatBlackHole' },
    ],
  },

  // -- Is the sun your mom? --
  chatSun: {
    line: "the sun?! no! she's more like a loud cousin.",
    options: [
      { label: 'Loud how?', next: 'chatSunLoud' },
      { label: "Then who's your mom?", next: 'chatSunMom' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatSunLoud: {
    line: 'always flaring up. every family reunion, solar flares everywhere.',
    options: end('Sounds stressful', 'Talk to you later!'),
  },
  chatSunMom: {
    line: 'a big fluffy nebula! she still sends me space dust every birthday.',
    pose: 'glistening',
    options: [
      { label: 'Aww!', action: 'close' },
      { label: "What's space dust like?", action: 'close', say: 'like regular dust but sparkly. i keep it in a drawer' },
      { label: 'Back', next: 'chatSun' },
    ],
  },

  // -- What's Pluto up to? --
  chatPluto: {
    line: "still upset about the whole 'not a planet' thing. i send him a card every year.",
    pose: 'sad',
    options: [
      { label: 'Is Pluto a planet?', next: 'chatPlutoPlanet' },
      { label: 'What does the card say?', next: 'chatPlutoCard' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatPlutoPlanet: {
    line: 'in my heart? yes. team pluto forever.',
    pose: 'glistening',
    options: [
      { label: 'Team Pluto!', action: 'close', say: 'team pluto! *twinkle*' },
      { label: "It's a dwarf planet", action: 'close', say: "...i'm gonna pretend you didn't say that", pose: 'mad' },
      { label: 'Back', next: 'chatPluto' },
    ],
  },
  chatPlutoCard: {
    line: "'you'll always be a planet to me.' it's very touching.",
    options: [
      { label: "That's sweet", action: 'close' },
      { label: 'Does Pluto write back?', action: 'close', say: "he's 5 light-hours away. the mail is slow", pose: 'wink' },
      { label: 'Back', next: 'chatPluto' },
    ],
  },

  // -- What do you do when I'm away? --
  chatAway: {
    line: 'oh, lots! i race your cursor, i count your icons, i practice my dance moves.',
    options: [
      { label: 'You count my icons?', next: 'chatAwayIcons' },
      { label: 'Show me your dance moves!', next: 'chatAwayDance' },
      { label: 'Do you miss me?', next: 'chatAwayMiss' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatAwayIcons: {
    line: 'every day! you have a lot. you should clean up a little.',
    pose: 'playful',
    options: [
      { label: 'Hey!', action: 'close', say: 'just saying!' },
      { label: "You're right", action: 'close', say: "i'm always right. i'm a star" },
      { label: 'Back', next: 'chatAway' },
    ],
  },
  chatAwayDance: {
    line: 'behold! the twinkle twirl!',
    spin: 2,
    options: [
      { label: 'Wow!', action: 'close', say: 'thank you, thank you', pose: 'glistening' },
      { label: 'Do it again!', next: 'chatAwayDanceAgain' },
      { label: 'Back', next: 'chatAway' },
    ],
  },
  chatAwayDanceAgain: { // no answers: he spins and the chat closes
    line: 'okay, but this is the last one! the triple twinkle twirl!',
    spin: 3,
    endPose: 'wink',
  },
  chatAwayMiss: {
    line: "duh! i keep looking at the door. ...you don't have a door. i look anyway.",
    pose: 'glistening',
    options: [
      { label: 'Aww, I missed you too', action: 'close', say: 'hehe. good', pose: 'glistening' },
      later(),
    ],
  },

  // -- Where do starbits come from? --
  chatStarbits: {
    line: "that's... a very personal question.",
    pose: { face: 'grumpy', for: 1.2 },
    options: [
      { label: 'Please tell me!', next: 'chatStarbitsTell' },
      { label: 'Can I have more?', next: 'chatStarbitsMore' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatStarbitsTell: {
    line: 'fine. they fall off me when i get excited. like glitter.',
    options: [
      { label: "So you're shedding?", action: 'close', say: "i'm SPARKLING. there's a difference", pose: 'mad' },
      { label: 'Get excited then!', action: 'starbits:3', say: 'yay!! see? there they go!', pose: 'glistening' }, // throws 3 starbits
      { label: 'Back', next: 'chatStarbits' },
    ],
  },
  chatStarbitsMore: {
    line: 'ooh, a shopper! whatcha gonna buy with them?',
    pose: 'glistening',
    options: [
      { label: "Let's go shopping!", action: 'shop', say: 'ooh, shopping!' }, // opens the shop
      { label: "I'm saving up", action: 'close', say: 'smart! a star-approved budget' },
      { label: 'Back', next: 'chatStarbits' },
    ],
  },

  // -- Who's the best at games? --
  chatBest: {
    line: "me. obviously. i've been practicing for a zabillion years.",
    pose: 'playful',
    options: [
      { label: 'Prove it!', next: 'chatBestPick' },
      { label: 'I beat you last time', next: 'chatBestLast' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatBestLast: {
    line: 'that was a warm-up. i was letting you win.',
    pose: 'wink',
    options: [
      { label: 'Sure you were', action: 'close', say: 'i WAS!', pose: 'mad' },
      { label: 'Rematch?', next: 'chatBestPick' },
      { label: 'Back', next: 'chatBest' },
    ],
  },
  // Starts the game (a game switched off in Settings isn't shown; if he needs a rest he says so).
  chatBestPick: {
    line: "oh, it's ON. pick your doom!",
    pose: 'playful',
    options: [
      { label: 'Tag', action: 'game:tag', show: () => gameEnabled('tag') },
      { label: 'Pong', action: 'game:pong', show: () => gameEnabled('pong') },
      { label: 'Catch', action: 'game:catch', show: () => gameEnabled('catch') },
      { label: 'Back', next: 'chatBest' },
    ],
  },

  // -- Would you rather be a planet or a star? --
  chatRather: {
    line: 'a star, duh. planets just spin in circles all day.',
    options: [
      { label: 'You spin too!', next: 'chatRatherSpin' },
      { label: 'What about a moon?', next: 'chatRatherMoon' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatRatherSpin: {
    line: "that's different! mine are on purpose. see?",
    spin: 1,
    options: end('Okay, okay!'),
  },
  chatRatherMoon: {
    line: 'too clingy. always following someone around.',
    pose: 'wink',
    options: end('Fair enough'),
  },

  // -- Do you believe in ghosts? --
  chatGhosts: {
    line: 'kinda! some stars you see up there are already gone. spooky, huh?',
    options: [
      { label: 'Wait, really?', next: 'chatGhostsReally' },
      { label: 'Are YOU a ghost?', next: 'chatGhostsMe' },
      { label: 'Back', next: 'chat' },
    ],
  },
  chatGhostsReally: {
    line: 'yep! their light is still traveling. like a postcard from the past.',
    pose: 'glistening',
    options: [
      { label: "That's actually kind of beautiful", action: 'close', say: "i know. i'm full of facts and beauty" },
      { label: "That's creepy", action: 'close', say: 'boo!', pose: 'playful' },
      { label: 'Back', next: 'chatGhosts' },
    ],
  },
  chatGhostsMe: { // no answers: he checks himself, then the chat closes
    line: "no! ...i don't think so. hold on, let me check.",
    more: [
      { line: '*pats self*', pose: 'up' },
      { line: 'nope! all star. phew.', pose: 'glistening' },
    ],
  },

  // -- I'm supposed to be working... --
  chatWork: {
    line: 'say less. want me to help you focus?',
    options: [
      { label: 'Help me focus!', action: 'focus' }, // starts focus mode
      { label: 'Five more minutes', action: 'close', say: "five minutes! i'm timing you", pose: 'wink' },
      { label: 'Back', next: 'chat' },
    ],
  },

  games: {
    line: restOr(['yes!! what kind?', 'ooh, a game! what kind?']),
    options: [
      { label: 'Action games', next: 'gamesAction', show: anyOn(ACTION_GAMES) },
      { label: 'Chill games', next: 'gamesChill', show: anyOn(CHILL_GAMES) },
      { label: 'Back', next: 'start' },
    ],
  },

  // Asked to play while he's still resting after a game: he says so, and the chat closes.
  gamesTired: {
    line: TIRED,
  },

  gamesAction: {
    line: restOr(["let's go! pick one!", 'ooh, which one?']),
    options: [...gameOptions(ACTION_GAMES), { label: 'Back', next: 'games' }],
  },

  gamesChill: {
    line: restOr(['something cozy? pick one!', 'ooh, which one?']),
    options: [...gameOptions(CHILL_GAMES), { label: 'Back', next: 'games' }],
  },

  settings: {
    line: ['settings stuff? sure!', 'what do you want to change?'],
    options: [
      { label: 'Feeling sleepy?', action: 'starby:getSleepy', show: canNap }, // "yeah... *yawn*" → sleepy walk to the taskbar
      { label: 'Open settings', action: 'settings' },
      { label: 'bye starby!', next: 'quit' },
      { label: 'Back', next: 'start' },
    ],
  },

  // HIDDEN: only opens with 3 Shift+right-clicks on him in a row (dialogue.js), not from Settings.
  // (Also in the tray menu's Developer submenu, with a couple more, e.g. "invite you to a game".)
  dev: {
    line: ['beep boop. developer mode!', 'psst... secret menu!'],
    options: [
      // The Developer window (Actions + Admin Settings tabs). This menu is the ONLY way to open it
      // (it's not in the tray menu).
      { label: 'Admin settings', action: 'admin' },
      { label: 'Star shower now', action: 'starby:happening:star-shower' },
      { label: 'Shooting star now', action: 'starby:happening:shooting-star' },
      { label: 'No game rest (5 min)', action: 'starby:noRest:5', say: 'no breaks for 5 minutes!' },
      { label: 'Stop current event', action: 'stop-event' },
      { label: 'Close', action: 'close' },
    ],
  },

  quit: {
    line: ["you're leaving?", 'aww, bye already?'],
    options: [
      { label: 'Yes, quit', action: 'quit' },
      { label: 'No, stay!', next: 'start' },
    ],
  },

  // Right-clicked during a game or a sky event.
  busy: {
    line: ["we're in the middle of something!", "hey! we're busy!"],
    options: [
      { label: 'Keep going', action: 'close' },
      { label: "Let's stop", action: 'stop-event' },
    ],
  },
};

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}
