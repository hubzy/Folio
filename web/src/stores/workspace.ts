import { defineStore } from 'pinia'
import { stateApi } from '@/api/resources'
import type { Category, Group, PageItem, Project, StatePayload, Tag } from '@/api/types'

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    data: null as StatePayload | null,
    loading: false
  }),
  getters: {
    projects: (state): Project[] => state.data?.projects || [],
    pages: (state): PageItem[] => state.data?.pages || [],
    groups: (state): Group[] => state.data?.groups || [],
    tags: (state): Tag[] => state.data?.tags || [],
    categories: (state): Category[] => state.data?.categories || [],
    workspaceName: (state): string => state.data?.workspace?.name || '团队 HTML 资源管理器',
    trashCount: (state): number => state.data?.trashCount || 0,
    activeProjects(): Project[] {
      return this.projects.filter(project => project.status !== 'archived')
    },
    archivedProjects(): Project[] {
      return this.projects.filter(project => project.status === 'archived')
    },
    starredProjects(): Project[] {
      return this.activeProjects.filter(project => Boolean(project.starred))
    }
  },
  actions: {
    setData(payload: StatePayload) {
      this.data = payload
    },
    reset() {
      this.data = null
    },
    async refresh() {
      this.loading = true
      try {
        this.data = await stateApi.get()
        return this.data
      } finally {
        this.loading = false
      }
    },
    projectById(id: string): Project | undefined {
      return this.projects.find(project => project.id === id)
    },
    categoryById(id: string): Category | undefined {
      return this.categories.find(category => category.id === id)
    },
    pagesOfProject(projectId: string): PageItem[] {
      return this.pages
        .filter(page => page.projectId === projectId && !page.trashedAt)
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    },
    groupsOfProject(projectId: string): Group[] {
      return this.groups
        .filter(group => group.projectId === projectId)
        .sort((a, b) => (a.sort || 0) - (b.sort || 0))
    },
    defaultGroup(projectId: string): Group | undefined {
      return this.groupsOfProject(projectId).find(group => Boolean(group.isDefault))
    },
    pagesOfGroup(projectId: string, groupId: string): PageItem[] {
      return this.pagesOfProject(projectId).filter(page => page.groupId === groupId)
    }
  }
})
