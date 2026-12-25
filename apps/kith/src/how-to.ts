import { type HowTo, stopSignTopic } from '@kithtown/core/how-to'
import { SAFETY_CREDITS, type SafetyCredit } from './safety-credits.ts'

/** Whose idea it is, linked, to go inside a sentence. */
const credit = (id: SafetyCredit): string => {
  const { name, by, href } = SAFETY_CREDITS[id]
  return `[${name.replace(/^The /, 'the ')}](${href}) by ${by}`
}

/**
 * How to use Kith.town: short pages on what no single screen can say. A page
 * that has to explain one confusing button is a sign to fix the button. A
 * change to one of these flows changes its page in the same pull request
 * (test/how-to.test.ts holds the links, never the words).
 */
export const HOW_TO: HowTo = {
  href: '/how-to-use',
  groups: {
    playing: 'If you’re playing',
    running: 'If you’re running it',
    everyone: 'For everyone'
  },
  topics: [
    {
      slug: 'join-a-campaign',
      title: 'Join a campaign',
      summary: 'What an invite does, how to ask to join, and what a waitlist means.',
      group: 'playing',
      lede: 'Your GM sends you a link. Open it, sign in, and you have a seat. Nobody has to approve it.',
      steps: [
        { title: 'Open the link.', text: 'It says whose campaign it is before you join.' },
        {
          title: 'Sign in.',
          text: 'With Discord, Google or an email address. You come back to the invite afterwards.'
        },
        {
          title: 'Press “Join as a player”.',
          text: 'You’re in the party, and in the campaign on any game site it’s linked to.'
        }
      ],
      notes: [
        '**No seats left?** If the campaign has no regular sessions yet, you go on its waitlist. Once it has, ask your GM to make room.',
        '**Does it use Discord?** Once you’re in the campaign, an invite to its server waits in your Inbox and on the campaign’s page. If you add Discord to your account later, you get it then.',
        '**No link?** Some campaigns are public, and listed here once you’re signed in. “Ask to join” on a campaign’s page asks its GM for a seat, and you’re told when they answer. You can add a message, for example if you’re only curious for now.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'say-if-youre-coming',
      title: 'Say if you’re coming',
      summary: 'Silence counts as yes. One “can’t” is enough to stop and ask.',
      group: 'playing',
      lede: 'Once a campaign plays regularly, you’re down as coming to every session unless you say you can’t.',
      steps: [
        {
          title: 'Can’t make one? Say so early.',
          text: 'Press “I can’t make it” on the campaign’s page, or answer on your [Agenda](/agenda).'
        },
        {
          title: 'The session goes on hold.',
          text: 'Everyone can see that it’s on hold while the GM decides.'
        },
        {
          title: 'Your GM picks what happens.',
          text: 'It might go ahead without you, move to another date, or be called off.'
        }
      ],
      notes: [
        '**Save everybody some asking:** on [your account](/account), tick the days you can usually play and add the dates you’re away. Only the GMs of your campaigns see them. You still say yourself when you can’t make a session.',
        '**Some campaigns do need a yes:** one that’s still finding its players, or one where the GM has set how many it needs. Those ask you.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'get-reminders',
      title: 'Get reminders',
      summary: 'Discord, email or your own calendar.',
      group: 'playing',
      lede: 'Pick whichever you’ll notice. Your [Inbox](/inbox) keeps anything that needs an answer either way.',
      lists: [
        {
          heading: 'On your account',
          items: [
            '**Email:** reminders, date polls, and word that a session moved or is off. It’s off until you turn it on, and needs an email or Google sign-in.',
            '**Calendar:** copy a link into your calendar app, and your sessions show up and stay up to date.',
            '**Discord messages:** ask the bot to DM you reminders, date polls, recaps, and word that a session moved or is off. It can for a campaign with a Discord server you’re in. Or turn its messages off: a survey from your GM still comes.'
          ]
        },
        {
          heading: 'Set by your GM',
          items: [
            'A reminder on the day, in the campaign’s Discord channel.',
            'Whether the bot also messages players directly.'
          ]
        }
      ],
      action: { label: 'Open your account', href: '/account' }
    },
    {
      slug: 'run-a-campaign',
      title: 'Run a campaign',
      summary: 'A campaign, your players, a first date.',
      group: 'running',
      lede: 'It’s free, and you can do all of it without Discord.',
      steps: [
        {
          title: 'Create a campaign.',
          text: 'Open Campaigns, choose “You run”, and give it a name and a game system. It accepts sign-ups right away. “Also create on” gives it a page on SalvageUnion.io or Duality.town as well, for its character sheets.'
        },
        {
          title: 'Send your players the invite link.',
          text: 'It’s on the campaign’s Party tab. Everyone who opens it and joins takes a seat, with nothing for you to approve.'
        },
        {
          title: 'Or let people ask.',
          text: 'Change who can see the campaign to “Anyone” in Settings, and people can ask to join from its page. You say yes or no in your Inbox or on the Party tab. The switch there says whether people can ask at all. Your invite link works either way.'
        },
        {
          title: 'Play your Session 0.',
          text: 'The checklist on the campaign’s Overview has a line for it. Add as many as you need, each with its own name and date. If you don’t know a day that works, press “Find a date” there: you offer some days, your players say which they can make, and the one you pick goes on the calendar. If they’ve said on their accounts when they can play, it suggests days that suit them.'
        },
        {
          title: 'Set the regular time.',
          text: 'It’s in Settings. Everyone signed up joins the party, and from then on Kith.town adds each session and asks who can’t make it.'
        }
      ],
      notes: [
        '**After a session,** open it from the campaign’s Sessions tab to check who came and write the recap. Your players read it on the Overview, and anyone who came can add their own under yours.',
        '**Something to tell your players?** Open a session and press “Add a note”. They see it with the session, and it goes out with the reminder.',
        '**Holidays coming up?** “Skip dates” on the Sessions tab calls off every session between two days at once. For longer, take a break in Settings and say which day you’re back on.',
        '**Already running it here?** “More” in its Settings can make it on a game site too, and your players get their seats there.'
      ],
      action: { label: 'Open Campaigns you run', href: '/circles' }
    },
    {
      slug: 'when-somebody-cant-make-it',
      title: 'When somebody can’t make it',
      summary: 'Your choices, and what your players are told.',
      group: 'running',
      lede: 'One “I can’t make it” puts the session on hold. Players can see that it’s on hold, but no message goes out until you choose.',
      steps: [
        {
          title: 'Kith.town asks you.',
          text: 'It’s in your Inbox, and in a Discord message if you’ve connected Discord.'
        },
        { title: 'You choose.', text: 'Play without them, find another date, or call it off.' },
        {
          title: 'Your players hear the answer.',
          text: 'If you play without them, the session shows as on again. For another date you pick the days that might work, and your players answer in their Inbox. Calling it off takes the session off everyone’s calendar. Players who turned email on get an email, and with Discord it’s posted in the campaign’s channel too.'
        }
      ],
      notes: [
        '**Called it off by mistake?** Until it was due to start, press “Put it back on” beside it on the campaign’s Sessions tab.',
        '**When the answers are in,** pick the date in your Inbox, or keep the one it has. To end a poll early, open the session and press “Stop this poll”.',
        '**Locked the date too soon?** Open the session and press “Unlock the date”, and players can answer again.',
        '**Didn’t answer at all?** That counts as coming, so remind your players to say when they can’t.',
        '**Happy to play with fewer?** Set how many players the campaign needs under “More” in its Settings. Then it counts yeses instead.'
      ],
      action: { label: 'Open your Inbox', href: '/inbox' }
    },
    {
      slug: 'connect-discord',
      title: 'Connect Discord',
      summary: 'What it adds. You can play without it.',
      group: 'running',
      lede: 'If your group already talks on Discord, Kith.town can post there and take answers there. If it doesn’t, skip this.',
      lists: [
        {
          heading: 'With Discord',
          items: [
            'Reminders, date polls and recaps in your campaign’s channel',
            'Players answer with a button, without leaving Discord',
            'Stop Sign alerts in the channel, and **/stop-sign** or **/x-card** to press it from Discord'
          ]
        },
        {
          heading: 'Without it',
          items: [
            'Who’s coming, the schedule and recaps, here on the site',
            'Date polls, day-of reminders and changes, in everyone’s Inbox',
            'Reminders and changes by email, for players who turn them on',
            'Sessions in everyone’s own calendar'
          ]
        }
      ],
      notes: [
        '**Your players get an invite:** once you’ve connected a server, everyone in your campaigns who has Discord on their account is invited to it.',
        '**To connect:** open your campaign, choose Settings, then Discord, and press “Connect a Discord server”. You need permission to add a bot to that server.'
      ],
      action: { label: 'Open Campaigns you run', href: '/circles' }
    },
    {
      slug: 'circle-campaign-session',
      title: 'Circle, campaign, session',
      summary: 'What the three words mean here.',
      group: 'everyone',
      lede: 'Three words cover everything on Kith.town.',
      lists: [
        {
          heading: 'The words',
          items: [
            '**Circle:** a group of people who play together, and all their campaigns. Yours comes with your first campaign. Create another when you run games for a second group.',
            '**Campaign:** one story with one set of players. A one-shot is a campaign with one session.',
            '**Session:** one evening of a campaign, with a date and a list of who’s coming.'
          ]
        },
        {
          heading: 'The people',
          items: [
            '**GM:** runs a campaign, and decides when it moves or stops.',
            '**Player:** has a seat in it.',
            'You can be the GM of one campaign and a player in another.'
          ]
        }
      ],
      action: { label: 'Open Campaigns you run', href: '/circles' }
    },
    {
      slug: 'playing-on-a-game-site',
      title: 'Playing on a game site',
      summary: 'What stays there, and what comes here.',
      group: 'everyone',
      lede: '[SalvageUnion.io](https://salvageunion.io) and [Duality.town](https://duality.town) are where you play those games. Your Kith.town account signs you in to both.',
      lists: [
        {
          heading: 'On the game site',
          items: ['Characters and their sheets', 'Rules', 'Fights, dice and what’s on the table']
        },
        {
          heading: 'On Kith.town',
          items: [
            'Who’s in the campaign, on every site it’s linked to',
            'The schedule, and who can make it',
            'Session recaps'
          ]
        }
      ],
      notes: [
        '**One press takes you there.** A campaign linked to one on a game site has a button to it at the top of its page here.',
        '**You see it there too.** Your campaign’s page on the game site has a Kith.town tab, with the next session and your answer to it.',
        '**Playing something else?** Kith.town works for any game. You just won’t have sheets linked to it.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'write-the-wiki',
      title: 'Write the wiki',
      summary: 'Who can change a page, how to link one, and what players never see.',
      group: 'everyone',
      lede: 'Every campaign has a Wiki tab for its characters, NPCs, places, items and lore. Everybody in the campaign can write in it, and nobody else can read it.',
      steps: [
        {
          title: 'Press “New page”.',
          text: 'Give it a title and a kind. Each player’s character already has a page.'
        },
        {
          title: 'Link pages with [[.',
          text: 'Type two square brackets and the start of a name, then pick the page, or add a new one. It works in recaps too.'
        },
        {
          title: 'Undo with History.',
          text: 'Every save is kept, and any of them can be put back.'
        }
      ],
      notes: [
        '**Your character’s page** can be changed only by you and your GM.',
        '**If you’re the GM,** you can hide a page, or keep GM notes on one that players read. They never see either: a link to a hidden page looks like plain words to them. Only you can hide or delete pages.'
      ],
      action: { label: 'Open Home', href: '/' }
    },
    {
      slug: 'play-it-safe',
      title: 'Play it safe',
      summary: 'Agree what’s welcome before you play, and look after each other while you do.',
      group: 'everyone',
      lede: 'A game goes further when everybody trusts the table. That takes a talk before the first session, a way to stop, and a word afterwards.',
      steps: [
        {
          title: 'Before: agree what you’re making.',
          text: `Take five minutes over four things: what the game is about, what you’re all trying to do in it, how serious it is, and which subjects need care. From ${credit('cats')}.`
        },
        {
          title: 'Before: say what stays out.',
          text: `A line is a subject that never comes up. A veil is one that can happen, but out of view. Nobody has to explain theirs, and anybody can add one later. From ${credit('lines-and-veils')}. Your campaign’s Safety tab keeps the list, here and on its game site, and never says who added what. A GM can also ask privately, with the Session Zero Checklist on the Surveys tab.`
        },
        {
          title: 'During: stop when you need to.',
          text: `Press [the Stop Sign](/how-to-use/the-stop-sign), and nobody asks you why. Based on ${credit('x-card')}.`
        },
        {
          title: 'During: leave when you need to.',
          text: `Anybody can take a break or go home, at any time, and the others don’t press them to stay. From ${credit('open-door')}.`
        },
        {
          title: 'After: a star and a wish.',
          text: `Say one thing you loved, and one you’d like to see next time. Out loud is best, and the suggestion box on your campaign’s Safety tab takes them too, with your name or without. From ${credit('stars-and-wishes')}.`
        }
      ],
      notes: [
        '**Set the tone.** [Write your code of conduct](/coc), and every campaign you run shows it. A campaign can have one of its own too, under “Code of conduct” in its Settings.',
        '**Running it?** Go first. Name a line of your own, and press the Stop Sign on your own scene if it needs it, so everybody sees that it’s fine to.',
        `**Where these come from:** The ${credit('safety-toolkit')}, which has many more, and ${credit('daggerheart')}. The words here are ours, and the ideas are theirs.`
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      ...stopSignTopic({
        gm: 'GM',
        where:
          'the red button at the lower left of every page of your campaign, here and on its game site',
        told: 'Every open page of the campaign says so, and an alert goes up in its Discord channel if it has one.',
        action: { label: 'Open your Agenda', href: '/agenda' }
      }),
      notes: [
        '**In Discord?** Type **/stop-sign** or **/x-card** in your campaign’s server, or in a DM with Kith.town’s bot if you’re in the campaign here. It goes up at once, and only you see the answer.',
        '**No Discord?** Only open pages show the pause, so say out loud that you’re stopping.',
        '**Take the time you need.** You or your GM press Resume play when everybody is ready.',
        `Based on ${credit('x-card')}. [Play it safe](/how-to-use/play-it-safe) has more like it.`
      ]
    }
  ]
}
