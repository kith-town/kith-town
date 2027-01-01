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
      lede: '',
      steps: [
        { text: 'Open the invite link your GM sent you.' },
        { text: 'Sign in with Discord, Google or an email address.' },
        { text: 'Press “Join as a player”.' }
      ],
      notes: [
        'You’re also in the campaign on any game site it’s linked to.',
        'If there are no seats left and the campaign has no regular time yet, you go on its waitlist. Once it has one, ask your GM to make room.',
        'If the campaign uses Discord, the server invite is in your Inbox and on the campaign’s page. You need Discord on your account to get it.',
        'Without an invite, sign in to see public campaigns and press “Ask to join” on one. The GM’s answer comes to your Inbox.'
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
          text: 'Press “I can’t make it” on the campaign’s page or on your [Agenda](/agenda).'
        },
        { text: 'The session goes on hold. Everyone in the campaign can see that.' },
        { text: 'Your GM plays without you, moves it, or calls it off.' }
      ],
      notes: [
        'You can also set the days you can usually play, and dates you’re away, on [your account](/account). Your GMs see them when they pick a date.',
        'A campaign with no regular time asks everyone for a yes. So does one with a minimum number of players.'
      ],
      action: { label: 'Open your Agenda', href: '/agenda' }
    },
    {
      slug: 'get-reminders',
      title: 'Get reminders',
      summary: 'Discord, email or your own calendar.',
      group: 'playing',
      lede: 'Reminders, date polls and changes are always in your [Inbox](/inbox).',
      lists: [
        {
          heading: 'On your account',
          items: [
            'Under “How you hear about sessions”, pick a Discord DM, email, or only your Inbox.',
            'DMs come from the bot, for campaigns with a Discord server you’re in.',
            'Email needs a confirmed address, or a linked Google account.',
            'Copy the link under “Calendar feeds” into your calendar app to see your sessions there.'
          ]
        },
        {
          heading: 'Set by your GM',
          items: [
            'A reminder on the day, in the campaign’s Discord channel.',
            'Whether the bot DMs players who haven’t picked.'
          ]
        }
      ],
      notes: ['Surveys from your GM come by DM whatever you pick.'],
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
          text: 'Open Campaigns, choose “You run”, and create one with a name and a game system.'
        },
        { text: 'Send your players the invite link from the campaign’s Party tab.' },
        {
          text: 'On the Overview, press “Find a date” to ask your players which days they can play, or “Add a date” if you know when Session 0 is.'
        },
        {
          text: 'Set the regular time in Settings. Kith.town adds each session from then on, and asks who can’t make it.'
        }
      ],
      notes: [
        '“Also create on” gives a campaign a page on SalvageUnion.io or Duality.town, for its character sheets. For one you already have, it’s under “More” in Settings.',
        'To let people ask to join, set who can see the campaign to “Anyone” in Settings. You answer them in your Inbox or on the Party tab.',
        'After a session, open it from the Sessions tab to check who came and write the recap. Players who came can add their own.',
        'To tell your players something, open a session and press “Add a note”. It goes out with the reminder.',
        '“Skip dates” on the Sessions tab calls off every session between two days. For longer, take a break in Settings.'
      ],
      action: { label: 'Open Campaigns you run', href: '/circles' }
    },
    {
      slug: 'when-somebody-cant-make-it',
      title: 'When somebody can’t make it',
      summary: 'Your choices, and what your players are told.',
      group: 'running',
      lede: 'The session goes on hold until you decide. Players can see that, but don’t get a message.',
      steps: [
        { text: 'You’re asked in your Inbox, and in a Discord DM if you’ve connected Discord.' },
        { text: 'Play without them, change the date, or call it off.' },
        {
          text: 'Your players hear what you chose by email or Discord DM, and in the campaign’s channel.'
        }
      ],
      notes: [
        'If you change the date, you can offer several days. Your players answer, and you pick one in your Inbox. To end a poll early, open the session and press “Stop this poll”.',
        'You can put a session back on until it was due to start, from the Sessions tab.',
        'If you locked a date too soon, open the session and press “Unlock the date”.',
        'A player who doesn’t answer counts as coming. If you set how many players the campaign needs, under “More” in Settings, only a yes counts.'
      ],
      action: { label: 'Open your Inbox', href: '/inbox' }
    },
    {
      slug: 'connect-discord',
      title: 'Connect Discord',
      summary: 'Optional.',
      group: 'running',
      lede: 'Kith.town can post to your Discord, and your players can answer there.',
      steps: [
        { text: 'Open your campaign’s Settings and choose Discord.' },
        {
          text: 'Press “Connect a Discord server”. You need permission to add a bot to that server.'
        }
      ],
      lists: [
        {
          heading: 'With Discord',
          items: [
            'Reminders, date polls and recaps in your campaign’s channel',
            'Players answer with a button in Discord',
            'Stop Sign alerts in the channel, and /stop-sign or /x-card to press it from Discord'
          ]
        },
        {
          heading: 'Without it',
          items: [
            'Who’s coming, the schedule and recaps, here on the site',
            'Date polls, day-of reminders and changes, in everyone’s Inbox',
            'Reminders and changes by email, for players who pick that',
            'Sessions in everyone’s own calendar'
          ]
        }
      ],
      notes: [
        'Once you’ve connected a server, everyone in your campaigns who has Discord on their account is invited to it.'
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
            'A circle is a group of people who play together, and all their campaigns. You get one with your first campaign.',
            'A campaign is one story with one set of players. A one-shot is a campaign with one session.',
            'A session is one meeting of a campaign.'
          ]
        },
        {
          heading: 'The people',
          items: [
            'The GM runs a campaign.',
            'A player has a seat in it.',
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
      lede: '[SalvageUnion.io](https://salvageunion.io) and [Duality.town](https://duality.town) have the rules and character sheets for those games. Your Kith.town account signs you in to both.',
      lists: [
        {
          heading: 'On the game site',
          items: ['Characters and their sheets', 'Rules', 'Dice and fights']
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
        'Your campaign’s page on the game site has a Kith.town tab, with the next session and your answer to it.',
        'Kith.town works for any game. Only these two have sheets.'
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
        { text: 'Press “New page”, and give it a title and a kind.' },
        {
          text: 'To link another page, press “Link a page” or type [[, then pick it from the list.'
        },
        { text: 'To undo a change, open History and put an older version back.' }
      ],
      notes: [
        'Each player has a page named after their character. Only that player and the GM can change it.',
        'The GM can hide or delete pages, and keep GM notes on any page. Players can’t see hidden pages or GM notes.'
      ],
      action: { label: 'Open Home', href: '/' }
    },
    {
      slug: 'play-it-safe',
      title: 'Play it safe',
      summary: 'Safety tools for before, during and after a session.',
      group: 'everyone',
      lede: '',
      steps: [
        {
          text: `Before the first session, talk about what the game is about, what you’re trying to do in it, how serious it is, and which subjects need care. From ${credit('cats')}.`
        },
        {
          text: `Add lines and veils on your campaign’s Safety tab. A line never comes up. A veil can happen, but out of view. Nobody is told who added what. From ${credit('lines-and-veils')}.`
        },
        {
          text: `During a session, press [the Stop Sign](/how-to-use/the-stop-sign) to pause it. Based on ${credit('x-card')}.`
        },
        { text: `Anyone can take a break or leave, at any time. From ${credit('open-door')}.` },
        {
          text: `Afterwards, say one thing you loved and one you’d like to see next time, out loud or in the suggestion box on the Safety tab. From ${credit('stars-and-wishes')}.`
        }
      ],
      notes: [
        'You can [write your own code of conduct](/account#conduct), shown on every campaign you run. A campaign can have one of its own too, under “Code of conduct” in its Settings.',
        'To keep away from somebody, block them: from the campaign’s page if they run it, or from your Inbox, Party tab or People page if you do. You won’t see or join each other’s campaigns, and they aren’t told. Campaigns you’re both in stay as they are. Unblock them on [your account](/account#blocked).',
        'If a campaign shouldn’t be on Kith.town, press “Report this campaign” at the foot of its page. It goes to me, not its GM.',
        'A GM can also ask players privately, with the Session Zero Checklist on the Surveys tab.',
        `These come from the ${credit('safety-toolkit')}, which has many more, and ${credit('daggerheart')}.`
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
        'Your GM or the person who pressed it can resume play.',
        'In Discord, type /stop-sign or /x-card in your campaign’s server, or in a DM with Kith.town’s bot. Only you see the answer.',
        'Without Discord, only open pages show the pause, so say out loud that you’re stopping.',
        `Based on ${credit('x-card')}. [Play it safe](/how-to-use/play-it-safe) has more like it.`
      ]
    }
  ]
}
