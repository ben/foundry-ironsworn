import type { RollTableDataConstructorData } from '@league-of-foundry-developers/foundry-vtt-types/src/foundry/common/data/data.mjs/rollTableData'
import type { ConfiguredFlags } from '@league-of-foundry-developers/foundry-vtt-types/src/types/helperTypes'
import { compact, max } from 'lodash-es'
import type { IronswornActor } from '../actor/actor'
import type { IronswornItem } from '../item/item'
import { getPackAndIndexForCompendiumKey, IdParser } from '../datasworn2'
import {
	findPathToNodeByTableUuid,
	getCustomizedOracleTrees,
	IOracleTreeNode
} from '../features/customoracles'
import { cursifyRoll } from '../features/dice'
import { DataswornRulesetKey } from '../helpers/settings'
import { hashLookup } from '../helpers/util'
import { DFIOracle, DFIRow } from '../item/types'
import type { IronswornJournalEntry } from '../journal/journal-entry'
import type { IronswornJournalPage } from '../journal/journal-entry-page'

import { OracleTableResult } from './oracle-table-result'
import type { ComputedTableType } from './roll-table-types'

/** Extends FVTT's default RollTable with functionality specific to this system. */
export class OracleTable extends RollTable {
	// missing from the LoFD types package
	declare description: string

	static DEFAULT_ICON = 'icons/dice/d10black.svg'

	/** The custom template used for rendering oracle results */
	static resultTemplate =
		'systems/foundry-ironsworn/templates/rolls/oracle-roll-message.hbs'

	static async getByDfId(
		dfid: string
	): Promise<StoredDocument<OracleTable> | undefined> {
		const isComp = await getPackAndIndexForCompendiumKey(
			'classic',
			'oracle_rollable'
		)
		const dvComp = await getPackAndIndexForCompendiumKey(
			'delve',
			'oracle_rollable'
		)
		const sfComp = await getPackAndIndexForCompendiumKey(
			'starforged',
			'oracle_rollable'
		)
		const allIndexEntries = [
			...(isComp.index?.contents ?? []),
			...(dvComp.index?.contents ?? []),
			...(sfComp.index?.contents ?? [])
		]
		const indexItem = allIndexEntries.find(
			(x) => x.flags?.['foundry-ironsworn']?.dfid === dfid
		)
		return (await fromUuid(indexItem?.uuid ?? '')) as
			| StoredDocument<OracleTable>
			| undefined
	}

	static async getIndexEntryByDsId(dsid: string) {
		const parsed = IdParser.parse(dsid)
		const { index } = await getPackAndIndexForCompendiumKey(
			parsed.rulesPackageId as DataswornRulesetKey,
			'oracle_rollable'
		)
		return index?.find((entry) => {
			return entry.flags?.['foundry-ironsworn']?.dsid === dsid
		})
	}

	/**
	 * The oracles a move offers. Modules can add their own in an 'ironswornMoveOracles' hook by pushing
	 * `{ name, uuids }` onto `oracles`; an oracle with several tables rolls one of them at random.
	 */
	static async forMove(
		move: IronswornItem<'sfmove'>,
		dsids: string[] = move.system.dsOracleIds ?? []
	): Promise<Array<{ name: string; uuids: string[] }>> {
		const tables = compact(
			await Promise.all(dsids.map(async (x) => await OracleTable.getByDsId(x)))
		)
		const oracles = tables.map((t) => ({ name: t.name ?? '', uuids: [t.uuid] }))
		Hooks.call('ironswornMoveOracles', { move, oracles })
		return oracles
	}

	static async getByDsId(
		dsid: string
	): Promise<StoredDocument<OracleTable> | undefined> {
		const parsed = IdParser.parse(dsid)
		const { pack, index } = await getPackAndIndexForCompendiumKey(
			parsed.rulesPackageId as DataswornRulesetKey,
			'oracle_rollable'
		)
		if (!index || !pack) return
		for (const entry of index.contents) {
			if (entry.flags?.['foundry-ironsworn']?.dsid === dsid) {
				return pack.getDocument(entry._id) as any as
					| StoredDocument<OracleTable>
					| undefined
			}
		}
		return undefined
	}

	/**
	 * "Ask the Oracle": Retrieve one or more oracle tables and immediately rolls on them.
	 *
	 * @param ids A table ID, a table UUID, or Dataforged ID. Alternatively, an array of IDs may be provided, and each will be rolled.
	 * @param options Options to configure the `RollTable#draw` method.
	 * @see https://foundryvtt.com/api/classes/client.RollTable.html#draw
	 */
	static async ask(ids: string | string[], options?: RollTable.DrawOptions) {
		if (typeof ids === 'string') ids = [ids]
		const draws: RollTableDraw[] = []

		for await (const id of ids) {
			let tbl: OracleTable | undefined
			switch (true) {
				case /^oracle_rollable:/i.test(id):
					// A Datasworn 2 ID
					tbl = await OracleTable.getByDsId(id)
					break
				case /^(ironsworn|starforged)\/oracles/i.test(id):
					// A Dataforged ID
					tbl = await OracleTable.getByDfId(id)
					break
				case /^(RollTable|Compendium)\./.test(id):
					// A UUID
					tbl = (await fromUuid(id)) as OracleTable | undefined
					break
				case game.tables?.has(id):
					// check world tables
					tbl = game.tables?.get(id)
					break
				default:
					{
						// fall back to oracle packs
						const sfPack = game.packs.get('foundry-ironsworn.starforgedoracles')
						const isPack = game.packs.get('foundry-ironsworn.ironswornoracles')
						tbl = ((await sfPack?.getDocument(id)) ??
							(await isPack?.getDocument(id))) as OracleTable | undefined
					}
					break
			}
			if (tbl == null) {
				logger.warn(`Couldn't find an oracle for ID: ${id}`)
				continue
			} else {
				const result = await tbl.draw(options)
				draws.push(result)
			}
		}
		return draws
	}

	/**
	 * @returns a string representing the path this table in the Ironsworn oracle tree (not including this table) */
	async getDfPath() {
		const trees = await getCustomizedOracleTrees()
		let pathElements: IOracleTreeNode[] | undefined
		for (const tree of trees) {
			pathElements = findPathToNodeByTableUuid(tree, this.uuid)
			if (pathElements?.length > 0) break
		}
		if (pathElements === undefined || pathElements?.length < 1) return ''

		const pathNames = pathElements.map((x) => x.displayName)
		// last node is *this* node
		pathNames.pop()

		return pathNames.join(' / ')
	}

	/** Transforms a Dataforged IOracle table into RollTable constructor data. */
	static getConstructorData(
		oracle: OracleTable.IOracleLeaf
	): RollTableDataConstructorData {
		const description = CONFIG.IRONSWORN.showdown.makeHtml(
			oracle.Description ?? ''
		)
		const maxRoll = max(oracle.Table.map((x) => x.Ceiling ?? 0)) // oracle.Table && maxBy(oracle.Table, (x) => x.Ceiling)?.Ceiling
		const data: RollTableDataConstructorData = {
			_id: hashLookup(oracle.$id),
			flags: {
				'foundry-ironsworn': { dfid: oracle.$id, category: oracle.Category }
			},
			name: oracle.Name,
			description,
			formula: `d${maxRoll as number}`,
			replacement: true,
			displayRoll: true,
			/* folder: // would require using an additional module */
			results: oracle.Table?.filter((x) => x.Floor !== null).map((tableRow) =>
				OracleTableResult.getConstructorData(
					tableRow as DFIRow & { Floor: number; Ceiling: number }
				)
			)
		}
		return data
	}

	/**
	 * Prepares handlebars template data for an oracle roll message.
	 * @remarks This is provided as its own method so that it can be reused to 'fake' rerolls in OracleTable#reroll
	 */
	async _prepareTemplateData(
		results: OracleTableResult[],
		cursedResults: OracleTableResult[] | undefined,
		cursedDie: Roll | undefined,
		roll: null | Roll
	) {
		const result = results[0]
		const cursedResult = cursedResults?.[0]

		return {
			// NB: with these options, this is async in v10
			// eslint-disable-next-line @typescript-eslint/await-thenable
			description: await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.description, {
				documents: true,
				async: true
			}),
			result: foundry.utils.mergeObject(result.toObject(false), {
				description: await (result as any).getHTML(),
				icon: result.icon,
				displayRows: result.displayRows.map((row) => row?.toObject())
			}),
			cursedResult:
				cursedResult &&
				foundry.utils.mergeObject(cursedResult.toObject(false), {
					text: cursedResult.getChatText(),
					icon: cursedResult.icon,
					displayRows: cursedResult.displayRows.map((row) => row?.toObject())
				}),
			roll: roll?.toJSON(),
			cursedDie: cursedDie?.toJSON?.(),
			table: this,
			subtitle:
				this.getFlag('foundry-ironsworn', 'subtitle') ??
				(await this.getDfPath()),
			rollTableType: this.getFlag('foundry-ironsworn', 'type'),
			sourceId: this.getFlag('foundry-ironsworn', 'sourceId')
		}
	}

	/** Retrieve the originating document of a computed OracleTable.  */
	async getSourceDocument() {
		const uuid = this.getFlag('foundry-ironsworn', 'sourceId')
		if (uuid == null) return undefined
		return (await fromUuid(uuid)) as IronswornActor
	}

	override async toMessage(
		results: OracleTableResult[],
		{
			roll = null,
			messageData = {},
			messageOptions = {}
		}: DeepPartial<RollTable.ToMessageOptions> = {}
	) {
		const cls = getDocumentClass('ChatMessage')
		const rollTableType = this.getFlag('foundry-ironsworn', 'type')

		const speakerOptions: ChatMessage.GetSpeakerOptions = {}

		// intentionally left as a switch for later expansion
		switch (rollTableType) {
			case 'delve-site-dangers':
			case 'delve-site-denizens':
			case 'delve-site-features': // delve site oracles are attributed to the delve site
				speakerOptions.actor = await this.getSourceDocument()
				break
			default:
				break
		}

		const speaker = cls.getSpeaker(speakerOptions)

		// options for this aren't exposed prior to running the method, so we have to rebuild them from scratch
		// these are loosely based on FVTT v10 RollTable#toMessage

		// TODO This is a fallback to handle tables that can produce multiple results from a single roll, which foundry-ironsworn doesn't presently use. There might be some utility to them doing so, however...
		if (
			results.length > 1 ||
			results.some((result) => !(result instanceof OracleTableResult))
		)
			return await super.toMessage(results, {
				roll,
				messageData,
				// @ts-expect-error
				messageOptions
			})

		const flags: ConfiguredFlags<'ChatMessage'> = {
			core: { RollTable: this.id },
			'foundry-ironsworn': {
				rollTableType: this.getFlag('foundry-ironsworn', 'type'),
				sourceId: this.getFlag('foundry-ironsworn', 'sourceId') ?? this.uuid
			}
		}

		const { cursedResults, cursedDie } =
			(roll && (await this.cursedResults(roll))) ?? {}

		// Construct chat data
		messageData = foundry.utils.mergeObject(
			{
				author: game.user?.id,
				speaker,
				style: CONST.CHAT_MESSAGE_STYLES.OTHER,
				roll,
				rolls: compact([roll, cursedDie]),
				sound: roll != null ? CONFIG.sounds.dice : null,
				flags
			},
			messageData
		)

		const templateData = await this._prepareTemplateData(
			results,
			cursedResults,
			cursedDie,
			roll
		)

		// Render the chat card which combines the dice roll with the drawn results
		messageData.content = await foundry.applications.handlebars.renderTemplate(
			OracleTable.resultTemplate,
			templateData
		)

		// Create the chat message
		return await cls.create(messageData, messageOptions)
	}

	/**
	 * Retrieve a computed oracle table from its originating document. This allows rehydration of computed tables from e.g. chat message flags.
	 * @param sourceId The UUID of the original source of the computed table, usually an Actor or Item.
	 */
	static async getComputedTable(sourceId: string, type: ComputedTableType) {
		const source = await fromUuid(sourceId)
		if (source == null) return undefined
		let table: OracleTable | undefined
		switch (type) {
			case 'delve-site-dangers':
				table = await (source as IronswornActor<'site'>).system.getDangers()
				break
			case 'delve-site-denizens':
				table = (source as IronswornActor<'site'>).system.denizenTable
				break
			case 'delve-site-features':
				table = (source as IronswornActor<'site'>).system.features
				break
			case 'truth-options':
				table = (source as IronswornJournalEntry).truthTable
				break
			case 'truth-option-subtable':
				table = (source as IronswornJournalPage).subtable
				break
			default:
				break
		}
		return table
	}

	/**
	 * Rerolls an oracle result message, replacing the message content with the new result
	 */
	static async reroll(messageId: string) {
		const msg = game.messages?.get(messageId)
		if (msg == null) return

		const rerolls = msg.getFlag('foundry-ironsworn', 'rerolls') ?? []
		const sourceId = msg.getFlag('foundry-ironsworn', 'sourceId')
		const rollTableType = msg.getFlag('foundry-ironsworn', 'rollTableType')

		if (sourceId == null) return
		let oracleTable: OracleTable | undefined
		if (rollTableType == null)
			oracleTable = (await fromUuid(sourceId)) as OracleTable | undefined
		else {
			oracleTable = await OracleTable.getComputedTable(sourceId, rollTableType)
		}
		if (oracleTable == null) return

		// defer render to chat so we can manually set the chat message id
		const { results, roll } = await oracleTable.draw({ displayChat: false })
		const { cursedResults, cursedDie } = await oracleTable.cursedResults(roll)

		const templateData = await oracleTable._prepareTemplateData(
			results,
			cursedResults,
			cursedDie,
			roll
		)

		const flags = foundry.utils.mergeObject(msg.toObject().flags, {
			'foundry-ironsworn': {
				rerolls: [...rerolls, roll.total]
			}
		}) as ConfiguredFlags<'ChatMessage'>

		// trigger sound + 3d dice manually because updating the message won't
		if (game.dice3d != null) {
			void game.dice3d.showForRoll(roll, game.user)
			if (cursedDie) void game.dice3d.showForRoll(cursedDie, game.user)
		} else void (foundry as any).audio.AudioHelper.play({ src: CONFIG.sounds.dice })

		return await msg.update({
			content: await foundry.applications.handlebars.renderTemplate(OracleTable.resultTemplate, templateData),
			flags
		})
	}

	async cursedResults(originalRoll: Roll): Promise<{
		cursedResults?: OracleTableResult[]
		cursedDie?: Roll
	}> {
		const cursedAlternateDsId = this.getFlag(
			'foundry-ironsworn',
			'cursed_variant'
		)
		if (!cursedAlternateDsId) return {}

		const cursedTable = await OracleTable.getByDsId(cursedAlternateDsId)
		if (!cursedTable) return {}

		// Roll the cursed die
		const cursedDie = await new Roll('1ds').roll()
		cursifyRoll(cursedDie)
		if (cursedDie.total !== 1) return { cursedDie }

		// Draw from the cursed table
		const cursedResult = cursedTable.results.find(
			(x) =>
				(originalRoll.total ?? -1) >= x.range[0] &&
				(originalRoll.total ?? -1) <= x.range[1]
		)
		return { cursedResults: compact([cursedResult]), cursedDie }
	}
}

export namespace OracleTable {
	export type IOracleLeaf = DFIOracle & { Name: string; Table: DFIRow[] }
}
