<template>
  <UiDisclosure title="Export a prayer book" class="surface book-export">
    <form class="stack" @submit.prevent="generate">
      <p class="book-export__note">
        Create a PDF with your saved prayer settings, a date page for each day,
        and a fresh page for each service.
      </p>
      <UiField label="Include" for-id="book-kind">
        <UiSelect
          id="book-kind"
          v-model="kind"
          :options="kinds"
          :disabled="busy"
        />
      </UiField>
      <UiField v-if="kind === 'office'" label="Offices" for-id="book-offices">
        <UiSelect
          id="book-offices"
          v-model="scope"
          :options="scopes"
          :disabled="busy"
        />
      </UiField>
      <UiField label="Date range" for-id="book-range">
        <UiSelect
          id="book-range"
          v-model="range"
          :options="ranges"
          :disabled="busy"
        />
      </UiField>
      <div class="cluster">
        <UiButton
          type="submit"
          :variant="ready ? 'secondary' : 'primary'"
          :loading="busy"
          :disabled="!online || downloading"
        >
          Generate PDF
        </UiButton>
        <UiButton
          v-if="ready && native"
          variant="primary"
          :loading="downloading"
          :disabled="!online"
          @click="sharePdf"
        >
          Save or share PDF
        </UiButton>
        <UiButton
          v-else-if="ready"
          :href="ready.url"
          icon="download"
          variant="primary"
        >
          Download PDF
        </UiButton>
      </div>
      <p v-if="!online" class="book-export__note">
        Connect to the internet to export a book.
      </p>
      <p v-if="progress" class="book-export__note" role="status">
        {{ progress }}
      </p>
      <p v-if="error" class="book-export__note" role="alert">{{ error }}</p>
    </form>
  </UiDisclosure>
</template>

<script setup>
import { Capacitor } from '@capacitor/core';
import axios from 'axios';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { DynamicStorage } from '@/helpers/storage';
import { DAILY_OFFICES, apiUrl, extraCollectsFor } from '@/offline/urls';

const props = defineProps({ online: { type: Boolean, required: true } });
const store = useStore();
const native = Capacitor.isNativePlatform();
const kind = ref('office');
const scope = ref('all');
const range = ref('year');
const busy = ref(false);
const downloading = ref(false);
const ready = ref(null);
const error = ref('');
const progress = ref('');
let controller;

const kinds = [
  { value: 'office', label: 'Daily Office' },
  { value: 'family', label: 'Family Prayer' },
  { value: 'readings', label: 'Readings' },
];
const scopes = [
  { value: 'all', label: 'All Daily Offices' },
  { value: 'morning_evening', label: 'Morning and Evening Prayer' },
];
const ranges = computed(() => [
  { value: 'year', label: `Full calendar year (${new Date().getFullYear()})` },
  { value: 'remaining', label: 'Today through December 31' },
]);

watch([kind, scope, range], () => {
  ready.value = null;
  error.value = '';
  progress.value = '';
});
onBeforeUnmount(() => controller?.abort());

function startDate(now) {
  const month = range.value === 'year' ? 1 : now.getMonth() + 1;
  const day = range.value === 'year' ? 1 : now.getDate();
  return [now.getFullYear(), month, day]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}

async function selectedCollects() {
  let stored;
  try {
    stored = JSON.parse(await DynamicStorage.getItem('extraCollects'));
  } catch {
    return {};
  }
  return Object.fromEntries(
    DAILY_OFFICES.map((office) => [
      office,
      extraCollectsFor('office', office, stored).split(',').filter(Boolean),
    ])
  );
}

async function readingsPreferences() {
  const keys = {
    translation: 'readings_translation',
    psalms: 'psalms_translation',
    cycle: 'psalter',
    style: 'psalm_style',
  };
  const entries = await Promise.all(
    Object.entries(keys).map(async ([key, storageKey]) => [
      key,
      await DynamicStorage.getItem(storageKey),
    ])
  );
  return Object.fromEntries(
    entries.filter(([, value]) => value && value !== 'undefined')
  );
}

async function prepare(signal) {
  const settings = Object.fromEntries(
    Object.entries(store.state.settings || {}).filter(
      ([, value]) => typeof value === 'string' && value.length > 0
    )
  );
  const { data } = await axios.post(
    apiUrl('book_export'),
    {
      kind: kind.value,
      scope: scope.value,
      start: startDate(new Date()),
      settings,
      collects: kind.value === 'office' ? await selectedCollects() : {},
      readings: kind.value === 'readings' ? await readingsPreferences() : {},
    },
    { signal }
  );
  return data;
}

async function generate() {
  if (busy.value || !props.online) return;
  busy.value = true;
  error.value = '';
  ready.value = null;
  progress.value = 'Starting your book…';
  controller = new window.AbortController();
  const { signal } = controller;
  try {
    const { ticket, days } = await prepare(signal);
    const statusUrl = apiUrl(`book_export/${ticket}`);
    const end = Date.now() + 30 * 60 * 1000;
    let done = 0;
    let failures = 0;
    while (!signal.aborted && Date.now() < end) {
      progress.value = `Preparing your book. ${done} of ${days} days complete.`;
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      let data;
      try {
        ({ data } = await axios.get(statusUrl, { signal, timeout: 10000 }));
        failures = 0;
      } catch (failure) {
        const status = failure.response?.status;
        failures += 1;
        if (!signal.aborted && (!status || status >= 500) && failures <= 3) {
          continue;
        }
        throw failure;
      }
      if (data.state === 'ready') {
        ready.value = { url: `${statusUrl}/pdf`, filename: data.filename };
        progress.value = 'Your book is ready.';
        return;
      }
      if (data.state === 'failed') break;
      done = data.done;
    }
    throw new Error('Book export did not finish');
  } catch (failure) {
    if (!signal.aborted) {
      progress.value = '';
      error.value =
        failure.response?.data?.detail ||
        'Your book could not be prepared. Please try again.';
    }
  } finally {
    busy.value = false;
  }
}

async function sharePdf() {
  const { url, filename } = ready.value;
  downloading.value = true;
  error.value = '';
  try {
    const [{ FileTransfer }, { Filesystem, Directory }, { Share }] =
      await Promise.all([
        import('@capacitor/file-transfer'),
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
    const { uri } = await Filesystem.getUri({
      directory: Directory.Cache,
      path: filename,
    });
    await FileTransfer.downloadFile({
      url: new window.URL(url, window.location.href).href,
      path: uri,
    });
    await Share.share({ files: [uri] });
  } catch {
    error.value = 'Your PDF could not be saved. Please try again.';
  } finally {
    downloading.value = false;
  }
}
</script>

<style scoped>
.book-export {
  padding-inline: var(--space-4);
}

.book-export__note {
  color: var(--ink-soft);
  font-size: var(--text-sm);
}
</style>
