/**
 * The bot's commands: `/rule` looks one up in the reference, `/roll` rolls dice.
 * A game's own rolls belong in its `@randsum/games` spec, through the kit's
 * `gameCommand`. Every card ends on the family's footer.
 */
import { ContainerBuilder, SlashCommandBuilder, TextDisplayBuilder } from '@discordjs/builders'
import { all, bySlug, type Rule } from 'game-reference'
import { GAME } from 'game-reference/game'
import { entityPath, formatCitation } from 'kithtown'
import {
  botFooter,
  type Command,
  clampContent,
  type RollView,
  rollNotation,
  sourceField
} from 'kithtown/bot'

export const FOOTER: string = botFooter(GAME.site)

/** One card: a heading, its lines, then the footer. */
function card(title: string, ...lines: string[]): RollView {
  const text = [`## ${title}`, ...lines, `-# ${FOOTER}`]
  return [
    new ContainerBuilder().addTextDisplayComponents(
      text.map(content => new TextDisplayBuilder().setContent(content))
    )
  ]
}

const roll: Command = {
  data: new SlashCommandBuilder()
    .setName('roll')
    .setDescription('Roll dice')
    .addStringOption(option =>
      option.setName('dice').setDescription('What to roll, like 2d8+3 or 4d6L').setRequired(true)
    ),
  buildView: ({ options }) => {
    const result = rollNotation(options.getString('dice', true))
    if ('problem' in result) return card('No roll', result.problem)
    return card(String(result.total), `${result.notation}: ${result.rolls.flat().join(', ')}`)
  }
}

/** Discord refuses a card over 4,000 characters in all, so a long rule is cut and its page linked. */
export function ruleCard({ name, slug, text, source }: Rule): RollView {
  return card(
    name,
    clampContent(text, 3000),
    `[Read it on the site](${GAME.site}${entityPath('rules', slug)})`,
    sourceField(formatCitation(source))
  )
}

const rule: Command = {
  data: new SlashCommandBuilder()
    .setName('rule')
    .setDescription('Look up a rule')
    .addStringOption(option =>
      option.setName('name').setDescription('Its name').setRequired(true).setAutocomplete(true)
    ),
  autocomplete: ({ options }) => {
    const typed = options.getFocused()?.value.toLowerCase() ?? ''
    return all('rules')
      .filter(({ name }) => name.toLowerCase().includes(typed))
      .slice(0, 25)
      .map(({ name, slug }) => ({ name, value: slug }))
  },
  buildView: ({ options }) => {
    // A picked suggestion is a slug; a name typed out in full works too.
    const asked = options.getString('name', true)
    const found =
      bySlug('rules', asked) ??
      all('rules').find(({ name }) => name.toLowerCase() === asked.trim().toLowerCase())
    return found ? ruleCard(found) : card('No such rule', 'Pick one from the list as you type.')
  }
}

export const COMMANDS: readonly Command[] = [rule, roll]
