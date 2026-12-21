#!/usr/bin/env node
// 完整请求链路 smoke：在 Miniflare 里跑一遍 登录 -> 配置 -> 快速订阅 -> /sub -> 日志 -> 伪装页，
// 打印每步耗时。仅用于本地参考，不代表 CF 生产延迟。
import { pathToFileURL } from 'node:url';
import { 创建测试环境, 登录, 测试地址, 加密秘钥, 默认UA } from '../test/helpers.mjs';

export async function 运行Smoke() {
	const 环境 = await 创建测试环境();
	const 记录 = [];

	async function 计时(名称, fn) {
		const 开始 = performance.now();
		const 结果 = await fn();
		记录.push({ 名称, 状态: 结果?.status ?? 结果?.响应?.status ?? '-', 耗时: performance.now() - 开始 });
		return 结果;
	}

	try {
		// 1. 冷启动 + 未登录跳转
		await 计时('GET /admin 未登录(冷启动)', () => 环境.mf.dispatchFetch(`${测试地址}/admin`, { redirect: 'manual' }));

		// 2. 登录
		const 登录结果 = await 计时('POST /login 正确密码', () => 登录(环境.mf));
		const cookie = 登录结果.cookie;

		// 3. 读取并调整配置（本地固定 IP 列表，避免抓 CIDR）
		const 配置响应 = await 计时('GET /admin/config.json', () => 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': 默认UA } }));
		const 配置 = await 配置响应.json();
		配置.优选订阅生成.local = true;
		配置.优选订阅生成.本地IP库.随机IP = false;
		await 环境.KV.put('config.json', JSON.stringify(配置));
		await 环境.KV.put('ADD.txt', '104.16.0.1:443#smoke');

		// 4. 快速订阅跳转
		const 跳转 = await 计时('GET /KEY 快速订阅', () => 环境.mf.dispatchFetch(`${测试地址}/${加密秘钥}`, { redirect: 'manual' }));
		const 订阅地址 = new URL(跳转.headers.get('location'), 测试地址);

		// 5. 订阅生成
		const 订阅 = await 计时('GET /sub 生成订阅', () => 环境.mf.dispatchFetch(订阅地址.href, { headers: { 'user-agent': 默认UA } }));
		await 订阅.text();

		// 6. 等日志写入后读取
		await new Promise(继续 => setTimeout(继续, 100));
		await 计时('GET /admin/log.json', () => 环境.mf.dispatchFetch(`${测试地址}/admin/log.json`, { headers: { cookie, 'user-agent': 默认UA } }));

		// 7. 默认伪装页
		await 计时('GET / 伪装页', () => 环境.mf.dispatchFetch(`${测试地址}/`, { headers: { 'x-real-ip': '203.0.113.9' } }));
	} finally {
		await 环境.mf.dispose();
	}

	return { 记录, 总耗时: 记录.reduce((合计, 项) => 合计 + 项.耗时, 0) };
}

export function 打印Smoke结果({ 记录, 总耗时 }) {
	console.log(`\nMiniflare 请求链路 smoke (${new Date().toISOString()})`);
	console.log(`node: ${process.version}, miniflare: 4.20260730.0`);
	for (const 项 of 记录) console.log(`- ${项.名称}: ${项.状态}, ${项.耗时.toFixed(1)}ms`);
	console.log(`- 合计: ${总耗时.toFixed(1)}ms`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	打印Smoke结果(await 运行Smoke());
}
