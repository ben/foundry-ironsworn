<template>
	<IronBtn
		class="btn-compendium"
		aria-haspopup="dialog"
		icon="fa:book-atlas"
		v-bind="($props, $attrs)"
		@click="openCompendium">
		<template v-for="(_, slot) of $slots" #[slot]="scope">
			<slot :name="slot" v-bind="scope" />
		</template>
	</IronBtn>
</template>

<script lang="ts" setup>
import IronBtn from './iron-btn.vue'

interface Props extends /* @vue-ignore */ PropsOf<typeof IronBtn> {
	compendium: string
}

const props = defineProps<Props>()

async function openCompendium() {
	// A key with a package prefix ('my-module.pack') names another package's compendium
	const id = props.compendium.includes('.')
		? props.compendium
		: `foundry-ironsworn.${props.compendium}`
	const pack = game.packs?.get(id)
	pack?.render(true)
}
</script>
