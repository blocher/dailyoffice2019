<template>
  <div class="page intercessions-page">
    <header class="page-header">
      <p class="eyebrow">Make it yours</p>
      <h1 class="page-title">My intercessions</h1>
      <p class="page-lede">
        People and needs to pray for. They appear under Intercessions,
        Thanksgivings, and Praise in Morning and Evening Prayer (after the Great
        Litany when it is said, before its closing prayers), after the collects
        in Midday Prayer and Compline, and in the intercessions of Family
        Prayer: in every office, or only the ones you choose.
      </p>
    </header>

    <UiAlert v-if="!intercessions.available" tone="warning">
      This browser isn't letting the site save anything, so the list will be
      lost when you leave the page.
    </UiAlert>

    <section class="surface intercessions-show">
      <label class="intercessions-show__row">
        <span>Show my intercessions in the offices</span>
        <UiSwitch
          :model-value="intercessions.show"
          label="Show my intercessions in the offices"
          @update:model-value="setShowInOffice"
        />
      </label>
      <p class="intercessions-private">
        <UiIcon name="shield-check" /> Kept on this device only. Nothing is sent
        to the Daily Office.
      </p>
    </section>

    <section class="surface" aria-labelledby="intercession-form-title">
      <h2 id="intercession-form-title" class="section-title">
        {{ editingId ? 'Edit' : 'Add someone to pray for' }}
      </h2>
      <form class="stack intercession-form" @submit.prevent="submit">
        <UiField label="Name" for-id="intercession-name">
          <UiInput
            id="intercession-name"
            v-model="form.name"
            placeholder="Mom, our parish, a friend looking for work"
          />
        </UiField>
        <UiField label="Note" for-id="intercession-note" optional>
          <UiInput
            id="intercession-note"
            v-model="form.note"
            multiline
            :rows="2"
            placeholder="What to pray for"
          />
        </UiField>
        <UiField label="Answer" for-id="intercession-answer" optional>
          <UiInput
            id="intercession-answer"
            v-model="form.answer"
            multiline
            :rows="2"
            placeholder="How the prayer has been answered"
          />
        </UiField>
        <UiField
          label="Pray until"
          for-id="intercession-expires"
          optional
          hint="After this day it leaves the office and is kept under Ended."
        >
          <UiInput
            id="intercession-expires"
            v-model="form.expires"
            type="date"
            clearable
          />
        </UiField>
        <fieldset class="intercession-days">
          <legend>Pray on</legend>
          <div class="cluster">
            <button
              type="button"
              class="day-chip"
              :aria-pressed="!form.days.length"
              @click="form.days = []"
            >
              Every day
            </button>
            <button
              v-for="(day, index) in WEEKDAYS"
              :key="day"
              type="button"
              class="day-chip"
              :aria-pressed="form.days.includes(index)"
              :aria-label="WEEKDAY_NAMES[index]"
              @click="toggleDay(index)"
            >
              {{ day }}
            </button>
          </div>
        </fieldset>
        <fieldset class="intercession-days intercession-offices">
          <legend>Pray in</legend>
          <div class="cluster">
            <button
              type="button"
              class="day-chip"
              :aria-pressed="!form.offices.length"
              @click="form.offices = []"
            >
              Every office
            </button>
            <button
              v-for="office in dailyOffices"
              :key="office.key"
              type="button"
              class="day-chip"
              :aria-pressed="form.offices.includes(office.key)"
              @click="toggleOffice(office.key)"
            >
              {{ office.label }}
            </button>
          </div>
          <p class="intercession-offices__group">Family Prayer</p>
          <div class="cluster">
            <button
              v-for="office in familyOffices"
              :key="office.key"
              type="button"
              class="day-chip"
              :aria-pressed="form.offices.includes(office.key)"
              :aria-label="office.name"
              @click="toggleOffice(office.key)"
            >
              {{ office.label }}
            </button>
          </div>
        </fieldset>
        <div class="cluster">
          <UiButton
            type="submit"
            variant="primary"
            :icon="editingId ? 'check' : 'plus'"
            :disabled="!form.name.trim()"
          >
            {{ editingId ? 'Save' : 'Add to my list' }}
          </UiButton>
          <UiButton v-if="editingId" variant="ghost" @click="resetForm">
            Cancel
          </UiButton>
        </div>
      </form>
    </section>

    <section aria-labelledby="intercession-list-title">
      <h2 id="intercession-list-title" class="section-title">
        Praying for
        <span v-if="active.length" class="count">{{ active.length }}</span>
      </h2>
      <p v-if="!active.length" class="intercessions-none">
        No one yet. Add a name above.
      </p>
      <ol v-else class="intercession-list">
        <li
          v-for="(item, index) in active"
          :key="item.id"
          class="intercession-row surface"
          :class="{ 'is-editing': item.id === editingId }"
        >
          <div class="intercession-row__text">
            <span class="intercession-row__name">{{ item.name }}</span>
            <span v-if="item.note" class="intercession-row__note">{{
              item.note
            }}</span>
            <span v-if="item.answer" class="intercession-row__answer"
              ><span class="intercession-row__label">Answer:</span>
              {{ item.answer }}</span
            >
            <span class="intercession-row__days">{{ describeWhen(item) }}</span>
          </div>
          <div class="intercession-row__actions">
            <UiButton
              size="sm"
              variant="ghost"
              icon="chevron-up"
              :disabled="index === 0"
              :aria-label="`Move ${item.name} up`"
              @click="moveIntercession(item.id, -1)"
            />
            <UiButton
              size="sm"
              variant="ghost"
              icon="chevron-down"
              :disabled="index === active.length - 1"
              :aria-label="`Move ${item.name} down`"
              @click="moveIntercession(item.id, 1)"
            />
            <UiButton
              size="sm"
              variant="ghost"
              icon="pen"
              :aria-label="`Edit ${item.name}`"
              @click="edit(item)"
            />
            <UiButton
              size="sm"
              variant="ghost"
              icon="check-circle"
              @click="answer(item)"
            >
              Answered
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="close"
              :aria-label="`Remove ${item.name}`"
              @click="remove(item)"
            />
          </div>
        </li>
      </ol>
    </section>

    <section v-if="ended.length" aria-labelledby="ended-title">
      <h2 id="ended-title" class="section-title">
        Ended <span class="count">{{ ended.length }}</span>
      </h2>
      <ul class="intercession-list">
        <li
          v-for="item in ended"
          :key="item.id"
          class="intercession-row surface is-ended"
          :class="{ 'is-editing': item.id === editingId }"
        >
          <div class="intercession-row__text">
            <span class="intercession-row__name">{{ item.name }}</span>
            <span v-if="item.note" class="intercession-row__note">{{
              item.note
            }}</span>
            <span v-if="item.answer" class="intercession-row__answer"
              ><span class="intercession-row__label">Answer:</span>
              {{ item.answer }}</span
            >
            <span class="intercession-row__days"
              >Prayed for until {{ formatDay(item.expires) }}</span
            >
          </div>
          <div class="intercession-row__actions">
            <UiButton
              size="sm"
              variant="ghost"
              icon="pen"
              :aria-label="`Edit ${item.name}`"
              @click="edit(item)"
            />
            <UiButton
              size="sm"
              variant="ghost"
              icon="check-circle"
              @click="answer(item)"
            >
              Answered
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="refresh"
              @click="restoreIntercession(item.id)"
            >
              Pray again
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="close"
              :aria-label="`Remove ${item.name}`"
              @click="remove(item)"
            />
          </div>
        </li>
      </ul>
    </section>

    <section v-if="answered.length" aria-labelledby="answered-title">
      <h2 id="answered-title" class="section-title">
        Answered <span class="count">{{ answered.length }}</span>
      </h2>
      <ul class="intercession-list">
        <li
          v-for="item in answered"
          :key="item.id"
          class="intercession-row surface is-answered"
          :class="{ 'is-editing': item.id === editingId }"
        >
          <div class="intercession-row__text">
            <span class="intercession-row__name">{{ item.name }}</span>
            <span v-if="item.note" class="intercession-row__note">{{
              item.note
            }}</span>
            <span v-if="item.answer" class="intercession-row__answer"
              ><span class="intercession-row__label">Answer:</span>
              {{ item.answer }}</span
            >
            <span class="intercession-row__days"
              >Answered {{ formatDay(item.answered) }}</span
            >
          </div>
          <div class="intercession-row__actions">
            <UiButton
              size="sm"
              variant="ghost"
              icon="pen"
              :aria-label="`Edit ${item.name}`"
              @click="edit(item)"
            />
            <UiButton
              size="sm"
              variant="ghost"
              icon="refresh"
              @click="restoreIntercession(item.id)"
            >
              Pray again
            </UiButton>
            <UiButton
              size="sm"
              variant="ghost"
              icon="close"
              :aria-label="`Remove ${item.name}`"
              @click="remove(item)"
            />
          </div>
        </li>
      </ul>
    </section>

    <UiDisclosure title="Move your list to another device">
      <div class="stack">
        <p>
          Your list is kept on this device. To use it on another, copy it here,
          send it to yourself, and paste it into this page there.
        </p>
        <div class="cluster">
          <UiButton
            icon="copy"
            :disabled="!intercessions.items.length"
            @click="copyList"
          >
            Copy my list
          </UiButton>
        </div>
        <UiField label="Paste a copied list" for-id="intercession-import">
          <UiInput
            id="intercession-import"
            v-model="importText"
            multiline
            :rows="3"
          />
        </UiField>
        <div class="cluster">
          <UiButton
            icon="plus"
            :disabled="!importText.trim()"
            @click="importList"
          >
            Add these to my list
          </UiButton>
        </div>
      </div>
    </UiDisclosure>
  </div>
</template>

<script setup>
/*
  My intercessions: the reader's own prayer list (issues #25 and #281). See
  helpers/intercessions.js for how it is kept.
*/
import { computed, nextTick, reactive, ref } from 'vue';

import {
  OFFICES,
  WEEKDAYS,
  WEEKDAY_NAMES,
  addIntercession,
  describeDays,
  describeOffices,
  exportIntercessions,
  importIntercessions,
  intercessions,
  isExpired,
  markAnswered,
  moveIntercession,
  removeIntercession,
  restoreIntercession,
  setShowInOffice,
  updateIntercession,
} from '@/helpers/intercessions';
import { confirm, toast } from '@/ui/feedback';

const form = reactive({
  name: '',
  note: '',
  answer: '',
  expires: '',
  days: [],
  offices: [],
});
const dailyOffices = OFFICES.filter((office) => office.group === 'daily');
const familyOffices = OFFICES.filter((office) => office.group === 'family');
const editingId = ref(null);
const importText = ref('');

const active = computed(() =>
  intercessions.items.filter((i) => !i.answered && !isExpired(i))
);
const ended = computed(() =>
  intercessions.items
    .filter((i) => !i.answered && isExpired(i))
    .sort((a, b) => b.expires.localeCompare(a.expires))
);
const answered = computed(() =>
  intercessions.items
    .filter((i) => i.answered)
    .sort((a, b) => b.answered.localeCompare(a.answered))
);

function resetForm() {
  form.name = '';
  form.note = '';
  form.answer = '';
  form.expires = '';
  form.days = [];
  form.offices = [];
  editingId.value = null;
}

function toggleDay(index) {
  form.days = form.days.includes(index)
    ? form.days.filter((d) => d !== index)
    : [...form.days, index].sort();
}

function toggleOffice(key) {
  form.offices = form.offices.includes(key)
    ? form.offices.filter((k) => k !== key)
    : [...form.offices, key];
}

// "Every day", or "Mondays · Morning and Evening Prayer · Until May 1, 2027".
function describeWhen(item) {
  const parts = [describeDays(item.days)];
  if (item.offices.length) parts.push(describeOffices(item.offices));
  if (item.expires) parts.push(`Until ${formatDay(item.expires)}`);
  return parts.join(' · ');
}

function submit() {
  const fields = {
    name: form.name,
    note: form.note,
    answer: form.answer,
    expires: form.expires || null,
    days: form.days,
    offices: form.offices,
  };
  if (editingId.value) {
    updateIntercession(editingId.value, fields);
  } else {
    addIntercession(fields);
  }
  resetForm();
}

async function edit(item) {
  editingId.value = item.id;
  form.name = item.name;
  form.note = item.note;
  form.answer = item.answer;
  form.expires = item.expires || '';
  form.days = [...item.days];
  form.offices = [...item.offices];
  await nextTick();
  const el = document.getElementById('intercession-name');
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el?.focus();
}

function answer(item) {
  markAnswered(item.id);
  if (editingId.value === item.id) resetForm();
  toast.success(
    item.answer
      ? `${item.name} moved to Answered.`
      : `${item.name} moved to Answered. Edit it there to write down the answer.`
  );
}

async function remove(item) {
  const ok = await confirm({
    title: `Remove ${item.name}?`,
    message: 'This takes them off your list on this device.',
    confirmText: 'Remove',
    tone: 'danger',
  });
  if (!ok) return;
  removeIntercession(item.id);
  if (editingId.value === item.id) resetForm();
}

function formatDay(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  if (!y) return '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

async function copyList() {
  try {
    await window.navigator.clipboard.writeText(exportIntercessions());
    toast.success('Copied. Paste it into this page on your other device.');
  } catch {
    importText.value = exportIntercessions();
    toast.info('Copying was blocked; the list is in the box below to copy.');
  }
}

function importList() {
  try {
    const count = importIntercessions(importText.value);
    importText.value = '';
    toast.success(
      count
        ? `Added ${count} to your list.`
        : 'Everyone there is already on your list.'
    );
  } catch (error) {
    toast.error(error.message);
  }
}
</script>

<style scoped>
.intercessions-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5, 1.5rem);
}

.surface {
  padding: var(--space-4) var(--space-5);
}

.intercession-row.surface {
  padding: var(--space-3) var(--space-4);
}

@media (max-width: 600px) {
  .surface {
    padding: var(--space-4);
  }
}

.intercessions-show__row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-4);
  font-weight: 600;
}

.intercessions-show {
  display: flex;
  flex-direction: column;
  gap: var(--space-2, 0.5rem);
}

.intercessions-private {
  margin: 0;
  display: flex;
  gap: 0.4em;
  align-items: center;
  font-size: var(--text-sm);
  color: var(--ink-soft);
}

.intercession-days {
  border: 0;
  margin: 0;
  padding: 0;
}

.intercession-days legend {
  margin-bottom: var(--space-2, 0.5rem);
  font-variant-caps: all-small-caps;
  letter-spacing: 0.03em;
  color: var(--ink-soft);
}

.day-chip {
  min-height: 2.5rem;
  min-width: 2.75rem;
  padding: 0 0.75rem;
  border: 1px solid var(--rule-strong);
  border-radius: 999px;
  background: var(--paper-raised);
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}

.day-chip[aria-pressed='true'] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--paper);
}

.day-chip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.count {
  font-variant-numeric: tabular-nums;
  color: var(--ink-faint);
  font-size: 0.85em;
}

.intercessions-none {
  color: var(--ink-soft);
  font-style: italic;
}

.intercession-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2, 0.5rem);
}

.intercession-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2, 0.5rem) var(--space-4, 1rem);
  align-items: center;
  justify-content: space-between;
}

.intercession-row.is-editing {
  outline: 2px solid var(--accent);
}

.intercession-row__text {
  display: flex;
  flex-direction: column;
  flex: 1 1 14rem;
}

.intercession-row__name {
  font-weight: 600;
}

.intercession-row__note {
  color: var(--ink-soft);
  white-space: pre-line;
}

.intercession-row__days {
  font-size: var(--text-sm);
  color: var(--ink-faint);
}

.intercession-row__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.intercession-row__answer {
  white-space: pre-line;
}

.intercession-row__label {
  font-variant-caps: all-small-caps;
  letter-spacing: 0.03em;
  color: var(--accent);
}

.intercession-offices__group {
  margin: var(--space-3, 0.75rem) 0 var(--space-2, 0.5rem);
  font-size: var(--text-sm);
  color: var(--ink-soft);
}

.is-answered .intercession-row__name,
.is-ended .intercession-row__name {
  color: var(--ink-soft);
}
</style>
