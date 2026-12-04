<!-- @content -->

<h1>{{ $params.heading }}</h1>

<p class="archive-lead">{{ $params.kind === 'tags' ? '带有此标签的文章' : '归在此分类下的文章' }}</p>

<PostFeed :kind="$params.kind" :term="$params.term" />
