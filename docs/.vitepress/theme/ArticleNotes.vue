<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { mountNotes } from './notes.js'

const props = defineProps({ notes: { type: Array, required: true } })
const anchor = ref()
let layer

onMounted(() => {
  const stage = anchor.value.closest('.content-container')?.querySelector('.vp-doc')
  if (stage) layer = mountNotes({ stage, body: () => stage.firstElementChild, notes: props.notes })
})
watch(() => props.notes, notes => layer?.setNotes(notes), { flush: 'post' })
onBeforeUnmount(() => layer?.destroy())
</script>

<template>
  <span ref="anchor" class="article-note-anchor" hidden></span>
</template>
