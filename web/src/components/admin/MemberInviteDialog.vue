<script setup lang="ts">
import { ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import { copyText } from '@/components/admin/clipboard'
import { roleLabel } from '@/components/admin/format'
import type { StatePayload } from '@/api/types'

interface InviteResponse {
  ok: true
  member: { name: string; role: string }
  inviteCode: string
  joinPath: string
  state: StatePayload
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'created'): void }>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const name = ref('')
const email = ref('')
const role = ref('design')
const busy = ref(false)
const result = ref<{ name: string; role: string; code: string; link: string } | null>(null)

watch(
  () => props.open,
  open => {
    if (!open) return
    name.value = ''
    email.value = ''
    role.value = workspace.data?.workspace?.defaultInviteRole || 'design'
    busy.value = false
    result.value = null
  },
  { immediate: true }
)

async function submit() {
  if (!email.value.includes('@')) {
    ui.toast('请填写有效邮箱', 'err')
    return
  }
  busy.value = true
  try {
    const res = await api.post<InviteResponse>('/api/members', {
      name: name.value.trim(),
      email: email.value.trim(),
      role: role.value
    })
    session.applyState(res.state)
    result.value = {
      name: res.member.name,
      role: roleLabel(res.member.role),
      code: res.inviteCode,
      link: location.origin + res.joinPath
    }
    ui.toast('邀请链接已生成', 'ok')
    emit('created')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '邀请失败', 'err')
  } finally {
    busy.value = false
  }
}

function copyLink() {
  if (result.value) void copyText(result.value.link)
}
</script>

<template>
  <ModalDialog :open="open" :title="result ? '邀请链接已生成' : '添加成员'" width="500px" @close="emit('close')">
    <template v-if="!result">
      <div class="form-row">
        <div class="field">
          <label>显示名</label>
          <input v-model="name" placeholder="如：林倩" />
        </div>
        <div class="field">
          <label>邮箱</label>
          <input v-model="email" placeholder="name@company.com" @keyup.enter="submit" />
        </div>
      </div>
      <div class="field">
        <label>角色</label>
        <select v-model="role">
          <option value="design">设计 · 可新建/编辑页面与版本</option>
          <option value="dev">开发 · 只读 + 页面结构与样式检查</option>
          <option value="preview">预览 · 只读</option>
          <option value="admin">管理员 · 管理成员/分享/归档，可切换模式</option>
        </select>
        <div class="help">生成邀请链接后，对方打开链接填写显示名、邮箱与自己的访问码即可加入，7 天内有效。</div>
      </div>
    </template>
    <div v-else class="invite-box">
      成员：{{ result.name }} · {{ result.role }}<br />
      邀请码：<code>{{ result.code }}</code><br />
      链接：<code>{{ result.link }}</code><br />
      <span style="color: #8a94a3">7 天内有效，激活后邀请码作废。</span>
    </div>
    <template #footer>
      <template v-if="result">
        <button class="btn" type="button" @click="emit('close')">关闭</button>
        <button class="btn primary" type="button" @click="copyLink">复制链接</button>
      </template>
      <template v-else>
        <button class="btn" type="button" @click="emit('close')">取消</button>
        <button class="btn primary" type="button" :disabled="busy" @click="submit">生成邀请链接</button>
      </template>
    </template>
  </ModalDialog>
</template>
