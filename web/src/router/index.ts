import { createRouter, createWebHistory, type RouteLocationGeneric, type RouteLocationNormalized } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'

const PlaceholderView = () => import('@/views/PlaceholderView.vue')

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true, bare: true, title: '登录' }
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('@/views/RegisterView.vue'),
    meta: { public: true, bare: true, title: '注册团队' }
  },
  {
    path: '/join/help',
    name: 'join-help',
    component: () => import('@/views/JoinView.vue'),
    meta: { public: true, bare: true, title: '加入团队' }
  },
  {
    path: '/join/:code',
    name: 'join',
    component: () => import('@/views/JoinView.vue'),
    meta: { public: true, bare: true, title: '加入团队' }
  },
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/HomeView.vue'),
    meta: { title: '首页' }
  },
  {
    path: '/all',
    name: 'all',
    component: () => import('@/views/AllProjectsView.vue'),
    meta: { title: '所有项目' }
  },
  {
    path: '/project/:id',
    name: 'project',
    component: () => import('@/views/ProjectOverviewView.vue'),
    meta: { bare: true, title: '项目总览' }
  },
  {
    path: '/project/:id/canvas',
    name: 'project-canvas',
    component: () => import('@/views/ProjectView.vue'),
    // 画布自带项目侧栏与顶栏，不套全局外壳
    meta: { bare: true, title: '项目工作台' }
  },
  {
    path: '/project/:id/workflow',
    name: 'project-workflow',
    component: () => import('@/views/WorkflowHubView.vue'),
    meta: { bare: true, title: '需求' }
  },
  {
    path: '/project/:id/requirements',
    redirect: (to: RouteLocationGeneric) => ({ name: 'project-workflow', params: to.params, query: to.query })
  },
  {
    path: '/search', name: 'search', component: () => import('@/views/SearchView.vue'), meta: { title: '搜索' } },
  { path: '/trash', name: 'trash', component: () => import('@/views/TrashView.vue'), meta: { title: '回收站' } },
  {
    path: '/settings',
    name: 'settings',
    component: () => import('@/views/SettingsView.vue'),
    meta: { title: '团队设置', manage: true }
  },
  {
    path: '/members',
    name: 'members',
    component: () => import('@/views/MembersView.vue'),
    meta: { title: '成员管理', manage: true }
  },
  { path: '/tags', name: 'tags', component: () => import('@/views/TagsView.vue'), meta: { title: '标签管理' } },
  { path: '/shares', name: 'shares', component: () => import('@/views/SharesView.vue'), meta: { title: '分享管理' } },
  {
    path: '/s/:token/:pageId?',
    name: 'share',
    component: () => import('@/views/ShareView.vue'),
    meta: { public: true, bare: true, title: '只读分享' }
  },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: PlaceholderView, meta: { title: '页面不存在' } }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach(async to => {
  const session = useSessionStore()
  if (to.meta.public) return true
  if (!session.loaded) await session.bootstrap()
  if (!session.isLoggedIn) {
    return { name: 'login', query: to.fullPath === '/' || to.fullPath === '/all' ? {} : { redirect: to.fullPath } }
  }
  if (to.meta.manage && !session.caps?.canManage) return { name: 'all' }
  return true
})

/** 把当前功能页同步到 document.title，桌面客户端顶部标签栏据此显示各标签当前所在功能 */
export function syncDocumentTitle(to: RouteLocationNormalized): void {
  const feature = String(to.meta.title || '')
  const segments = [feature, 'Folio'].filter(Boolean)
  if (typeof to.name === 'string' && to.name.startsWith('project') && typeof to.params.id === 'string') {
    try {
      const project = useWorkspaceStore().projectById(to.params.id)
      if (project?.name) segments.splice(1, 0, project.name)
    } catch { /* pinia 未就绪时只显示功能名 */ }
  }
  document.title = segments.join(' · ')
}

router.afterEach(to => syncDocumentTitle(to))

export default router
