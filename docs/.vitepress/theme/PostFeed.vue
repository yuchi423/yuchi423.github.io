<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { archivePath, termSlug } from '../taxonomy.mjs'
import { data as posts } from './posts.data'

const props = defineProps<{ kind?: 'categories' | 'tags'; term?: string; limit?: number }>()
const entries = computed(() => {
  const matching = posts.filter(post => {
    if (post.url.endsWith('/__editor-preview')) return false
    if (props.kind === 'categories') return termSlug(post.category) === props.term
    if (props.kind === 'tags') return post.tags.some(tag => termSlug(tag) === props.term)
    return true
  })
  return props.limit ? matching.slice(0, props.limit) : matching
})
const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'UTC' })
</script>

<template>
  <div v-if="entries.length" class="post-feed">
    <article v-for="post in entries" :key="post.url" class="feed-entry">
      <div class="feed-meta">
        <a :href="withBase(archivePath('categories', post.category))">{{ post.category }}</a>
        <span class="feed-rule" aria-hidden="true"></span>
        <time :datetime="post.date">{{ dates.format(new Date(post.date)) }}</time>
      </div>
      <h3 class="feed-title"><a :href="withBase(post.url)">{{ post.title }}</a></h3>
      <p v-if="post.excerpt" class="feed-excerpt">{{ post.excerpt }}</p>
      <a class="feed-more" :href="withBase(post.url)" :aria-label="'阅读更多：' + post.title">阅读更多</a>
    </article>
  </div>
  <p v-else class="post-empty">暂无已发布文章。</p>
</template>
