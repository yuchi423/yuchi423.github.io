<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { archivePath } from '../taxonomy.mjs'
import { data as posts } from './posts.data'

const { page } = useData()
const post = computed(() => posts.find(item => item.url === '/' + page.value.relativePath.replace(/\.md$/, '')))
const updated = computed(() => page.value.lastUpdated
  ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(page.value.lastUpdated)
  : post.value?.date)
</script>

<template>
  <div v-if="post" class="post-meta">
    <time :datetime="post.date">发布于 {{ post.date }}</time>
    <time :datetime="updated">更新于 {{ updated }}</time>
    <span>约 {{ post.minutes }} 分钟 · 全文 {{ post.wordCount.toLocaleString('zh-CN') }} 字</span>
    <template v-if="!post.url.endsWith('/__editor-preview')">
      <a class="post-tag" :href="withBase(archivePath('categories', post.category))">{{ post.category }}</a>
      <a v-for="tag in post.tags" :key="tag" class="post-tag" :href="withBase(archivePath('tags', tag))">#{{ tag }}</a>
    </template>
    <template v-else>
      <span class="post-tag">{{ post.category }}</span>
      <span v-for="tag in post.tags" :key="tag" class="post-tag">#{{ tag }}</span>
    </template>
  </div>
</template>
