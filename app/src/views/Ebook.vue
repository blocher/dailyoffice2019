<template>
  <div class="page ebook">
    <header class="page-header">
      <p class="eyebrow">For your e-reader</p>
      <h1 class="page-title">Make an e-book</h1>
      <p class="page-lede">
        Three months of the offices, prayed with your own settings, as an EPUB
        for a Kindle or any other e-reader.
      </p>
    </header>

    <form class="ebook-form surface stack" @submit.prevent="build">
      <UiField
        label="Months"
        for-id="ebook-quarter"
        hint="A quarter at a time keeps the book quick to open and well within what Send to Kindle accepts."
      >
        <UiSelect
          id="ebook-quarter"
          v-model="quarterKey"
          :options="quarterOptions"
          :disabled="busy"
        />
      </UiField>

      <fieldset
        v-for="group in groups"
        :key="group.name"
        class="ebook-prayers"
        :disabled="busy"
      >
        <legend class="section-title">{{ group.name }}</legend>
        <UiCheckbox
          v-for="choice in group.choices"
          :key="choice.key"
          v-model="chosen"
          :value="choice.key"
          :label="choice.label"
        />
      </fieldset>

      <p class="ebook-settings">
        Uses your settings
        <span v-if="translation">(the {{ translation }} for the readings)</span
        >. To change them, go to
        <router-link to="/settings">Settings</router-link> first.
      </p>

      <UiAlert v-if="error" tone="error" :title="error">
        Check your connection and try again. Offices you have already opened or
        kept for offline use don't need the connection.
      </UiAlert>

      <div v-if="busy" class="ebook-progress" role="status">
        <progress :max="progress.total" :value="progress.done" />
        <p>
          {{ progressText }}
        </p>
        <UiButton variant="ghost" size="sm" @click="cancel">Cancel</UiButton>
      </div>

      <div v-else-if="book" class="ebook-ready stack">
        <UiAlert tone="success" :title="`${book.fileName} is ready`">
          {{ book.size }}, {{ book.count }} offices.
        </UiAlert>
        <div class="cluster">
          <UiButton variant="primary" icon="download" @click="save">
            Save e-book
          </UiButton>
          <UiButton variant="ghost" @click="book = null">
            Make another
          </UiButton>
        </div>
        <UiDisclosure title="Putting it on a Kindle">
          <p>
            Send the file to your Kindle with Amazon's
            <a
              href="https://www.amazon.com/sendtokindle"
              target="_blank"
              rel="noopener noreferrer"
              >Send to Kindle</a
            >
            page or app, or email it to your Kindle's address. Amazon converts
            it for the Kindle. Apple Books, Google Play Books, Kobo and most
            other readers open the EPUB as it is.
          </p>
        </UiDisclosure>
      </div>

      <div v-else class="cluster">
        <UiButton
          type="submit"
          variant="primary"
          icon="book"
          :disabled="!chosen.length"
        >
          Make the e-book
        </UiButton>
        <span class="ebook-count">
          {{ plannedCount }} offices to download
        </span>
      </div>
    </form>
  </div>
</template>

<script setup>
import axios from 'axios';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useStore } from 'vuex';
import {
  OFFICE_CHOICES,
  buildEpub,
  downloadOffices,
  ebookFileName,
  officePage,
  planBook,
  quarterDays,
  quarterName,
  quarterOf,
} from '@/helpers/ebook';
import { saveFile } from '@/helpers/saveFile';
import { DynamicStorage } from '@/helpers/storage';

const store = useStore();

// This quarter and the next five, so a book can be made ahead of time.
const first = quarterOf(new Date());
const quarters = Array.from({ length: 6 }, (_, index) => {
  const n = first.quarter - 1 + index;
  return { year: first.year + Math.floor(n / 4), quarter: (n % 4) + 1 };
});
const quarterOptions = quarters.map((q) => ({
  value: `${q.year}-${q.quarter}`,
  label: quarterName(q.year, q.quarter),
}));
const quarterKey = ref(quarterOptions[0].value);
const selectedQuarter = computed(() => {
  const [year, quarter] = quarterKey.value.split('-').map(Number);
  return { year, quarter };
});

const groups = ['Daily Office', 'Family Prayer'].map((name) => ({
  name,
  choices: OFFICE_CHOICES.filter((choice) => choice.group === name),
}));
const chosen = ref(['office/morning_prayer', 'office/evening_prayer']);

const plannedCount = computed(
  () =>
    quarterDays(selectedQuarter.value.year, selectedQuarter.value.quarter)
      .length * chosen.value.length
);

const translation = ref('');
const busy = ref(false);
const error = ref('');
const book = ref(null);
const progress = reactive({ done: 0, total: 0, stage: 'download' });
let controller = null;

const progressText = computed(() =>
  progress.stage === 'download'
    ? `Downloading ${progress.done} of ${progress.total} offices…`
    : 'Putting the book together…'
);

onMounted(async () => {
  await store.dispatch('initializeSettings');
  const settings = store.state.settings || {};
  translation.value = String(settings.bible_translation || 'esv').toUpperCase();
});

onBeforeUnmount(() => controller?.abort());

function megabytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function extraCollects() {
  try {
    return JSON.parse(
      (await DynamicStorage.getItem('extraCollects')) || 'null'
    );
  } catch {
    return null;
  }
}

async function build() {
  if (!chosen.value.length || busy.value) return;
  error.value = '';
  book.value = null;
  busy.value = true;
  controller = new window.AbortController();
  const { year, quarter } = selectedQuarter.value;
  try {
    await store.dispatch('initializeSettings');
    const settings = { ...(store.state.settings || {}) };
    const language = settings.display_language || 'english';
    const plan = planBook(quarterDays(year, quarter), chosen.value);
    progress.done = 0;
    progress.total = plan.length;
    progress.stage = 'download';
    const pages = await downloadOffices({
      plan,
      http: axios,
      settings,
      extraCollects: await extraCollects(),
      render: (item, data) => officePage(item, data),
      onProgress: (done) => {
        progress.done = done;
      },
      signal: controller.signal,
    });
    progress.stage = 'package';
    // Let the progress text paint before the (synchronous) zip.
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    const offices = OFFICE_CHOICES.filter((c) =>
      chosen.value.includes(c.key)
    ).map((c) => c.label);
    const made = new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const bytes = buildEpub({
      title: `The Daily Office: ${quarterName(year, quarter)}`,
      subtitle: 'From the Book of Common Prayer (2019)',
      offices,
      note: `Made ${made} at dailyoffice2019.com with the reader's own settings (${translation.value}).`,
      pages,
      language,
    });
    book.value = {
      bytes,
      fileName: ebookFileName(year, quarter),
      size: megabytes(bytes.length),
      count: pages.length,
    };
  } catch (caught) {
    if (caught?.name !== 'AbortError') {
      error.value = caught?.message || "Couldn't make the e-book.";
    }
  } finally {
    busy.value = false;
    controller = null;
  }
}

function cancel() {
  controller?.abort();
}

async function save() {
  if (!book.value) return;
  try {
    await saveFile(
      book.value.bytes,
      book.value.fileName,
      'application/epub+zip'
    );
  } catch (caught) {
    if (caught?.message !== 'Share canceled') {
      error.value = "Couldn't save the e-book.";
    }
  }
}
</script>

<style scoped>
.ebook-form {
  max-width: 34rem;
  margin: 0 auto;
  padding: var(--space-5);
}

.ebook-prayers {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  border: 0;
  margin: 0;
  padding: 0;
}

.ebook-prayers .section-title {
  margin-bottom: var(--space-1);
}

.ebook-settings,
.ebook-count {
  font-size: var(--text-sm);
  color: var(--ink-soft);
}

.ebook-progress {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: flex-start;
}

.ebook-progress progress {
  width: 100%;
  accent-color: var(--accent);
}

.ebook-progress p {
  font-size: var(--text-sm);
  color: var(--ink-soft);
}
</style>
