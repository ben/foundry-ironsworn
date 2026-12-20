import CharacterMoveSheet from '../../vue/sf-charactermovesheet.vue'
import type { IronswornActor } from '../actor'
import type { App } from 'vue'
import { $ActorKey } from '../../vue/provisions'
import { VueAppMixin } from '../../vue/vueapp.js'
import { MoveSheetTour } from '../../features/tours/move-sheet-tour'

const { ApplicationV2 } = foundry.applications.api

export class SFCharacterMoveSheet extends VueAppMixin(ApplicationV2) {
	constructor(
		protected actor: IronswornActor,
		options?: object
	) {
		super(options ?? {})
		this.localEmitter.on('movesRendered', () => {
			requestAnimationFrame(() => {
				this.fitCategoryTitles()
			})
			// A title measured in a fallback font can come out narrower than in the sheet's own font
			void document.fonts.ready.then(() => {
				this.fitCategoryTitles()
			})
		})
	}

	/**
	 * Widen the sheet so that no move category title wraps, such as a long module category. It only ever grows the
	 * sheet, never past the right edge of the screen, and only when the move list first renders, so a width the user
	 * sets by resizing is kept.
	 */
	fitCategoryTitles() {
		const element = this.element as HTMLElement | undefined
		if (element == null) return
		const toggles = [
			...element.querySelectorAll<HTMLElement>(
				'.list-block > .list-block-header .toggle-wrapper > button'
			)
		]
		// A title's button stretches to fit its text, and so do the boxes around it, all the way up to the window,
		// which clips them. So the sheet has to widen by as much as the widest button grows once its title is on one
		// line.
		const wrapped = toggles.map((toggle) => toggle.getBoundingClientRect().width)
		const whiteSpaces = toggles.map((toggle) => toggle.style.whiteSpace)
		for (const toggle of toggles) toggle.style.whiteSpace = 'nowrap'
		const oneLine = toggles.map((toggle) => toggle.getBoundingClientRect().width)
		toggles.forEach((toggle, i) => {
			toggle.style.whiteSpace = whiteSpaces[i]
		})
		const extra = Math.max(0, ...oneLine.map((width, i) => width - wrapped[i]))
		if (extra <= 0) return

		const { width, left } = this.position as { width: number; left: number }
		const maxWidth = window.innerWidth - (left ?? 0) - 10
		const fitted = Math.min(Math.ceil(width + extra + 2), maxWidth)
		if (fitted > width) this.setPosition({ width: fitted })
	}

	static DEFAULT_OPTIONS = {
		classes: ['ironsworn', 'ironsworn-movesheet'],
		position: { width: 350, height: 980, left: 685 },
		window: {
			resizable: true,
			controls: [
				{
					action: 'openHelp',
					icon: 'fa fa-circle-question',
					label: 'IRONSWORN.Tour',
				},
			],
		},
		actions: {
			async openHelp(this: SFCharacterMoveSheet) {
				await new MoveSheetTour(this).start()
			},
		},
		rootComponent: CharacterMoveSheet,
	}

	get title(): string {
		return `${game.i18n.localize('IRONSWORN.ITEMS.TypeMove')} — ${this.actor.name}`
	}

	setupVueApp(app: App<any>): void {
		app.provide($ActorKey, this.actor)
	}

	async _getVueData(): Promise<object> {
		return {
			actor: this.actor.toObject(),
		}
	}

	activateTab(tabKey: string) {
		this.localEmitter.emit('activateTab', tabKey)
	}
}

// When changing actor sheets, make sure we don't get a stale move sheet
Hooks.on('preUpdateActor', async (actor: IronswornActor, data: any) => {
	if (actor.type === 'character' && data.flags?.core?.sheetClass) {
		await actor.moveSheet?.close()
		actor.moveSheet = undefined
	}
})
Hooks.on('preUpdateSetting', async (setting: Setting, data: any) => {
	if (setting.key === 'core.sheetClasses') {
		for (const actor of game.actors ?? []) {
			await actor.moveSheet?.close()
			actor.moveSheet = undefined
		}
	}
})
