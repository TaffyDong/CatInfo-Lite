import { createApp } from 'vue';
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import App from './App.vue';
import { api, type Meta } from './lib/api';

/** 全局元信息（初始是否已完成向导、后台路径、站点域名），供各页面读取。 */
export const meta: Meta = { initialized: false, adminPath: null, siteDomain: null };

async function boot(): Promise<void> {
  try {
    const m = await api.meta();
    meta.initialized = m.initialized;
    meta.adminPath = m.adminPath;
    meta.siteDomain = m.siteDomain;
  } catch {
    /* 拿不到 meta 时按未初始化处理，路由守卫会把用户带到 /setup */
  }

  const routes: RouteRecordRaw[] = [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
    { path: '/setup', name: 'setup', component: () => import('./views/SetupView.vue') }
  ];

  // 后台路径来自向导配置（字母开头，不含 3 位纯数字段），动态挂载
  if (meta.adminPath) {
    const base = '/' + meta.adminPath.replace(/^\/+|\/+$/g, '');
    routes.push(
      { path: base, name: 'admin', component: () => import('./views/AdminHomeView.vue') },
      { path: `${base}/pet/:id`, name: 'admin-pet', component: () => import('./views/AdminPetView.vue') },
      { path: `${base}/lost/:id`, name: 'admin-lost', component: () => import('./views/LostReportView.vue') }
    );
  }

  // 访客宠物主页：/<1~3 位数字>
  routes.push(
    { path: '/:id(\\d{1,3})', name: 'pet', component: () => import('./views/PetView.vue') },
    {
      path: '/:id(\\d{1,3})/vaccinations',
      name: 'pet-vaccinations',
      component: () => import('./views/PetVaccinationsView.vue')
    },
    { path: '/:pathMatch(.*)*', name: 'notfound', component: () => import('./views/NotFoundView.vue') }
  );

  const router = createRouter({ history: createWebHistory(), routes });

  router.beforeEach((to) => {
    if (!meta.initialized && to.name !== 'setup') return { name: 'setup' };
    if (meta.initialized && to.name === 'setup') return { name: 'home' };
    return true;
  });

  createApp(App).use(router).mount('#app');

  // 注册 Service Worker（仅在线可用，不承诺离线）
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        /* 忽略注册失败 */
      });
    });
  }
}

void boot();
