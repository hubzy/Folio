<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { productWorkflowApi } from '@/api/resources'
import type { ProductWorkflowSetupResponse } from '@/api/types'
import AppIcon from '@/components/base/AppIcon.vue'

const setup = ref<ProductWorkflowSetupResponse | null>(null)
const copied = ref('')
const installing = ref(false)
const installMessage = ref('')

async function copyPath(value: string, key: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    window.setTimeout(() => { if (copied.value === key) copied.value = '' }, 1800)
  } catch {
    copied.value = ''
  }
}

async function installFolioSkill() {
  if (installing.value) return
  installing.value = true
  installMessage.value = ''
  try {
    const result = await productWorkflowApi.installSkill('both')
    if (setup.value) setup.value.installedAgents = { alma: true, codex: true }
    const updated = result.results.reduce((total, item) => total + item.updatedFiles, 0)
    const backups = result.results.reduce((total, item) => total + item.backupFiles.length, 0)
    installMessage.value = `已安装 Folio Skill${updated ? `，更新 ${updated} 个文件` : ''}${backups ? `，旧文件备份 ${backups} 份` : ''}。刷新 Agent 的 Skill 列表即可使用。`
  } catch (error) {
    installMessage.value = error instanceof Error ? error.message : '安装失败，请检查本机应用权限。'
  } finally {
    installing.value = false
  }
}

onMounted(async () => {
  try {
    setup.value = await productWorkflowApi.setup()
  } catch {
    // Intro content remains useful if the local Skill setup endpoint is unavailable.
  }
})
</script>

<template>
  <div class="home-page">
    <section class="home-hero">
      <div class="hero-copy">
        <span class="eyebrow">FOLIO · PRODUCT WORKSPACE</span>
        <h1>把产品想法，<br />一步步变成可评审的原型。</h1>
        <p class="hero-lede">需求、项目与原型，一处管理。让 Agent 帮你拆解需求，让 Folio 收好每个项目的过程和产物。</p>
        <div class="hero-actions">
          <router-link class="home-primary" to="/all">进入所有项目 <AppIcon name="arrow-left" /></router-link>
          <span>Alma <code>/folio</code> · Codex <code>$folio</code></span>
        </div>
      </div>
      <div class="hero-visual" aria-label="产品工作流程示意">
        <div class="visual-top"><span class="visual-dot"></span><span>PRODUCT FLOW</span><span class="visual-count">01 — 03</span></div>
        <div class="flow-step active"><span class="step-number">01</span><div><b>需求拆解</b><small>目标 · 场景 · 验收标准</small></div><span class="step-check">✓</span></div>
        <div class="flow-connector"></div>
        <div class="flow-step"><span class="step-number">02</span><div><b>原型评审</b><small>围绕需求验证页面、流程和关键状态</small></div><span class="step-arrow">→</span></div>
        <div class="flow-connector"></div>
        <div class="flow-step"><span class="step-number">03</span><div><b>原型交付</b><small>文档与页面归档到项目</small></div><span class="step-arrow">→</span></div>
        <div class="visual-foot"><span>IDEA</span><i></i><span>REQUIREMENTS</span><i></i><span>PROTOTYPE</span></div>
      </div>
    </section>

    <section class="home-section">
      <div class="section-heading"><span class="eyebrow">A CLEARER PRODUCT PROCESS</span><h2>从想法到原型，每一步都看得见</h2></div>
      <div class="feature-grid">
        <article class="feature-card"><span class="feature-icon"><AppIcon name="file" /></span><h3>需求更清楚</h3><p>把背景、用户场景、业务规则和验收标准整理成团队能评审的需求。</p></article>
        <article class="feature-card"><span class="feature-icon"><AppIcon name="layout" /></span><h3>原型按阶段推进</h3><p>先确认页面结构和交互流程，再继续细化视觉，减少需求和设计返工。</p></article>
        <article class="feature-card"><span class="feature-icon"><AppIcon name="grid" /></span><h3>项目产物有归处</h3><p>每个项目独立保存需求、决策和原型，在 Folio 中统一浏览和管理。</p></article>
      </div>
    </section>

    <section class="home-bottom">
      <article class="skill-card">
        <div class="skill-card-head">
          <div><span class="eyebrow">YOUR AGENT, CONNECTED</span><h2>在 Agent 里调用 Folio</h2></div>
          <span v-if="setup" class="binding-pill" :class="{ ready: setup.bindingReady }"><i></i>{{ setup.bindingReady ? '项目目录已绑定' : '等待项目目录绑定' }}</span>
        </div>
        <p>一键安装 Folio Skill。在 Alma 输入 <code>/folio</code>，在 Codex 输入 <code>$folio</code>；Agent 会自动创建项目并归档产物。</p>
        <div class="skill-actions">
          <button class="install-button" type="button" :disabled="installing" @click="installFolioSkill">{{ installing ? '正在安装…' : '一键安装到 Alma + Codex' }}</button>
          <span class="agent-state" v-if="setup">Alma {{ setup.installedAgents.alma ? '已安装' : '未检测到' }} · Codex {{ setup.installedAgents.codex ? '已安装' : '未检测到' }}</span>
        </div>
        <div v-if="installMessage" class="install-message" role="status">{{ installMessage }}</div>
        <div v-if="setup" class="setup-paths">
          <div><span>Skill 文件</span><code>{{ setup.skillBundlePath }}</code><button type="button" @click="copyPath(setup.skillBundlePath, 'skill')">{{ copied === 'skill' ? '已复制' : '复制' }}</button></div>
          <div v-if="setup.activeTeam"><span>Agent 绑定</span><code>{{ setup.bindingFile }}</code><button type="button" @click="copyPath(setup.bindingFile, 'binding')">{{ copied === 'binding' ? '已复制' : '复制' }}</button></div>
        </div>
      </article>
      <aside class="home-next">
        <span class="eyebrow">GET STARTED</span>
        <h2>准备好开始了吗？</h2>
        <p>先选一个项目，或者创建新项目，再和 Agent 一起推进第一份需求。</p>
        <router-link to="/all">查看项目 <AppIcon name="arrow-left" /></router-link>
      </aside>
    </section>
  </div>
</template>

<style scoped>
.home-page{max-width:1180px;margin:0 auto;padding-bottom:34px;color:#1c2932}.home-hero{display:grid;grid-template-columns:1.08fr .92fr;gap:34px;align-items:center;padding:38px 40px;border:1px solid #e3e9e8;border-radius:16px;background:linear-gradient(120deg,#fff 0%,#f6f9f7 100%);overflow:hidden}.eyebrow{display:block;font-size:10px;letter-spacing:1.5px;font-weight:700;color:#588078}.hero-copy h1{margin:14px 0 12px;font-size:clamp(30px,4vw,46px);line-height:1.24;letter-spacing:-1.3px;color:#173b43}.hero-lede{max-width:490px;margin:0;color:#65747a;font-size:14px;line-height:1.85}.hero-actions{display:flex;align-items:center;gap:18px;margin-top:24px}.home-primary,.home-next>a{display:inline-flex;align-items:center;gap:10px;text-decoration:none;border-radius:7px;background:#173d4c;color:#fff;padding:11px 15px;font-size:12px;font-weight:600}.home-primary svg,.home-next>a svg{width:15px;height:15px;transform:rotate(180deg)}.hero-actions>span{color:#82908f;font-size:11px}.hero-actions code,.skill-card code{background:#edf2ef;border-radius:4px;padding:3px 5px;color:#31534c;font-size:11px}.hero-visual{padding:18px 20px 16px;border-radius:12px;background:#173d4c;color:#fff;box-shadow:0 18px 38px #173d4c1e}.visual-top{display:flex;align-items:center;gap:8px;margin-bottom:16px;color:#b8c9c8;font-size:9px;font-weight:700;letter-spacing:1.3px}.visual-dot{width:7px;height:7px;border-radius:50%;background:#e2b86f}.visual-count{margin-left:auto;color:#8eaaa7}.flow-step{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid #ffffff20;border-radius:8px;background:#ffffff08}.flow-step.active{border-color:#a5c8bd66;background:#ffffff12}.step-number{font-size:10px;color:#e3bd7b;font-weight:700;letter-spacing:.5px}.flow-step b,.flow-step small{display:block}.flow-step b{font-size:12px;font-weight:600}.flow-step small{margin-top:4px;color:#b2c6c4;font-size:10px}.step-check,.step-arrow{margin-left:auto;color:#e3bd7b;font-size:13px}.flow-connector{height:13px;margin-left:19px;border-left:1px solid #87a39e}.visual-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:16px;color:#9bb2af;font-size:8px;letter-spacing:1px}.visual-foot i{height:1px;flex:1;background:#ffffff30}.home-section{margin-top:42px}.section-heading{margin-bottom:16px}.section-heading h2,.skill-card h2,.home-next h2{margin:7px 0 0;font-size:20px;letter-spacing:-.3px;color:#24343a}.feature-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.feature-card{min-height:150px;padding:18px;border:1px solid #e4e9e7;border-radius:10px;background:#fff}.feature-icon{display:flex;width:30px;height:30px;align-items:center;justify-content:center;border-radius:8px;background:#edf4f1;color:#42766c}.feature-icon :deep(svg){width:16px;height:16px}.feature-card h3{margin:14px 0 6px;font-size:13px}.feature-card p,.home-next p{margin:0;color:#718087;font-size:11.5px;line-height:1.75}.home-bottom{display:grid;grid-template-columns:1.45fr .75fr;gap:13px;margin-top:14px}.skill-card,.home-next{border:1px solid #e4e9e7;border-radius:10px;background:#fff;padding:20px}.skill-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}.skill-card h2,.home-next h2{font-size:17px}.binding-pill{display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border-radius:20px;background:#faf2df;color:#896c2e;font-size:10px;white-space:nowrap}.binding-pill i{width:6px;height:6px;border-radius:50%;background:#d7a94d}.binding-pill.ready{background:#eaf5ef;color:#42745c}.binding-pill.ready i{background:#55a477}.skill-card>p{margin:10px 0 13px;color:#718087;font-size:11.5px;line-height:1.7}.skill-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.install-button{border:0;border-radius:6px;background:#173d4c;color:#fff;padding:9px 12px;font-size:11px;font-weight:600;cursor:pointer}.install-button:disabled{opacity:.6;cursor:wait}.agent-state{color:#81908c;font-size:10px}.install-message{margin-top:9px;color:#387150;font-size:10px;line-height:1.5}.setup-paths{display:grid;gap:7px;margin-top:14px;padding-top:12px;border-top:1px solid #edf0ee}.setup-paths>div{display:flex;align-items:center;gap:9px;color:#87928f;font-size:9px}.setup-paths code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.setup-paths button{border:1px solid #e0e7e4;border-radius:4px;background:#fff;padding:4px 7px;color:#5c706a;font-size:9px;cursor:pointer}.home-next{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;background:#f5f8f6}.home-next p{margin:10px 0 16px}.home-next>a{padding:9px 12px;font-size:11px}@media(max-width:900px){.home-hero{grid-template-columns:1fr;padding:28px}.home-bottom{grid-template-columns:1fr 1fr}}@media(max-width:650px){.home-hero{padding:22px 18px}.hero-copy h1{font-size:32px}.hero-actions{align-items:flex-start;flex-direction:column;gap:10px}.feature-grid,.home-bottom{grid-template-columns:1fr}.feature-card{min-height:unset}.skill-card-head{flex-direction:column}}
</style>
