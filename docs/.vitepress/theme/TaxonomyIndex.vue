<script setup lang="ts">
import { withBase } from 'vitepress'
import { archivePath, taxonomyIndex } from '../taxonomy.mjs'
import { data as posts } from './posts.data'

const published = posts.filter(post => !post.url.endsWith('/__editor-preview'))
published.sort((a, b) => a.url.localeCompare(b.url))
const groups = taxonomyIndex(published)
</script>

<template>
  <nav class="home-taxonomy" aria-label="文章分类与标签">
    <div v-if="groups.categories.length" class="taxonomy-row">
      <span>分类</span>
      <ul>
        <li v-for="term in groups.categories" :key="term.name">
          <a :href="withBase(archivePath('categories', term.name))">{{ term.name }} <span>({{ term.count }})</span></a>
        </li>
      </ul>
    </div>
    <div v-if="groups.tags.length" class="taxonomy-row">
      <span>标签</span>
      <ul>
        <li v-for="term in groups.tags" :key="term.name">
          <a :href="withBase(archivePath('tags', term.name))">#{{ term.name }} <span>({{ term.count }})</span></a>
        </li>
      </ul>
    </div>
  </nav>
</template>
