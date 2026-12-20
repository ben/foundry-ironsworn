import { sortBy } from 'lodash-es'
import type { DataswornRulesetKey } from '../helpers/settings'

/** The browsers modules can add compendiums to, with the document type each lists. */
const ENTRY_TYPES = { asset: 'asset', foe: 'foe', move: 'sfmove' } as const

export type ModuleCompendiumKind = keyof typeof ENTRY_TYPES

export interface ModuleCompendium {
	/** The full compendium id, such as 'my-module.my-assets' */
	pack: string
	/** The name shown for the compendium's entries */
	title: string
	/** Shortens a folder path for the category titles, such as 'Assets by Iceyman / Path Assets' to 'Iceyman / Path' */
	folderLabel?: (path: string) => string
	/** Leaves out the entries whose folder path it rejects, such as the folders of authors a world doesn't use */
	filter?: (path: string) => boolean
	/** The category color (CSS) of entries in no folder, or in a folder without a color of its own */
	color?: string
}

export interface ModuleCompendiumGroup {
	/** The compendium's title, and the path of the folder holding the entries, if any */
	title: string
	pack: CompendiumCollection<CompendiumCollection.Metadata>
	entries: any[]
	/** The folder's color, or else the compendium's, for the category's border */
	color: string | null
}

/**
 * The entries of the compendiums modules add to a browser, one group per folder.
 *
 * Modules add a compendium in an 'ironswornCompendiums' hook by pushing a {@link ModuleCompendium} onto `packs`, for
 * the browser `kind` ('asset', 'foe' or 'move') and the ruleset whose section it belongs in. The hook only fires for
 * enabled rulesets.
 * @param kind        The browser.
 * @param rulesetKey  The ruleset section being built.
 * @param fields      Index fields the browser needs beyond the defaults.
 */
export async function moduleCompendiumGroups(
	kind: ModuleCompendiumKind,
	rulesetKey: DataswornRulesetKey,
	fields: string[] = []
): Promise<ModuleCompendiumGroup[]> {
	const packs: ModuleCompendium[] = []
	Hooks.call('ironswornCompendiums', { kind, rulesetKey, packs })

	const groups: ModuleCompendiumGroup[] = []
	for (const compendium of packs) {
		// One module's broken pack or callback must not keep the browser from rendering the rulebook entries
		try {
			groups.push(...(await packGroups(compendium, kind, fields)))
		} catch (error) {
			console.warn(`ironswornCompendiums: skipped ${compendium.pack}`, error)
		}
	}
	return groups
}

/**
 * One module compendium's entries of a browser's kind, one group per folder. A compendium the user cannot see, or
 * that does not exist, gives none.
 */
async function packGroups(
	{ pack: id, title, folderLabel, filter, color }: ModuleCompendium,
	kind: ModuleCompendiumKind,
	fields: string[]
): Promise<ModuleCompendiumGroup[]> {
	const pack = game.packs.get(id)
	if (pack == null || !(pack as any).visible) return []
	const index = await (pack as any).getIndex({
		fields: ['folder', ...fields]
	})

	const byFolder = new Map<string, any[]>()
	const colors = new Map<string, string | null>()
	for (const entry of index) {
		if (entry.type !== ENTRY_TYPES[kind]) continue
		const folder = entry.folder
			? (pack as any).folders.get(entry.folder)
			: undefined
		const path = folder
			? [...folder.ancestors]
					.reverse()
					.concat(folder)
					.map((f: Folder) => f.name)
					.join(' / ')
			: ''
		if (filter != null && !filter(path)) continue
		byFolder.set(path, [...(byFolder.get(path) ?? []), entry])
		colors.set(
			path,
			(folder?.color?.css as string | undefined) ?? color ?? null
		)
	}

	return [...byFolder.keys()]
		.sort((a, b) => a.localeCompare(b))
		.map((path) => ({
			title: path ? `${title}: ${folderLabel?.(path) ?? path}` : title,
			pack,
			entries: sortBy(byFolder.get(path), 'name'),
			color: colors.get(path) ?? null
		}))
}
