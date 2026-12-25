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
      lede: 'Open the link your GM sent you and sign in. You’re in.',
      steps: [
        { title: 'Open the link.', text: 'It says whose campaign it is before you join.' },
        {
          title: 'Sign in.',
          text: 'With Discord, Google or an email address.'
        },
        {
          title: 'Press “Join as a player”.',
          text: 'You’re in the party, and in the campaign on any game site it’s linked to.'
        }
      ],
      notes: [
        '**No seats left?** If the campaign has no regular sessions yet, you go on its waitlist. Once it has, ask your GM to make room.',
        '**Does it use Discord?** The server invite is in your Inbox and on the campaign’s page. You need Discord on your account to get it.',
        '**No link?** Sign in to see public campaigns, and press “Ask to join” on one. You can add a message. You’ll hear when the GM answers.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'say-if-youre-coming',
      title: 'Say if you’re coming',
      summary: 'You’re in unless you say you can’t.',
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
        '**Set your days:** on [your account](/account), pick the days you can usually play and add the dates you’re away. Only your GMs see them. You still need to say when you can’t make a session.',
        '**Some campaigns need a yes:** new ones without a regular time, and ones where the GM set a minimum number of players.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'get-reminders',
      title: 'Get reminders',
      summary: 'Discord, email or your own calendar.',
      group: 'playing',
      lede: 'Pick any of these. Everything is in your [Inbox](/inbox) too.',
      lists: [
        {
          heading: 'On your account',
          items: [
            '**Email:** reminders, date polls, and word that a session moved or is off. It’s off until you turn it on, and needs an email or Google sign-in.',
            '**Calendar:** copy a link into your calendar app, and your sessions show up and stay up to date.',
            '**Discord messages:** the bot can DM you reminders, date polls, recaps and changes, if you’re in the campaign’s server. You can turn that off. Surveys from your GM still come by DM.'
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
      lede: 'It’s free. You don’t need Discord.',
      steps: [
        {
          title: 'Create a campaign.',
          text: 'Open Campaigns, choose “You run”, and give it a name and a game system. “Also create on” gives it a page on SalvageUnion.io or Duality.town as well, for its character sheets.'
        },
        {
          title: 'Send your players the invite link.',
          text: 'It’s on the campaign’s Party tab. Everyone who opens it and joins takes a seat.'
        },
        {
          title: 'Or let people ask.',
          text: 'In Settings, let “Anyone” see the campaign. People can ask to join from its page, and you answer in your Inbox or on the Party tab. You can turn that off on the Party tab. Your invite link always works.'
        },
        {
          title: 'Play your Session 0.',
          text: 'Add it from the checklist on the Overview. Add as many as you need. No date yet? Press “Find a date” and offer some days. Your players answer, and you pick one.'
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
      lede: 'When a player says they can’t make it, the session goes on hold until you decide. Players see the hold, but don’t get a message.',
      steps: [
        {
          title: 'Kith.town asks you.',
          text: 'It’s in your Inbox, and in a Discord message if you’ve connected Discord.'
        },
        { title: 'You choose.', text: 'Play without them, find another date, or call it off.' },
        {
          title: 'Your players hear the answer.',
          text: 'Play without them, and the session is back on. Find another date, and you pick some days for your players to answer. Call it off, and it leaves everyone’s calendar. It’s emailed to players who turned email on, and posted in Discord if you use it.'
        }
      ],
      notes: [
        '**Called it off by mistake?** Until it was due to start, press “Put it back on” beside it on the campaign’s Sessions tab.',
        '**When the answers are in,** pick the date in your Inbox, or keep the one it has. To end a poll early, open the session and press “Stop this poll”.',
        '**Locked the date too soon?** Open the session and press “Unlock the date”, and players can answer again.',
        '**Didn’t answer at all?** That counts as coming.',
        '**Happy to play with fewer?** Set how many players the campaign needs under “More” in its Settings. Then it counts yeses instead.'
      ],
      action: { label: 'Open your Inbox', href: '/inbox' }
    },
    {
      slug: 'connect-discord',
      title: 'Connect Discord',
      summary: 'Optional.',
      group: 'running',
      lede: 'Kith.town can post to your Discord, and your players can answer there. If you don’t use Discord, skip this.',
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
      lede: '',
      lists: [
        {
          heading: 'The words',
          items: [
            '**Circle:** a group of people who play together, and all their campaigns. Yours comes with your first campaign. Create another when you run games for a second group.',
            '**Campaign:** one story with one set of players. A one-shot is a campaign with one session.',
            '**Session:** one meeting of a campaign.'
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
      summary: 'What’s on each site.',
      group: 'everyone',
      lede: '[SalvageUnion.io](https://salvageunion.io) and [Duality.town](https://duality.town) are where you play those games. Your Kith.town account signs you in to both.',
      lists: [
        {
          heading: 'On the game site',
          items: ['Characters and their sheets', 'Rules', 'Fights, dice and what’s in play']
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
        'The button at the top of a linked campaign opens it on the game site.',
        '**You see it there too.** Your campaign’s page on the game site has a Kith.town tab, with the next session and your answer to it.',
        '**Playing something else?** Kith.town works for any game. Only these two have sheets.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'write-the-wiki',
      title: 'Write the wiki',
      summary: 'Who can change a page, how to link one, and what players never see.',
      group: 'everyone',
      lede: 'Every campaign has a Wiki tab for its characters, NPCs, places, items and lore. Everyone in the campaign can write in it, and nobody else can read it.',
      steps: [
        {
          title: 'Press “New page”.',
          text: 'Give it a title and a kind. Each player already has one, named after their character.'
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
        '**If you’re the GM,** you can hide or delete pages, and keep GM notes on any page. Players can’t see hidden pages or GM notes.'
      ],
      action: { label: 'Open Home', href: '/' }
    },
    {
      slug: 'play-it-safe',
      title: 'Play it safe',
      summary: 'Safety tools for before, during and after a session.',
      group: 'everyone',
      lede: 'Talk before the first session. Stop when you need to. Check in after.',
      steps: [
        {
          title: 'Before: agree what you’re making.',
          text: `Take five minutes over four things: what the game is about, what you’re all trying to do in it, how serious it is, and which subjects need care. From ${credit('cats')}.`
        },
        {
          title: 'Before: say what stays out.',
          text: `A line is a subject that never comes up. A veil is one that can happen, but out of view. Nobody has to explain theirs, and anyone can add one later. From ${credit('lines-and-veils')}. Your campaign’s Safety tab keeps the list, here and on its game site, and never says who added what. A GM can also ask privately, with the Session Zero Checklist on the Surveys tab.`
        },
        {
          title: 'During: stop when you need to.',
          text: `Press [the Stop Sign](/how-to-use/the-stop-sign), and nobody asks you why. Based on ${credit('x-card')}.`
        },
        {
          title: 'During: leave when you need to.',
          text: `Anyone can take a break or leave, at any time. From ${credit('open-door')}.`
        },
        {
          title: 'After: a star and a wish.',
          text: `Say one thing you loved, and one you’d like to see next time. Out loud is best, and the suggestion box on your campaign’s Safety tab takes them too, with your name or without. From ${credit('stars-and-wishes')}.`
        }
      ],
      notes: [
        '**Set the tone.** [Write your code of conduct](/coc), and every campaign you run shows it. A campaign can have one of its own too, under “Code of conduct” in its Settings.',
        '**Running it?** Go first. Add a line of your own.',
        `**Where these come from:** The ${credit('safety-toolkit')}, which has many more, and ${credit('daggerheart')}.`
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
        '**Take the time you need.** Your GM or the person who pressed it can resume play.',
        `Based on ${credit('x-card')}. [Play it safe](/how-to-use/play-it-safe) has more like it.`
      ]
    }
  ]
}
