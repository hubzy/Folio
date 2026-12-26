/**
 * 请求级团队上下文
 *
 * 单进程同时服务多个团队时，内存库与数据目录必须按请求隔离。
 * 这里用 AsyncLocalStorage 承载「当前请求对应的团队」，store.mjs 通过
 * currentTeam() 取该团队的 db 与数据目录，避免全局单例被并发请求串改。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';

const storage = new AsyncLocalStorage();

/** 当前请求所属团队；未登录 / 未绑定团队时为 null */
export function currentTeam() {
  return storage.getStore() || null;
}

/** 在指定团队上下文中执行函数（异步链路内一直有效） */
export function runWithTeam(team, fn) {
  return storage.run(team, fn);
}

/** 当前团队的数据目录（<位置>/<团队名>.AssetHub） */
export function teamDataDir() {
  return currentTeam()?.dir || '';
}

/** 当前团队目录下的子路径；没有上下文时返回空字符串 */
export function teamPath(...parts) {
  const dir = teamDataDir();
  return dir ? path.join(dir, ...parts) : '';
}
