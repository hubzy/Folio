<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/base/AppIcon.vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import MemberInviteDialog from '@/components/admin/MemberInviteDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { copyText } from '@/components/admin/clipboard'
import { fmtRelative, roleDesc, roleLabel } from '@/components/admin/format'
import type { Member, StatePayload } from '@/api/types'

type MemberRow = Member & {
  inviteCode?: string
  inviteExpiresAt?: string | null
  inviteExpired?: boolean
}

interface InviteRenewResponse {
  ok: true
  inviteCode: string
  joinPath: string
  member: Member
  state: StatePayload
}

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const inviteOpen = ref(false)
const inviteInfo = ref<{ code: string; link: string } | null>(null)
const accessCode = ref('')

const members = computed<MemberRow[]>(() => (workspace.data?.members || []) as MemberRow[])
// 与旧版一致：管理页按服务端 caps 判定，切到预览模式仍可管理
const canManage = computed(() => Boolean(session.caps?.canManage))

const ROLE_OPTIONS = [
  { value: 'admin', label: '管理员' },
  { value: 'design', label: '设计' },
  { value: 'dev', label: '开发' },
  { value: 'preview', label: '预览' }
]

function isSelf(member: MemberRow): boolean {
  return member.id === session.me?.id
}

function invitedDaysLeft(member: MemberRow): number {
  if (!member.inviteExpiresAt) return 0
  return Math.max(0, Math.ceil((new Date(member.inviteExpiresAt).getTime() - Date.now()) / 86400_000))
}

function statusText(member: MemberRow): string {
  if (member.status === 'active') return '已激活'
  if (member.status === 'invited') {
    return member.inviteExpired ? '邀请已过期' : `待激活 · 剩 ${invitedDaysLeft(member)} 天`
  }
  return '已禁用'
}

function statusClass(member: MemberRow): string {
  if (member.status === 'active') return 'green'
  if (member.status === 'invited') return member.inviteExpired ? 'red' : 'amber'
  return 'red'
}

function copyInvite(member: MemberRow) {
  void copyText(location.origin + '/join/' + (member.inviteCode || ''))
}

async function renewInvite(member: MemberRow) {
  try {
    const res = await api.post<InviteRenewResponse>(`/api/members/${member.id}/invite`)
    session.applyState(res.state)
    inviteInfo.value = { code: res.inviteCode, link: location.origin + res.joinPath }
    ui.toast('邀请已重新生成', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '重新生成失败', 'err')
  }
}

async function resetAccess(member: MemberRow) {
  const ok = await ui.confirm({
    title: '重置访问码',
    message: `将为「${member.name}」生成新的访问码，旧访问码与其所有会话立即失效。`,
    okText: '重置'
  })
  if (!ok) return
  try {
    const res = await api.patch<{ ok: true; accessCode: string; state: StatePayload }>(`/api/members/${member.id}`, {
      resetAccess: true
    })
    session.applyState(res.state)
    accessCode.value = res.accessCode
    ui.toast('访问码已重置', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '重置失败', 'err')
  }
}

async function toggleMember(member: MemberRow) {
  const status = member.status === 'disabled' ? 'active' : 'disabled'
  if (status === 'disabled') {
    const ok = await ui.confirm({
      title: '禁用成员',
      message: '禁用会递增 credentialVersion，该成员已登录的会话会立即失效。',
      okText: '禁用',
      danger: true
    })
    if (!ok) return
  }
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/members/${member.id}`, { status })
    session.applyState(res.state)
    ui.toast(status === 'disabled' ? '成员已禁用，会话已失效' : '成员已启用', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '操作失败', 'err')
  }
}

async function removeMember(member: MemberRow) {
  const ok = await ui.confirm({
    title: '移除成员',
    message: `确定移除「${member.name}」？其历史创建的页面与版本仍会保留。`,
    okText: '移除',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/members/${member.id}`)
    session.applyState(res.state)
    ui.toast('成员已移除', 'ok')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '移除失败', 'err')
  }
}

async function changeRole(member: MemberRow, event: Event) {
  const select = event.target as HTMLSelectElement
  const role = select.value
  const ok = await ui.confirm({
    title: '修改成员角色',
    message: `将「${member.name}」的角色改为「${roleLabel(role)}」。角色调整立即生效，不需要重新登录。`,
    okText: '保存'
  })
  if (!ok) {
    select.value = member.role
    return
  }
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/members/${member.id}`, { role })
    session.applyState(res.state)
    ui.toast('角色已更新', 'ok')
  } catch (err) {
    select.value = member.role
    ui.toast(err instanceof Error ? err.message : '角色更新失败', 'err')
  }
}

function copyRenewLink() {
  if (inviteInfo.value) void copyText(inviteInfo.value.link)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>成员管理</h1>
        <div v-if="canManage" class="sub">{{ members.length }} 位成员 · 邀请码 7 天有效 · 禁用后立即下线</div>
      </div>
      <div v-if="canManage" class="actions">
        <button class="btn primary" type="button" @click="inviteOpen = true">
          <AppIcon name="plus" /><span>添加成员</span>
        </button>
      </div>
    </div>

    <div v-if="!canManage" class="empty-box">
      <h3>仅管理员可管理成员</h3>
      <p>当前角色：{{ roleLabel(session.me?.role || '') }}</p>
    </div>

    <template v-else>
      <table class="table">
        <thead>
          <tr>
            <th style="width: 30%">成员账号</th>
            <th>角色身份</th>
            <th>权限</th>
            <th>状态</th>
            <th>最近活跃</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="member in members" :key="member.id">
            <td>
              <div class="person">
                <span class="avatar">{{ member.name.slice(0, 1).toUpperCase() }}</span>
                <div>
                  <b>{{ member.name }} <span v-if="isSelf(member)" class="badge">你自己</span></b>
                  <div class="muted">{{ member.email }}</div>
                </div>
              </div>
            </td>
            <td>
              <span v-if="member.role === 'owner'" class="role-chip owner">所有者</span>
              <span v-else-if="isSelf(member)" class="badge">{{ roleLabel(member.role) }}</span>
              <select
                v-else
                class="role-select"
                :value="member.role"
                style="border: 1px solid #dfe5ee; border-radius: 6px; padding: 5px 7px; font-size: 11.5px; background: #fff"
                @change="changeRole(member, $event)"
              >
                <option v-for="option in ROLE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </td>
            <td style="font-size: 11px; color: #6b7787">{{ roleDesc(member.role) }}</td>
            <td><span class="badge" :class="statusClass(member)">{{ statusText(member) }}</span></td>
            <td class="muted">{{ member.lastSeenAt ? fmtRelative(member.lastSeenAt) : '—' }}</td>
            <td>
              <div class="row-actions">
                <template v-if="member.status === 'invited'">
                  <button class="btn sm" type="button" @click="copyInvite(member)">复制邀请链接</button>
                  <button class="btn sm" type="button" @click="renewInvite(member)">重新生成</button>
                  <button class="btn sm danger" type="button" @click="removeMember(member)">移除</button>
                </template>
                <template v-else>
                  <button v-if="!isSelf(member) && member.role !== 'owner'" class="btn sm" type="button" @click="resetAccess(member)">
                    重置访问码
                  </button>
                  <template v-if="!isSelf(member) && member.role !== 'owner'">
                    <button class="btn sm" type="button" @click="toggleMember(member)">
                      {{ member.status === 'disabled' ? '启用' : '禁用' }}
                    </button>
                    <button class="btn sm danger" type="button" @click="removeMember(member)">移除</button>
                  </template>
                </template>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div style="font-size: 11.5px; color: #8a94a3; line-height: 1.9; margin-top: 12px">
        角色说明：管理员负责成员、分享与项目归档，可自由切换预览/设计/开发模式；设计可新建与编辑页面；开发在预览基础上查看页面结构与样式检查；预览只读。<br />
        禁用成员会递增其 credentialVersion，已登录会话立即失效；重置访问码同理。
      </div>
    </template>

    <MemberInviteDialog :open="inviteOpen" @close="inviteOpen = false" />

    <ModalDialog :open="Boolean(inviteInfo)" title="邀请已重新生成" width="500px" @close="inviteInfo = null">
      <div v-if="inviteInfo" class="invite-box">
        邀请码：<code>{{ inviteInfo.code }}</code><br />链接：<code>{{ inviteInfo.link }}</code><br />
        <span style="color: #8a94a3">已重新计时，7 天内有效。</span>
      </div>
      <template #footer>
        <button class="btn" type="button" @click="inviteInfo = null">关闭</button>
        <button class="btn primary" type="button" @click="copyRenewLink">复制链接</button>
      </template>
    </ModalDialog>

    <ModalDialog :open="Boolean(accessCode)" title="新的访问码" width="420px" @close="accessCode = ''">
      <div class="invite-box">
        请把新访问码告知成员，旧访问码已失效。
        <div style="margin-top: 8px; font-size: 22px; letter-spacing: 4px; color: #185fa5; font-weight: 600">{{ accessCode }}</div>
      </div>
      <template #footer>
        <button class="btn primary" type="button" @click="copyText(accessCode)">复制</button>
      </template>
    </ModalDialog>
  </div>
</template>
