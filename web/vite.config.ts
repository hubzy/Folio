import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'

// 配置由 Vite 打包后执行，import.meta.url 会指向临时目录；
// 统一以启动目录推导 web 根，避免开发服务器把 src 解析到错误位置。
const cwd = process.cwd()
const webRoot = path.basename(cwd) === 'web' ? cwd : path.resolve(cwd, 'web')
const API_TARGET = process.env.ASSET_HUB_API || 'http://127.0.0.1:5288'

export default defineConfig({
  root: webRoot,
  plugins: [vue()],
  resolve: {
    alias: { '@': path.resolve(webRoot, 'src') }
  },
  server: {
    // 监听所有网卡，允许同一局域网内其他设备通过 http://<本机IP>:5173 访问
    host: true,
    port: 5173,
    // 局域网 IP 访问时不再拦截 Host 头
    allowedHosts: true,
    proxy: {
      '/api': API_TARGET,
      '/view': API_TARGET,
      '/raw': API_TARGET,
      // 分享路由用正则限定 /s/，避免把 /src/** 源码请求误代理到后端；
      // 开发模式下分享外壳 /s/:token 交给 Vite 返回源码入口，仅把画布嵌入 /s/:token/:pageId?embed=1 代理给后端
      '^/s/': {
        target: API_TARGET,
        bypass(req) {
          if (req.url && !/[?&]embed=1(&|$)/.test(req.url)) return '/index.html'
        }
      }
    }
  },
  build: {
    outDir: path.resolve(webRoot, 'dist'),
    emptyOutDir: true
  }
})
