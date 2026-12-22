<template>
  <article class="commemoration">
    <h2 class="commemoration__name">
      <span class="swatch" :class="`swatch--${colorName}`" aria-hidden="true" />
      <span v-html="commemoration.name" />
    </h2>
    <p v-if="commemoration.ai_one_sentence" class="commemoration__bio">
      {{ commemoration.ai_one_sentence }}
      <template v-if="infoSetting === 'full_hagiography' && hasBio">
        <router-link :to="link" class="commemoration__more">
          Read the life&nbsp;›
        </router-link>
      </template>
    </p>
    <p
      v-if="infoSetting === 'wikipedia' && wikipediaLinks.length"
      class="commemoration__links"
    >
      <a
        v-for="(href, index) in wikipediaLinks"
        :key="index"
        :href="href"
        target="_blank"
        rel="noopener"
        class="commemoration__more"
      >
        <UiIcon name="wikipedia" /> Wikipedia
      </a>
    </p>
    <ul
      v-if="infoSetting === 'biography_links' && biographyLinks.length"
      class="commemoration__links"
    >
      <li v-for="life in biographyLinks" :key="life.url">
        <a
          :href="life.url"
          target="_blank"
          rel="noopener"
          class="commemoration__more"
          >{{ life.source }}
          <span class="commemoration__origin">({{ life.origin }})</span
          ><template v-if="life.title">: {{ life.title }}</template></a
        >
        {{ ' ' }}<UiTag v-if="life.pdf">PDF</UiTag>
      </li>
    </ul>
  </article>
</template>

<script>
export default {
  props: ['commemoration'],
  computed: {
    link() {
      return `/commemorations/${this.commemoration.uuid}`;
    },
    hasBio() {
      return Boolean(this.commemoration.ai_one_sentence);
    },
    colorName() {
      const colors = this.commemoration.colors || [];
      return String(colors[0] || 'white').toLowerCase();
    },
    wikipediaLinks() {
      return Array.isArray(this.commemoration.links)
        ? this.commemoration.links
        : [];
    },
    // Its life in other churches' books and a blog: none if none of them has it.
    biographyLinks() {
      return this.commemoration.biography_links || [];
    },
    infoSetting() {
      return (
        this.$store.state.settings?.commemoration_info || 'full_hagiography'
      );
    },
  },
};
</script>

<style scoped>
/* Inherits its size from the office title block, which follows the reader's
   text size. */
.commemoration__name {
  display: flex;
  align-items: baseline;
  gap: 0.5em;
  font-size: 1em;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink);
}

.commemoration__bio,
.commemoration__links {
  margin-top: 0.2em;
  padding-left: 1.05em;
  font-size: 0.94em;
  line-height: 1.45;
  color: var(--ink-soft);
}

.commemoration__more {
  white-space: nowrap;
  font-style: italic;
  text-decoration: none;
}

.commemoration__more:hover {
  text-decoration: underline;
}

.commemoration__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75em;
}

/* These names are long: let them wrap on a phone. */
.commemoration__links li .commemoration__more {
  white-space: normal;
}

/* A line between links side by side: the clipping hides it before the first
   link of each row. */
ul.commemoration__links {
  column-gap: 1.5em;
  clip-path: inset(-0.3em -0.3em -0.3em 0.75em);
}

.commemoration__links li {
  position: relative;
}

.commemoration__links li::before {
  content: '';
  position: absolute;
  left: -0.75em;
  top: 0.25em;
  height: 1em;
  border-left: 1px solid var(--ink-soft);
}

.commemoration__origin {
  font-style: normal;
}

.commemoration__links .ui-icon {
  vertical-align: -0.1em;
}
</style>
