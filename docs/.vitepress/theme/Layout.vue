<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { articleSection } from '../sections'
import { archivePath, termKey } from '../taxonomy.mjs'
import { data as posts } from './posts.data'
import PostFeed from './PostFeed.vue'
import TaxonomyIndex from './TaxonomyIndex.vue'
import ArticleNotes from './ArticleNotes.vue'

const { Layout } = DefaultTheme
const { page, frontmatter } = useData()
const cover = computed(() => typeof frontmatter.value.cover === 'string' ? frontmatter.value.cover : '')
const coverPosition = computed(() => {
  const position = frontmatter.value.coverPosition
  return typeof position === 'number' && position >= 0 && position <= 100 ? position : 50
})
const coverRatio = computed(() => {
  const ratio = frontmatter.value.coverRatio
  return Array.isArray(ratio) && ratio.length === 2 &&
    ratio.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 1)
    ? ratio[0] / ratio[1]
    : 4
})
const section = computed(() => articleSection(page.value.relativePath))
const currentUrl = computed(() => '/' + page.value.relativePath.replace(/\.md$/, ''))
const currentPost = computed(() => posts.find(post => post.url === currentUrl.value))
const sectionPosts = computed(() => posts.filter(post => currentPost.value &&
  !post.url.endsWith('/__editor-preview') &&
  termKey(post.category) === termKey(currentPost.value.category)))
const currentIndex = computed(() => sectionPosts.value.findIndex(post => post.url === currentUrl.value))
const neighbors = computed(() => [
  { label: '上一篇', post: sectionPosts.value[currentIndex.value + 1], direction: 'previous' },
  { label: '下一篇', post: sectionPosts.value[currentIndex.value - 1], direction: 'next' }
].filter(item => item.post))
</script>

<template>
  <Layout>
    <template #home-hero-before>
      <section class="home-intro" aria-labelledby="intro-title">
        <img class="home-avatar" :src="withBase('/avatar.jpg')" alt="Yuchi 的头像"
          width="144" height="144" fetchpriority="high">
        <h1 id="intro-title">HI, YUCHI</h1>
        <p>在众神死亡的草原上</p>
      </section>
    </template>
    <template #home-features-after>
      <section class="home-posts" aria-labelledby="recent-title">
        <h2 id="recent-title">文章</h2>
        <TaxonomyIndex />
        <PostFeed :limit="6" />
      </section>
    </template>
    <template #sidebar-nav-after>
      <ul v-if="sectionPosts.length" class="post-sidebar">
        <li v-for="post in sectionPosts" :key="post.url">
          <a :href="withBase(post.url)" :aria-current="post.url === currentUrl ? 'page' : undefined">
            {{ post.title }}
          </a>
        </li>
      </ul>
    </template>
    <template #doc-before>
      <nav v-if="currentPost" class="post-breadcrumb" aria-label="当前位置">
        <a :href="withBase('/')">首页</a><span aria-hidden="true">/</span>
        <a v-if="!currentUrl.endsWith('/__editor-preview')" :href="withBase(archivePath('categories', currentPost.category))">{{ currentPost.category }}</a>
        <span v-else>{{ currentPost.category }}</span>
      </nav>
      <figure v-if="section && cover" class="article-cover">
        <img :src="withBase(cover)" :style="{ '--cover-position': coverPosition + '%', '--cover-ratio': coverRatio }" alt="">
      </figure>
    </template>
    <template #doc-after>
      <ArticleNotes v-if="section && Array.isArray(frontmatter.stickyNotes) && frontmatter.stickyNotes.length"
        :key="currentUrl" :notes="frontmatter.stickyNotes" />
      <nav v-if="currentIndex >= 0 && neighbors.length" class="post-pager" aria-label="相邻文章">
        <a v-for="item in neighbors" :key="item.direction" :class="item.direction" :href="withBase(item.post.url)">
          <span>{{ item.label }}</span>
          <strong>{{ item.post.title }}</strong>
        </a>
      </nav>
    </template>
  </Layout>
</template>
