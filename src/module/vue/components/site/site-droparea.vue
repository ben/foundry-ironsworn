<template>
	<DropTarget is="div" class="flexcol box" :drop-type="itemType">
		<div
			v-if="item"
			style="position: relative; padding: var(--ironsworn-spacer-xl)">
			<div class="flexrow">
				<document-img
					:document="item"
					size="40px"
					class="nogrow"
					style="margin-right: var(--ironsworn-spacer-md)" />

				<div class="flexcol">
					<h4 style="margin: 0">{{ item.name }}</h4>
					<p>{{ item.system.summary }}</p>
				</div>

				<div
					v-if="editMode"
					class="flexrow"
					style="
						position: absolute;
						top: var(--ironsworn-spacer-md);
						right: var(--ironsworn-spacer-md);
					">
					<BtnDocDelete
						v-if="foundryitem() != null"
						block
						:document="(foundryitem() as IronswornItem)" />
					<IronBtn block icon="fa:pen-to-square" @click="edit" />
				</div>
			</div>
		</div>

		<div v-else style="padding: 1em; width: 100%">
			<div class="flexcol">
				<h4 style="margin: 0">{{ $t(titleKey) }}</h4>
				<btn-compendium
					:compendium="compendiumKey"
					style="padding: 0 2em"
					class="inset"
					block
					:text="$t('IRONSWORN.OpenCompendium')" />
				<btn-compendium
					v-for="extra in extraCompendiums"
					:key="extra.pack"
					:compendium="extra.pack"
					style="padding: 0 2em"
					class="inset"
					block
					:text="extra.label" />
			</div>
		</div>
	</DropTarget>
</template>

<script setup lang="ts">
import type { Ref } from 'vue'
import { inject, computed } from 'vue'
import { $ActorKey, ActorKey } from '../../provisions'
import DocumentImg from '../document-img.vue'
import IronBtn from '../buttons/iron-btn.vue'
import BtnCompendium from '../buttons/btn-compendium.vue'
import DropTarget from '../../drop-target.vue'
import BtnDocDelete from '../buttons/btn-doc-delete.vue'
import type { IronswornItem } from '../../../item/item'

const props = defineProps<{
	item: ItemSource<'delve-domain'> | ItemSource<'delve-theme'>
	itemType: string
	titleKey: string
	compendiumKey: string
}>()

const $actor = inject($ActorKey)

const actor = inject(ActorKey) as Ref
const editMode = computed(() => {
	return actor.value.flags['foundry-ironsworn']?.['edit-mode']
})

// Modules can offer their own compendiums of themes or domains: push { pack, label } onto `compendiums` in an
// 'ironswornSiteCompendiums' hook, where `pack` is the full compendium id ('my-module.my-themes')
const extraCompendiums: Array<{ pack: string; label: string }> = []
Hooks.call('ironswornSiteCompendiums', {
	itemType: props.itemType,
	compendiums: extraCompendiums
})

function foundryitem() {
	return props.item && $actor?.items.get(props.item._id as string)
}

function edit() {
	foundryitem()?.sheet?.render(true)
}
</script>
