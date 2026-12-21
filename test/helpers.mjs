import { Miniflare } from 'miniflare';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const 项目根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 入口和兼容日期都以 wrangler.toml 为准，避免本地测试和生产运行时漂移。
const wrangler配置 = readFileSync(path.join(项目根目录, 'wrangler.toml'), 'utf8');
const 兼容日期 = /compatibility_date\s*=\s*"([^"]+)"/.exec(wrangler配置)?.[1] || '2025-11-04';
const 入口文件 = /main\s*=\s*"([^"]+)"/.exec(wrangler配置)?.[1] || '_worker.js';

export const 管理员密码 = 'test-admin-password';
export const 加密秘钥 = 'test-secret-key';
export const 默认UA = 'Mozilla/5.0 (test-agent)';
export const 测试域名 = 'example.com';
export const 测试地址 = `https://${测试域名}`;
export const 优选订阅生成器UA = 'v2rayN/edgetunnel (https://github.com/cmliu/edgetunnel)';

// 出站请求一律走这个桩，测试不依赖公网，也能断言“有没有真的发出去”。
export function 默认外部响应(request) {
	const url = new URL(request.url);
	if (url.hostname === 'edt-pages.github.io') {
		if (url.pathname === '/login') return new Response('<html>login-page</html>', { headers: { 'content-type': 'text/html' } });
		if (url.pathname.startsWith('/admin')) return new Response('<html>admin-page</html>', { headers: { 'content-type': 'text/html' } });
		if (url.pathname === '/noADMIN') return new Response('no-admin-page', { status: 404, headers: { 'content-type': 'text/html' } });
		if (url.pathname === '/noKV') return new Response('no-kv-page', { status: 404, headers: { 'content-type': 'text/html' } });
		return new Response('missing-page', { status: 404, headers: { 'content-type': 'text/html' } });
	}
	if (url.hostname === 'raw.githubusercontent.com') return new Response('104.16.0.0/13\n', { headers: { 'content-type': 'text/plain' } });
	if (url.hostname === 'generator.example') {
		if (url.pathname === '/sub') {
			const 节点 = 'vless://00000000-0000-4000-8000-000000000000@1.2.3.4:443?security=tls&host=example.com#test-node';
			return new Response(btoa(节点), { headers: { 'content-type': 'text/plain' } });
		}
		return new Response('1.2.3.4\n5.6.7.8\n', { headers: { 'content-type': 'text/plain' } });
	}
	return new Response(`stub:${request.url}`, { headers: { 'content-type': 'text/plain' } });
}

export async function 创建测试环境({ bindings = {}, 外部响应, kv = true } = {}) {
	const 外部请求 = [];
	const mf = new Miniflare({
		modules: true,
		scriptPath: path.join(项目根目录, 入口文件),
		compatibilityDate: 兼容日期,
		cf: true,
		kvNamespaces: kv === false ? [] : ['KV'],
		bindings: { ADMIN: 管理员密码, KEY: 加密秘钥, ...bindings },
		outboundService: async (request) => {
			外部请求.push(request.url);
			return (外部响应 || 默认外部响应)(request);
		},
	});
	const KV = kv === false ? null : await mf.getKVNamespace('KV');
	return { mf, KV, 外部请求 };
}

export async function 登录(mf, { 密码 = 管理员密码, UA = 默认UA, 额外头 = {} } = {}) {
	const 响应 = await mf.dispatchFetch(`${测试地址}/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA, ...额外头 },
		body: `password=${encodeURIComponent(密码)}`,
	});
	const setCookie = 响应.headers.get('set-cookie') || '';
	return { 响应, setCookie, cookie: setCookie.split(';')[0] };
}

export async function 读取管理员配置(mf, cookie, UA = 默认UA) {
	const 响应 = await mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': UA } });
	if (响应.status !== 200) throw new Error(`读取配置失败: ${响应.status}`);
	return await 响应.json();
}

// 登录后把订阅配置改成“本地固定 IP 列表”，避免测试去抓 CIDR。
export async function 准备订阅(mf, KV, cookie) {
	const 配置 = await 读取管理员配置(mf, cookie);
	配置.优选订阅生成.local = true;
	配置.优选订阅生成.本地IP库.随机IP = false;
	配置.优选订阅生成.本地IP库.随机数量 = 1;
	await KV.put('config.json', JSON.stringify(配置));
	await KV.put('ADD.txt', '104.16.0.1:443#测试节点');
	return { token: 配置.优选订阅生成.TOKEN, 配置 };
}

export function 构造认证令牌({ UA = 默认UA, 密钥 = 加密秘钥, 密码 = 管理员密码, 过期时间 }) {
	const 签名 = createHmac('sha256', `${密钥}\u0000${密码}`).update(`edgetunnel-auth:v2:${过期时间}:${UA}`).digest('hex');
	return `v2.${过期时间}.${签名}`;
}

export async function 等待(条件, { 超时 = 3000, 间隔 = 25 } = {}) {
	const 截止 = Date.now() + 超时;
	while (Date.now() < 截止) {
		const 结果 = await 条件();
		if (结果) return 结果;
		await new Promise(继续 => setTimeout(继续, 间隔));
	}
	throw new Error('等待超时');
}
