<template>
  <div class="office">
    <PageNotFound v-if="notFound" />
    <template v-else>
      <section class="office-head">
        <OfficeNav
          :calendar-date="calendarDate"
          :selected-office="office"
          :service-type="serviceType"
        />
        <Loading v-if="loading" />
        <UiAlert v-if="error" tone="error" :title="error" />
        <OfflineMiss
          v-if="offlineMiss"
          what="office"
          :date="calendarDate"
          :office="office"
          :service-type="serviceType"
        />
        <FeastChoice
          v-if="!loading && !error && !offlineMiss"
          :choices="feastChoices"
          :selected="feast"
          @choose="chooseFeast"
        />
        <CalendarCard
          v-if="!loading && !error && !offlineMiss"
          :office="office"
          :calendar-date="calendarDate"
          :card="card"
          :service-type="serviceType"
          :show-feast-note="feastChoices.length < 2"
        />
        <div
          v-if="!loading && !offlineMiss"
          class="office-tools"
          role="toolbar"
          aria-label="Reading tools"
        >
          <button
            type="button"
            class="office-tool"
            @click="openPanel('display')"
          >
            <span class="office-tool__glyph" aria-hidden="true">Aa</span>
            Display
          </button>
          <button
            v-if="audioLoadingEnabled"
            type="button"
            class="office-tool"
            :aria-pressed="audioEnabled ? 'true' : 'false'"
            @click="setAudioEnabled(!audioEnabled)"
          >
            <UiIcon name="headphones" />
            {{ audioEnabled ? 'Audio on' : 'Listen' }}
          </button>
          <button
            v-if="modules"
            type="button"
            class="office-tool"
            @click="bookOpen = true"
          >
            <UiIcon name="book" />
            Book view
            <span v-if="discovery.bookViewNew" class="badge-new">New</span>
          </button>
          <router-link to="/settings" class="office-tool">
            <UiIcon name="sliders" />
            Customize
          </router-link>
        </div>
      </section>

      <div v-if="modules" class="book-opening">
        <Ornament glyph="o" />
      </div>

      <div class="office-body">
        <aside class="office-body__margin">
          <OfficeContents v-if="showContents" :source="modules" />
        </aside>
        <!-- The office text, set like the printed book -->
        <div id="main" class="book">
          <OfficeLines :modules="modules || []" />
        </div>
        <div class="office-body__margin" aria-hidden="true" />
      </div>

      <OfficeContinue
        v-if="modules"
        :office="office"
        :calendar-date="calendarDate"
        :service-type="serviceType"
      />

      <DisplayDiscoveryCard
        v-if="modules"
        :audio-available="audioLoadingEnabled"
      />
    </template>
  </div>

  <BookReader
    v-if="modules"
    v-model:open="bookOpen"
    :title="officeTitle"
    :subtitle="longDate"
    :feast="feastHtml"
  >
    <OfficeLines :modules="modules" />
  </BookReader>

  <AudioPlayer
    v-if="
      !loading &&
      !offlineMiss &&
      !audioOffline &&
      audioLoadingEnabled &&
      audioEnabled &&
      audioReady &&
      audioLinks &&
      audioLinks.length &&
      isWithinSevenDays &&
      isEsvOrKjv &&
      isEnglish
    "
    :audio="audioLinks"
    :audioReady="audioReady"
    :office="office"
    :isEsvOrKjv="isEsvOrKjv"
    :isWithinSevenDays="isWithinSevenDays"
    :autoplay="autoplay"
    @dismiss-audio="confirmDismissAudio"
    @audio-play="onAudioPlay"
  />
  <AudioPlayerMessage
    v-if="
      !loading &&
      !offlineMiss &&
      audioLoadingEnabled &&
      audioEnabled &&
      (audioOffline ||
        !isWithinSevenDays ||
        !isEsvOrKjv ||
        !isEnglish ||
        !audioLinks ||
        !audioLinks.length ||
        !audioReady)
    "
    :isEsvOrKjv="isEsvOrKjv"
    :isEnglish="isEnglish"
    :isWithinSevenDays="isWithinSevenDays"
    :audioReady="audioReady"
    :hasAudioLinks="!!(audioLinks && audioLinks.length)"
    :offline="audioOffline"
    @dismiss-audio="confirmDismissAudio"
  />
</template>

<script>
// @ is an alias to /src
import { defineAsyncComponent } from 'vue';
import Loading from '@/components/Loading.vue';
import CalendarCard from '@/components/CalendarCard.vue';
import FeastChoice from '@/components/FeastChoice.vue';
import OfficeNav from '@/components/OfficeNav.vue';
import PageNotFound from '@/views/PageNotFound.vue';
import { DynamicStorage } from '@/helpers/storage';
import AudioPlayer from '@/components/AudioPlayer.vue';
import AudioPlayerMessage from '@/components/AudoPlayerMessage.vue';
import OfficeContinue from '@/components/OfficeContinue.vue';
import OfficeLines from '@/components/OfficeLines.vue';
import { discoveryState } from '@/helpers/discovery';
import DisplayDiscoveryCard from '@/components/DisplayDiscoveryCard.vue';
import OfficeContents from '@/components/OfficeContents.vue';
import { confirm, toast } from '@/ui/feedback';
import { onBookViewRequest, openPanel } from '@/helpers/panels';
import { displayState, setAudioEnabled } from '@/helpers/displayPreferences';
import { resolveColorFromCard, setSeasonAccent } from '@/helpers/seasonAccent';
import { trackEvent } from '@/helpers/analytics';
import { fetchAudioTrack, isWithinAudioWindow } from '@/helpers/officeAudio';
import { isLocalTrackUrl } from '@/helpers/audioTrack';
import { donateActivity, takeAutoplayRequest } from '@/helpers/voice';
import { saveNativeAudioRequests } from '@/helpers/nativeAudioRequests';
import { chosenFeast, rememberFeast } from '@/helpers/feastChoice';
import { officeUrl } from '@/offline/urls';
import { network } from '@/offline';
import { isNetworkFailure } from '@/offline/network';
import OfflineMiss from '@/components/OfflineMiss.vue';

// Book view loads separately, after the office is showing.
const BookReader = defineAsyncComponent(
  () => import('@/components/BookReader.vue')
);

export default {
  name: 'Office',
  components: {
    AudioPlayerMessage,
    AudioPlayer,
    OfficeContinue,
    OfficeLines,
    BookReader,
    DisplayDiscoveryCard,
    OfficeContents,
    Loading,
    CalendarCard,
    FeastChoice,
    OfficeNav,
    PageNotFound,
    OfflineMiss,
  },
  props: {
    office: {
      type: String,
    },
    calendarDate: {
      type: Date,
    },
    serviceType: {
      default: 'office',
      type: String,
    },
  },
  data() {
    return {
      counter: 0,
      modules: null,
      loading: true,
      error: false,
      card: '',
      // On a day with two feasts, both, and the one being kept.
      feastChoices: [],
      feast: 'primary',
      notFound: false,
      offlineMiss: false,
      // The office failed to load for want of a connection (not offline).
      networkError: false,
      // Offline without this office's audio downloaded.
      audioOffline: false,
      audioLinks: [],
      audioReady: false,
      isEsvOrKjv: false,
      isEnglish: false,
      officeDateStr: null,
      bibleTranslation: null,
      audioPlayTracked: false,
      bookOpen: false,
      discovery: discoveryState,
      // Siri or a shortcut asked for this office to play (helpers/voice.js).
      autoplay: false,
    };
  },
  computed: {
    audioEnabled() {
      return displayState.audioEnabled;
    },
    officeTitle() {
      const daily = {
        morning_prayer: 'Daily Morning Prayer',
        midday_prayer: 'Daily Midday Prayer',
        evening_prayer: 'Daily Evening Prayer',
        compline: 'Compline',
      };
      const family = {
        morning_prayer: 'Family Prayer in the Morning',
        midday_prayer: 'Family Prayer at Midday',
        early_evening_prayer: 'Family Prayer in the Early Evening',
        close_of_day_prayer: 'Family Prayer at the Close of Day',
      };
      return (this.serviceType === 'family' ? family : daily)[this.office];
    },
    longDate() {
      return this.calendarDate.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    },
    feastHtml() {
      if (!this.card) return '';
      return ['evening_prayer', 'compline'].includes(this.office)
        ? this.card.primary_evening_feast
        : this.card.primary_feast;
    },
    showContents() {
      return displayState.showContents;
    },
    audioLoadingEnabled() {
      // Set VITE_FETCH_AUDIO_ON=false to avoid on-demand generation in dev.
      return import.meta.env.VITE_FETCH_AUDIO_ON !== 'false';
    },
    isWithinSevenDays() {
      return isWithinAudioWindow(this.calendarDate);
    },
    online() {
      return network.online;
    },
  },
  watch: {
    // Back online: load what couldn't be had offline.
    online(isOnline) {
      if (!isOnline || !this.officeRequestUrl) return;
      if (this.offlineMiss || this.networkError) {
        this.offlineMiss = false;
        this.networkError = false;
        this.error = false;
        this.loading = true;
        this.loadOffice();
      } else if (this.audioOffline) {
        this.audioOffline = false;
        // "Loading audio" until the track is found, not "not available".
        this.audioReady = false;
        this.setAudioLinks(this.officeRequestUrl).finally(() => {
          if (!this.isUnmounted) this.audioReady = true;
        });
      }
    },
  },
  async mounted() {
    await DynamicStorage.setItem('serviceType', this.serviceType);
  },
  beforeUnmount() {
    // Stop polling for audio that is still being prepared, and let a load
    // still under way finish without touching the page that replaced this one.
    this.audioPollingStopped = true;
    this.isUnmounted = true;
  },

  async created() {
    // "Hey Siri, play Compline": turn the player on and start it once the
    // track is ready.
    if (takeAutoplayRequest(this.$route.path)) {
      this.autoplay = true;
      if (!this.audioEnabled) setAudioEnabled(true);
    }
    // ?book=1 opens the book view directly (a shareable deep link).
    onBookViewRequest(
      this,
      () => this.modules,
      () => {
        this.bookOpen = true;
      }
    );
    const valid_daily_offices = [
      'morning_prayer',
      'midday_prayer',
      'evening_prayer',
      'compline',
    ];
    const valid_family_offices = [
      'morning_prayer',
      'midday_prayer',
      'early_evening_prayer',
      'close_of_day_prayer',
    ];
    const valid_offices =
      this.serviceType == 'office' ? valid_daily_offices : valid_family_offices;
    if (!valid_offices.includes(this.$props.office)) {
      this.notFound = true;
      return;
    }
    this.availableSettings = await this.$store.state.availableSettings;
    await this.$store.dispatch('initializeSettings');
    const settings = await this.$store.state.settings;
    if (
      !Object.prototype.hasOwnProperty.call(settings, 'bible_translation') ||
      !settings.bible_translation
    ) {
      settings.bible_translation = 'esv';
    }
    this.isEsvOrKjv = ['esv', 'kjv'].includes(settings.bible_translation);
    const displayLanguage =
      Object.prototype.hasOwnProperty.call(settings, 'display_language') &&
      settings.display_language
        ? settings.display_language
        : 'english';
    this.isEnglish = displayLanguage === 'english';
    let extraCollects;
    try {
      extraCollects = JSON.parse(
        (await DynamicStorage.getItem('extraCollects')) || 'null'
      );
    } catch {
      // Storage can hold an empty or truncated value; treat it as unset
      // rather than failing to load the office.
      extraCollects = null;
    }
    this.officeSettings = settings;
    this.extraCollects = extraCollects;
    this.setFeast(chosenFeast(this.calendarDate));
    // CarPlay and Android Auto ask for audio with these same addresses.
    saveNativeAudioRequests(settings, { extraCollects });
    await this.loadOffice();
  },

  methods: {
    openPanel,
    setAudioEnabled,
    setFeast(feast) {
      this.feast = feast;
      // Built with the sync engine's helper, so a downloaded office is found.
      this.officeRequestUrl = officeUrl({
        serviceType: this.serviceType,
        office: this.office,
        date: this.calendarDate,
        settings: this.officeSettings,
        extraCollects: this.extraCollects,
        feast,
      });
    },
    // The office stays on the page until the other feast's arrives.
    async chooseFeast(feast) {
      rememberFeast(this.calendarDate, feast);
      this.setFeast(feast);
      this.audioPlayTracked = false;
      this.audioReady = false;
      this.audioLinks = [];
      await this.loadOffice();
    },
    async loadOffice() {
      // Only the latest load of a mounted page may change it (and the
      // document title and accent color, which outlive it).
      const load = (this.loadCount = (this.loadCount || 0) + 1);
      const current = () => !this.isUnmounted && load === this.loadCount;
      const office_url = this.officeRequestUrl;
      const settings = this.officeSettings;
      const today_str =
        this.calendarDate.getFullYear() +
        '-' +
        (this.calendarDate.getMonth() + 1) +
        '-' +
        this.calendarDate.getDate();
      let data;
      try {
        data = await this.$http.get(office_url);
      } catch (error) {
        if (!current()) return;
        if (this.feast === 'alternate') {
          // Only the day's own feast is downloaded for offline use.
          toast.warning("The other feast couldn't be loaded.");
          await this.chooseFeast('primary');
          return;
        }
        const networkFailure = isNetworkFailure(error);
        this.offlineMiss =
          Boolean(error?.isOffline) || (networkFailure && !network.online);
        this.networkError = networkFailure && !this.offlineMiss;
        this.error = this.offlineMiss
          ? false
          : 'There was an error retrieving the office. Please try again.';
        this.loading = false;
        return;
      }
      if (!current()) return;
      this.offlineMiss = false;
      this.networkError = false;
      this.setDocumentTitle();
      this.modules = data.data.modules;
      this.card = data.data.calendar_day;
      this.feastChoices = data.data.feast_choices || [];
      this.applySeasonAccentFromCard(this.card);
      this.error = false;
      this.loading = false;
      // Fire once, on the text request only, so the include_audio_links request
      // below is never double-counted. Backend logs the view; GA gets the mirror.
      this.officeDateStr = today_str;
      this.bibleTranslation = settings.bible_translation;
      trackEvent(
        'office_view',
        {
          service_type: this.serviceType,
          office: this.office,
          office_date: today_str,
          translation: settings.bible_translation,
        },
        { toBackend: false, toGA: true }
      );
      this.donateOffice(false);
      if (
        this.audioLoadingEnabled &&
        this.isWithinSevenDays &&
        this.isEsvOrKjv &&
        this.isEnglish
      ) {
        await this.setAudioLinks(office_url);
      }
      if (!current()) return;
      this.audioReady = true;
    },
    setDocumentTitle() {
      const names = {
        morning_prayer: 'Morning Prayer',
        midday_prayer: 'Midday Prayer',
        evening_prayer: 'Evening Prayer',
        compline: 'Compline',
        early_evening_prayer: 'Early Evening',
        close_of_day_prayer: 'Close of Day',
      };
      const date = this.calendarDate.toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
      });
      const site =
        this.serviceType === 'family' ? 'Family Prayer' : 'The Daily Office';
      document.title = `${names[this.office]}, ${date} | ${site}`;
    },
    async confirmDismissAudio() {
      const hide = await confirm({
        title: 'Hide the audio player?',
        message:
          'You can bring it back any time with Listen, just above the prayers, or from Display (Aa) at the top of the page.',
        confirmText: 'Hide',
      });
      if (hide) {
        await setAudioEnabled(false);
      }
    },
    applySeasonAccentFromCard(card) {
      const liturgicalColor = resolveColorFromCard(card, this.office);
      if (liturgicalColor) {
        setSeasonAccent(liturgicalColor);
      }
    },
    onAudioPlay() {
      // Autoplay is for the first start only, not a player made again later.
      this.autoplay = false;
      // First real play per office load; the player guards repeat presses too.
      if (this.audioPlayTracked) {
        return;
      }
      this.audioPlayTracked = true;
      this.donateOffice(true);
      trackEvent(
        'audio_play',
        {
          service_type: this.serviceType,
          office: this.office,
          office_date: this.officeDateStr,
          translation: this.bibleTranslation,
        },
        { toBackend: true, toGA: true }
      );
    },
    // Siri Suggestions and Android shortcuts learn which office this is.
    donateOffice(played) {
      donateActivity({
        kind: 'office',
        serviceType: this.serviceType,
        office: this.office,
        date: this.officeDateStr,
        title: this.officeTitle,
        played,
      });
    },
    async setAudioLinks(url) {
      if (import.meta.env.VITE_FETCH_AUDIO_ON === 'false') return [];
      if (!this.isWithinSevenDays) return [];
      // The reader may choose the other feast while this one's audio is made.
      const replaced = () =>
        Boolean(this.officeRequestUrl) && url !== this.officeRequestUrl;
      let links = await fetchAudioTrack(
        this.$http,
        `${url}&include_audio_links=true`,
        () => this.audioPollingStopped || replaced()
      );
      if (this.isUnmounted || replaced()) return [];
      // Offline, only a track kept on the device can play.
      if (!network.online && !isLocalTrackUrl(links[0])) {
        links = [];
        this.audioOffline = true;
      }
      this.audioLinks = links;
      return this.audioLinks;
    },
    async setAudioLinksBak() {
      const audio_links = [];
      for (const module of this.modules) {
        audio_links.push(...(await this.getAudioLinksForModule(module)));
      }
      return audio_links;
    },
    async getAudioLinksForModule(module) {
      const links = [];
      for (const line of module.lines) {
        const url = await this.getAudioLinkForLine(line);
        if (url) {
          links.push(url);
        }
      }
      return links;
    },
    async getAudioLinkForLine(line) {
      if (import.meta.env.VITE_FETCH_AUDIO_ON === 'false') return null;
      if (!('content' in line) || !line.content) {
        return null;
      }

      if (!('line_type' in line) || !line.line_type) {
        return null;
      }

      if (
        ![
          'html',
          'audio',
          'congregation',
          'leader',
          'leader_dialogue',
          'congregation_dialogue',
          'reader',
          'speaker',
        ].includes(line.line_type)
      ) {
        return null;
      }

      const data = await this.$http.post(
        `${import.meta.env.VITE_API_URL}api/v1/audio`,
        {
          content: line.content,
          line_type: line.line_type,
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
        }
      );
      try {
        return data.data.path;
      } catch {
        return null;
      }
    },
  },
};
</script>

<style scoped>
.office-head {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 46rem;
  margin: 0 auto;
  padding: var(--space-4) var(--gutter) 0;
}

/* Quiet tools under the day's title: they say "these exist" without
   standing between the reader and the prayers. */
.office-tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-1) var(--space-2);
}

.office-tool {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.25rem;
  padding: 0.2rem 0.7rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-pill);
  background-color: var(--paper);
  color: var(--ink-soft);
  font-size: var(--text-sm);
  text-decoration: none;
  transition:
    border-color var(--duration) var(--ease),
    color var(--duration) var(--ease),
    background-color var(--duration) var(--ease);
}

/* A 44px touch target around the slimmer pill */
.office-tool::before {
  content: '';
  position: absolute;
  inset: -0.25rem 0;
}

.office-tool:hover {
  border-color: var(--rule-strong);
  color: var(--ink);
}

.office-tool[aria-pressed='true'] {
  border-color: var(--accent-rule);
  background-color: var(--accent-wash);
  color: var(--ink);
}

.office-tool .ui-icon {
  color: var(--accent);
}

.office-tool__glyph {
  font-size: 1.05em;
  line-height: 1;
}

/* Wide screens: a margin index beside the text, like a book's ribbon. */
.office-body__margin {
  display: none;
}

@media (min-width: 1200px) {
  .office-body {
    display: grid;
    grid-template-columns: minmax(11rem, 1fr) minmax(0, auto) minmax(
        11rem,
        1fr
      );
    align-items: start;
  }

  .office-body__margin {
    display: block;
    align-self: stretch;
    padding-left: var(--gutter);
  }
}

.book-opening {
  margin: var(--space-5) auto var(--space-1);
  text-align: center;
  font-size: 1.5rem;
}
</style>
