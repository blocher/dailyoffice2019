import Pray from '../views/Pray.vue';
import { createRouter, createWebHistory } from 'vue-router';
import Today from '@/views/Today.vue';
import PageNotFound from '@/views/PageNotFound.vue';
import { SessionStore } from '@/helpers/sessionStore';

// The offices load with the app; other pages load when first visited.
const Calendar = () => import('@/views/Calendar.vue');
const Settings = () => import('@/views/Settings.vue');
const Day = () => import('@/views/Day.vue');
const Readings = () => import('@/views/Readings.vue');
const Scripture = () => import('@/views/Scripture.vue');
const Litany = () => import('@/views/Litany.vue');
const Commemoration = () => import('@/views/Commemoration.vue');

const routes = [
  {
    path: '/readings/',
    name: 'readings',
    component: Readings,
    children: [
      {
        path: '/readings/:service/',
        component: Readings,
        name: 'readingsByService',
      },
      {
        path: '/readings/:service/:year/:month/:day',
        component: Readings,
        name: 'readingsByServiceAndDate',
      },
      {
        path: '/readings/:service/:position/:year/:month/:day',
        component: Readings,
        name: 'readingsByServicePositionAndDate',
      },
      {
        path: '/readings/:year/:month/:day',
        component: Readings,
        name: 'readingsByDate',
      },
    ],
    meta: {
      title: 'Readings | The Daily Office',
      bookView: true,
    },
  },
  {
    path: '/litany/',
    name: 'litany',
    component: Litany,
    meta: {
      title: 'The Great Litany | The Daily Office',
      bookView: true,
    },
  },
  {
    path: '/calendar',
    name: 'calendar',
    component: Calendar,
    meta: {
      title: 'Calendar | The Daily Office',
    },
  },
  {
    path: '/calendar/:year?/:month?/',
    name: 'calendar',
    component: Calendar,
    meta: {
      title: 'Calendar | The Daily Office',
    },
  },
  // Place the most specific routes first
  {
    path: '/:serviceType/:office/:year/:month/:day',
    name: 'FamilyPrayerWithDate',
    component: Pray,
    meta: {
      title: 'Pray | Family Prayer',
      bookView: true,
    },
  },
  {
    path: '/:office/:year/:month/:day',
    name: 'PrayWithDate',
    component: Pray,
    meta: {
      title: 'Pray | The Daily Office',
      bookView: true,
    },
  },
  {
    path: '/:serviceType/:office/:forward?/',
    name: 'FamilyPrayerToday',
    component: Today,
    meta: {
      title: 'Pray | Family Prayer',
      bookView: true,
    },
  },
  {
    path: '/:serviceType/:office',
    name: 'FamilyPrayer',
    component: Today,
    meta: {
      title: 'Pray | Family Prayer',
      bookView: true,
    },
  },
  {
    path: '/:serviceType',
    name: 'FamilyPrayer',
    component: Today,
    meta: {
      title: 'Pray | Family Prayer',
      bookView: true,
    },
  },
  {
    path: '/commemorations/:uuid',
    name: 'Commemoration',
    component: Commemoration,
    meta: {
      title: 'Commemoration',
    },
  },
  {
    path: '/settings',
    name: 'Settings',
    component: Settings,
    meta: {
      title: 'Settings | The Daily Office',
    },
  },
  {
    path: '/',
    name: 'Home',
    component: Today,
    meta: {
      title: 'Today | The Daily Office',
      bookView: true,
    },
  },
  { path: '/privacy', redirect: '/privacy-policy' },
  // A link to the Offline panel (for site messages and emails), over today's
  // office. See takePanelQuery in helpers/panels.js.
  { path: '/offline', redirect: { path: '/', query: { panel: 'offline' } } },
  {
    path: '/whats-new',
    redirect: { path: '/', query: { panel: 'whatsNew' } },
  },
  {
    path: '/privacy-policy',
    name: 'Privacy Policy',
    meta: {
      title: 'Privacy Policy | The Daily Office',
    },
    // route level code-splitting
    // this generates a separate chunk (about.[hash].js) for this route
    // which is lazy-loaded when the route is visited.
    component: () =>
      import(/* webpackChunkName: "about" */ '../views/PrivacyPolicy.vue'),
  },
  {
    path: '/about',
    name: 'About',
    meta: {
      title: 'About | The Daily Office',
    },
    // route level code-splitting
    // this generates a separate chunk (about.[hash].js) for this route
    // which is lazy-loaded when the route is visited.
    component: () =>
      import(/* webpackChunkName: "about" */ '../views/About.vue'),
  },
  {
    path: '/voice',
    name: 'VoiceAndWidgets',
    meta: {
      title: 'Widgets, Car & Voice | The Daily Office',
    },
    component: () => import('../views/VoiceAndWidgets.vue'),
  },
  {
    path: '/podcasts',
    name: 'Podcasts',
    meta: {
      title: 'Podcasts | The Daily Office',
    },
    component: () => import('../views/Podcasts.vue'),
  },
  {
    path: '/collects',
    name: 'Collects',
    meta: {
      title: 'Collects | The Daily Office',
    },
    // route level code-splitting
    // this generates a separate chunk (about.[hash].js) for this route
    // which is lazy-loaded when the route is visited.
    component: () =>
      import(/* webpackChunkName: "about" */ '../views/CollectsNew.vue'),
  },
  {
    path: '/intercessions',
    name: 'My intercessions',
    meta: {
      title: 'My intercessions | The Daily Office',
    },
    component: () => import('../views/Intercessions.vue'),
  },
  {
    path: '/psalms',
    name: 'Psalms',
    meta: {
      title: 'Psalms | The Daily Office',
    },
    // route level code-splitting
    // this generates a separate chunk (about.[hash].js) for this route
    // which is lazy-loaded when the route is visited.
    component: () =>
      import(/* webpackChunkName: "about" */ '../views/Psalms.vue'),
  },
  {
    path: '/canticles',
    name: 'Canticles',
    meta: {
      title: 'Canticles | The Daily Office',
    },
    component: () => import('../views/Canticles.vue'),
  },
  {
    path: '/canticle/:slug/',
    name: 'Canticle',
    meta: {
      title: 'Canticles | The Daily Office',
    },
    component: () => import('../views/Canticle.vue'),
  },
  {
    path: '/psalm/:number/',
    name: 'Psalm',
    meta: {
      title: 'Psalms | The Daily Office',
    },
    // route level code-splitting
    // this generates a separate chunk (about.[hash].js) for this route
    // which is lazy-loaded when the route is visited.
    component: () =>
      import(/* webpackChunkName: "about" */ '../views/Psalm.vue'),
  },
  {
    path: '/day/:year/:month/:day/',
    name: 'day',
    component: Day,
    meta: {
      title: 'Day | The Daily Office',
    },
  },
  {
    path: '/scripture/:passage',
    name: 'scripture',
    component: Scripture,
    meta: {
      title: 'Scripture | The Daily Office',
    },
  },
  {
    path: '/:pathMatch(.*)',
    component: PageNotFound,
    name: 'not_found',
    meta: {
      title: 'Page not found | The Daily Office',
    },
  },
];

const routesToNotScrollToTop = [
  'readingsByServiceAndDate',
  'readingsByServicePositionAndDate',
  'readingsByService',
  'readings',
];

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, from, savedPosition) {
    // Same address (e.g. Back closing the book view): stay where we are.
    if (from.matched.length && to.fullPath === from.fullPath) {
      return false;
    }
    if (savedPosition) {
      return savedPosition;
    } else if (routesToNotScrollToTop.includes(to.name)) {
      // If we are changing the service in the readings page, try to maintain scroll position
      if (from.name && routesToNotScrollToTop.includes(from.name)) {
        return false;
      }
      return false;
    } else {
      // Check for explicit prevent scroll flag
      if (SessionStore.getItem('preventScroll') === 'true') {
        SessionStore.removeItem('preventScroll');
        return false;
      }
      // always scroll to top
      return { top: 0 };
    }
  },
});

export default router;
