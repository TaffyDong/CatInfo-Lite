import { createApp } from 'vue';
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import App from './App.vue';
import { api, type Meta } from './lib/api';
import { applySite, buildTitle } from './lib/site';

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

  // 加载站点外观设置（主题色 / 站点名 / 标语 / 主页图片），首屏即生效
  try {
    applySite(await api.publicSettings());
  } catch {
    /* 拿不到设置时使用内置默认值 */
  }

  const routes: RouteRecordRaw[] = [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue'), meta: { title: '主页' } },
    { path: '/setup', name: 'setup', component: () => import('./views/SetupView.vue'), meta: { title: '设置向导' } }
  ];

  // 后台路径来自向导配置（字母开头，不含 3 位纯数字段），动态挂载
  if (meta.adminPath) {
    const base = '/' + meta.adminPath.replace(/^\/+|\/+$/g, '');
    routes.push(
      { path: base, name: 'admin', component: () => import('./views/AdminHomeView.vue'), meta: { title: '管理后台' } },
      { path: `${base}/pet/:id`, name: 'admin-pet', component: () => import('./views/AdminPetView.vue'), meta: { title: '宠物管理' } },
      { path: `${base}/lost/:id`, name: 'admin-lost', component: () => import('./views/LostReportView.vue'), meta: { title: '标记走失' } }
    );
  }

  // 访客宠物主页：/<1~3 位数字>
  routes.push(
    { path: '/:id(\\d{1,3})', name: 'pet', component: () => import('./views/PetView.vue'), meta: { title: '宠物档案' } },
    {
      path: '/:id(\\d{1,3})/vaccinations',
      name: 'pet-vaccinations',
      component: () => import('./views/PetVaccinationsView.vue'),
      meta: { title: '疫苗记录' }
    },
    { path: '/:pathMatch(.*)*', name: 'notfound', component: () => import('./views/NotFoundView.vue'), meta: { title: '页面不存在' } }
  );

  const router = createRouter({ history: createWebHistory(), routes });

  router.beforeEach((to) => {
    if (!meta.initialized && to.name !== 'setup') return { name: 'setup' };
    if (meta.initialized && to.name === 'setup') return { name: 'home' };
    return true;
  });

  // 路由切换后集中更新标题：格式「页面名-站点名」（宠物页由 PetView 加载后用宠物名覆盖）
  router.afterEach((to) => {
    const pageName = typeof to.meta.title === 'string' ? to.meta.title : undefined;
    document.title = buildTitle(pageName);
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
