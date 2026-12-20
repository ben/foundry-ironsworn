import { sample } from 'lodash-es'
import type { IronswornItem } from '../item/item'
import { OracleTable } from '../roll-table/oracle-table'
import { IronswornHandlebarsHelpers } from '../helpers/handlebars'

export async function createSfMoveChatMessage(move: IronswornItem<'sfmove'>) {
	const nextOracles = (await OracleTable.forMove(move)).map((o) => ({
		name: o.name,
		uuid: sample(o.uuids)
	}))

	const renderedText = await IronswornHandlebarsHelpers.enrichMarkdown(
		move.system.Text
	)

	const params = { move, nextOracles, renderedText }
	const content = await foundry.applications.handlebars.renderTemplate(
		'systems/foundry-ironsworn/templates/chat/sf-move.hbs',
		params
	)
	await ChatMessage.create({
		speaker: ChatMessage.getSpeaker(),
		content
	})
}
