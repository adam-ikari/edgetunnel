import { registerHooks } from 'node:module';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Node 里没有 cloudflare:sockets，只有模块解析需要桩；纯函数单元测试不会真的连接。
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === 'cloudflare:sockets') {
			return { url: 'data:text/javascript,' + encodeURIComponent('export function connect() { throw new Error("cloudflare:sockets 在单元测试中不可用"); }'), shortCircuit: true };
		}
		return nextResolve(specifier, context);
	},
});

const 项目根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 入口文件 = /main\s*=\s*"([^"]+)"/.exec(readFileSync(path.join(项目根目录, 'wrangler.toml'), 'utf8'))?.[1] || '_worker.js';
const worker = await import(path.join(项目根目录, 入口文件));

const UA = 'Mozilla/5.0 (unit-test)', KEY = 'unit-key', PASS = 'unit-password';

test('恒定时间比较覆盖相等、不等与长度差异', async () => {
	assert.equal(await worker.恒定时间比较('abc', 'abc'), true);
	assert.equal(await worker.恒定时间比较('abc', 'abd'), false);
	assert.equal(await worker.恒定时间比较('', ''), true);
	assert.equal(await worker.恒定时间比较(undefined, ''), true);
	assert.equal(await worker.恒定时间比较('短', '更长的字符串'), false);
});

test('认证令牌：绑定 UA、可过期、篡改即失效', async () => {
	const 令牌 = await worker.生成认证令牌(UA, KEY, PASS);
	assert.match(令牌, /^v2\.\d+\.[0-9a-f]{64}$/);
	assert.equal(await worker.验证认证令牌(令牌, UA, KEY, PASS), true);
	assert.equal(await worker.验证认证令牌(令牌, '另一个UA', KEY, PASS), false);
	assert.equal(await worker.验证认证令牌(令牌, UA, KEY, '错误密码'), false);

	const [, 过期时间, 签名] = 令牌.split('.');
	assert.equal(await worker.验证认证令牌(`v2.${Number(过期时间) + 60}.${签名}`, UA, KEY, PASS), false, '改过期时间应失效');

	const 过去 = Math.floor(Date.now() / 1000) - 10;
	const 过期签名 = createHmac('sha256', `${KEY}\u0000${PASS}`).update(`edgetunnel-auth:v2:${过去}:${UA}`).digest('hex');
	assert.equal(await worker.验证认证令牌(`v2.${过去}.${过期签名}`, UA, KEY, PASS), false, '签名正确但已过期也要拒绝');
	assert.equal(await worker.验证认证令牌('旧版md5值', UA, KEY, PASS), false);
});

test('读取认证 Cookie', () => {
	const request = new Request('https://example.com/', { headers: { cookie: 'a=1; auth=v2.123.abc; b=2' } });
	assert.equal(worker.读取认证Cookie(request), 'v2.123.abc');
	assert.equal(worker.读取认证Cookie(new Request('https://example.com/')), '');
});

test('外链校验阻断 SSRF', () => {
	for (const 值 of [
		'http://127.0.0.1/', 'http://10.0.0.1/', 'http://172.16.0.1/', 'http://192.168.1.1/',
		'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://localhost:8080/',
		'http://metadata.google.internal/', 'file:///etc/passwd', 'ftp://example.com/',
		'http://user:pass@example.com/',
	]) assert.equal(worker.校验外链URL(值), null, 值);
	for (const 值 of ['https://example.com/sub', 'http://1.1.1.1:8080/x']) assert.ok(worker.校验外链URL(值), 值);
});

test('私有主机名判定', () => {
	assert.equal(worker.是私有主机名('localhost'), true);
	assert.equal(worker.是私有主机名('100.64.0.1'), true);
	assert.equal(worker.是私有主机名('::ffff:127.0.0.1'), true);
	assert.equal(worker.是私有主机名('fd12::1'), true);
	assert.equal(worker.是私有主机名('fe80::1'), true);
	assert.equal(worker.是私有主机名('8.8.8.8'), false);
	assert.equal(worker.是私有主机名('172.32.0.1'), false);
	assert.equal(worker.是私有主机名('2001:db8::1'), false);
	assert.equal(worker.是私有主机名('intranet'), true);
	assert.equal(worker.是私有主机名('example.com'), false);
});

test('目标地址校验阻断 CRLF 与非法端口', () => {
	assert.doesNotThrow(() => worker.校验目标地址('example.com', 443));
	assert.doesNotThrow(() => worker.校验目标地址('2001:db8::1', 80));
	assert.throws(() => worker.校验目标地址('evil\r\nX-Injected: 1', 443));
	assert.throws(() => worker.校验目标地址('example.com', 0));
	assert.throws(() => worker.校验目标地址('example.com', 70000));
	assert.throws(() => worker.校验目标地址('', 443));
});

test('反代地址校验只放行 host[:port]', () => {
	assert.equal(worker.校验反代地址('proxyip.example.com:443'), 'proxyip.example.com:443');
	assert.equal(worker.校验反代地址('1.2.3.4'), '1.2.3.4');
	assert.equal(worker.校验反代地址('[2001:db8::1]:443'), '[2001:db8::1]:443');
	assert.equal(worker.校验反代地址('1.2.3.4\n5.6.7.8'), null);
	assert.equal(worker.校验反代地址('http://evil.example'), null);
	assert.equal(worker.校验反代地址('user:pass@host'), null);
	assert.equal(worker.校验反代地址('%0a注入'), null);
});

test('HTML 转义', () => {
	assert.equal(worker.HTML转义('<img src=x onerror="a(\'b\')">&'), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
});

test('日志 URL 脱敏：token 与代理口令都不落原文', () => {
	const 订阅 = worker.脱敏URL('https://example.com/sub?token=abcdef123456&x=1');
	assert.ok(!订阅.includes('abcdef123456'));
	assert.ok(订阅.includes('*'));

	const 路径代理 = worker.脱敏URL('https://example.com/socks5=user:pass@1.2.3.4:1080');
	assert.ok(!路径代理.includes('user:pass'));

	const 查询代理 = worker.脱敏URL('https://example.com/?socks5=' + encodeURIComponent('socks5://user:pass@1.2.3.4:1080'));
	assert.ok(!查询代理.includes('user:pass'));
});
