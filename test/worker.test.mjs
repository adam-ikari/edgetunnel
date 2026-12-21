import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	创建测试环境, 登录, 读取管理员配置, 准备订阅, 等待, 构造认证令牌,
	默认UA, 测试地址, 优选订阅生成器UA, 默认外部响应, 加密秘钥,
} from './helpers.mjs';

function 取Cookie(响应) {
	const setCookie = 响应.headers.getSetCookie?.()[0] || 响应.headers.get('set-cookie') || '';
	return setCookie;
}

test('管理页鉴权：未登录跳转、错误密码拒绝、Cookie 加固、篡改/过期/旧格式均拒绝', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());

	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.equal(响应.headers.get('location'), '/login');

	const 错误登录 = await 登录(环境.mf, { 密码: 'wrong-password' });
	assert.equal(错误登录.响应.status, 200);
	assert.equal(取Cookie(错误登录.响应), '');
	assert.match(await 错误登录.响应.text(), /login-page/);

	const 正确登录 = await 登录(环境.mf);
	assert.equal(正确登录.响应.status, 200);
	assert.deepEqual(await 正确登录.响应.json(), { success: true });
	const 完整Cookie = 取Cookie(正确登录.响应);
	assert.match(完整Cookie, /HttpOnly/);
	assert.match(完整Cookie, /Secure/);
	assert.match(完整Cookie, /SameSite=Lax/);
	const cookie = 完整Cookie.split(';')[0];

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie, 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.match(await 响应.text(), /admin-page/);

	const 篡改 = cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0');
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: 篡改, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302);

	const 过去 = Math.floor(Date.now() / 1000) - 10;
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: `auth=${构造认证令牌({ 过期时间: 过去 })}`, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302, '签名正确但过期也必须拒绝');

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: 'auth=deadbeef', 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302, '旧版 MD5 Cookie 必须拒绝');

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie, 'user-agent': 'Another-Agent/1.0' }, redirect: 'manual' });
	assert.equal(响应.status, 302, 'Cookie 与 UA 绑定');
});

test('订阅 /sub：无 token 与错误 token 不泄露，正确 token 正常生成', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	for (const 查询 of ['', '?token=wrong-token']) {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub${查询}`, { headers: { 'user-agent': 默认UA } });
		assert.equal(响应.status, 200);
		const 文本 = await 响应.text();
		assert.ok(!文本.includes('104.16.0.1'), '未授权不得返回订阅节点');
		assert.match(文本, /Welcome to nginx/);
	}

	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.match(响应.headers.get('content-type') || '', /text\/plain/);
	assert.ok((await 响应.text()).includes('104.16.0.1:443'), '应包含 KV 中配置的优选 IP');
});

test('优选订阅生成器：内网地址被拦截，公网地址正常请求', async (t) => {
	const 环境 = await 创建测试环境({ bindings: { BEST_SUB: 'true' } });
	t.after(() => 环境.mf.dispose());
	const 基础 = `${测试地址}/sub?host=example.com&uuid=00000000-0000-4000-8000-000000000000&sub=`;
	const 头 = { 'user-agent': 优选订阅生成器UA };

	let 响应 = await 环境.mf.dispatchFetch(基础 + encodeURIComponent('http://127.0.0.1:9999/secret'), { headers: 头 });
	assert.equal(响应.status, 200);
	const 文本 = atob(await 响应.text());
	assert.ok(!环境.外部请求.some(地址 => 地址.includes('127.0.0.1')), '不得请求内网地址');
	assert.ok(文本.includes('127.0.0.1:1234'), '应返回占位错误节点');

	响应 = await 环境.mf.dispatchFetch(基础 + encodeURIComponent('https://generator.example'), { headers: 头 });
	assert.equal(响应.status, 200);
	assert.ok(环境.外部请求.some(地址 => 地址.startsWith('https://generator.example/sub?')), '应请求公网生成器');
	assert.ok(atob(await 响应.text()).includes('1.2.3.4:443'), '应合并生成器返回的节点');
});

test('管理接口 /admin/getADDAPI 拒绝内网与非法协议', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA };

	for (const 目标 of ['http://127.0.0.1:9999/', 'http://169.254.169.254/latest/meta-data/', 'file:///etc/passwd']) {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/getADDAPI?url=${encodeURIComponent(目标)}`, { headers: 头 });
		assert.equal(响应.status, 400, 目标);
	}
	assert.ok(!环境.外部请求.some(地址 => 地址.includes('127.0.0.1') || 地址.includes('169.254')));

	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/getADDAPI?url=${encodeURIComponent('https://generator.example/')}`, { headers: 头 });
	assert.equal(响应.status, 200);
	const 数据 = await 响应.json();
	assert.equal(数据.success, true);
	assert.ok(数据.data.includes('1.2.3.4:443'));
});

test('1101 伪装页对 Host 与客户端 IP 做 HTML 转义', async (t) => {
	const 环境 = await 创建测试环境({ bindings: { URL: '1101' } });
	t.after(() => 环境.mf.dispose());
	const 载荷 = '<img src=x onerror=alert(1)>';
	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/`, { headers: { 'x-real-ip': 载荷 } });
	assert.equal(响应.status, 200);
	const 文本 = await 响应.text();
	assert.ok(!文本.includes(载荷), '不得原样输出攻击载荷');
	assert.ok(文本.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('管理配置保存：不完整拒绝、完整写入 KV、ADD.txt 保存', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA, 'content-type': 'application/json' };
	const 配置 = await 读取管理员配置(环境.mf, cookie);

	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { method: 'POST', headers: 头, body: JSON.stringify({ UUID: 配置.UUID }) });
	assert.equal(响应.status, 400);
	assert.match((await 响应.json()).error, /配置不完整/);

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { method: 'POST', headers: 头, body: JSON.stringify({ ...配置, PATH: '/new-path' }) });
	assert.equal(响应.status, 200);
	assert.equal((await 响应.json()).success, true);
	assert.equal(JSON.parse(await 环境.KV.get('config.json')).PATH, '/new-path');

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/ADD.txt`, { method: 'POST', headers: { cookie, 'user-agent': 默认UA }, body: '1.1.1.1:443#x' });
	assert.equal(响应.status, 200);
	assert.equal(await 环境.KV.get('ADD.txt'), '1.1.1.1:443#x');

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/nope`, { method: 'POST', headers: 头, body: '{}' });
	assert.equal(响应.status, 404);
});

test('订阅转换失败不泄露后端错误详情', async (t) => {
	const 环境 = await 创建测试环境({
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'converter.example') return new Response('backend secret boom', { status: 500 });
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 配置 = await 读取管理员配置(环境.mf, cookie);
	配置.订阅转换配置.SUBAPI = 'https://converter.example';
	await 环境.KV.put('config.json', JSON.stringify(配置));

	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${配置.优选订阅生成.TOKEN}&target=clash`, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 500);
	const 文本 = await 响应.text();
	assert.ok(!文本.includes('boom'), '不得回显后端错误详情');
	assert.ok(!文本.includes(配置.优选订阅生成.TOKEN), '不得回显订阅 token');
});

test('快速订阅：/KEY 跳转到带 token 的 /sub，错误 KEY 回落伪装页', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/${加密秘钥}`, { redirect: 'manual' });
	assert.equal(响应.status, 302);
	const 位置 = new URL(响应.headers.get('location'), 测试地址);
	assert.equal(位置.pathname, '/sub');
	assert.equal(位置.searchParams.get('token'), token);

	响应 = await 环境.mf.dispatchFetch(`${测试地址}/wrong-key`, { redirect: 'manual' });
	assert.match(await 响应.text(), /Welcome to nginx/);
});

test('订阅路径边界输入：空 sub、非法协议、超长/非 ASCII token', async (t) => {
	const 环境 = await 创建测试环境({ bindings: { BEST_SUB: 'true' } });
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	// 空 sub：以前会在 null.replace 处抛错，现在应正常返回错误节点
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=`, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.ok((await 响应.text()).length > 0);

	// 非 http(s) 目标一律不发起请求
	for (const 目标 of ['javascript:alert(1)', 'file:///etc/passwd', 'https://user:pass@127.0.0.1/']) {
		响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=${encodeURIComponent(目标)}`, { headers: { 'user-agent': 默认UA } });
		assert.equal(响应.status, 200, 目标);
	}
	assert.ok(!环境.外部请求.some(地址 => 地址.includes('127.0.0.1') || 地址.startsWith('file:') || 地址.startsWith('javascript:') || 地址.startsWith('https://file')));

	// 超长与非 ASCII token 均拒绝
	for (const 错误token of ['a'.repeat(10000), '%E4%BB%A4%E7%89%8C']) {
		const 拒绝响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${错误token}`, { headers: { 'user-agent': 默认UA } });
		assert.equal(拒绝响应.status, 200);
		assert.match(await 拒绝响应.text(), /Welcome to nginx/);
	}
});

test('订阅鉴权拒绝：空 token 与 BEST_SUB 关闭时的生成器 UA 伪造', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	await 准备订阅(环境.mf, 环境.KV, cookie);

	for (const 查询 of ['?token=', '?host=example.com&uuid=00000000-0000-4000-8000-000000000000']) {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub${查询}`, { headers: { 'user-agent': 优选订阅生成器UA } });
		assert.equal(响应.status, 200, 查询);
		const 文本 = await 响应.text();
		assert.ok(!文本.includes('104.16.0.1'), `不应返回订阅内容: ${查询}`);
		assert.match(文本, /Welcome to nginx/, 查询);
	}
});

test('缺少 ADMIN 或 KV 时返回静态提示页', async (t) => {
	const 无ADMIN = await 创建测试环境({ bindings: { ADMIN: '', KEY: '' } });
	t.after(() => 无ADMIN.mf.dispose());
	let 响应 = await 无ADMIN.mf.dispatchFetch(`${测试地址}/admin`);
	assert.equal(响应.status, 404);
	assert.match(await 响应.text(), /no-admin-page/);

	const 无KV = await 创建测试环境({ kv: false });
	t.after(() => 无KV.mf.dispose());
	响应 = await 无KV.mf.dispatchFetch(`${测试地址}/admin`);
	assert.equal(响应.status, 404);
	assert.match(await 响应.text(), /no-kv-page/);
});

test('KV 缺失但设置了 UUID：伪装页与 /version 正常运行', async (t) => {
	const UUID = '90cd4a77-141a-43c9-991b-08263cfe9c10';
	const 环境 = await 创建测试环境({ kv: false, bindings: { UUID } });
	t.after(() => 环境.mf.dispose());

	for (const 路径 of ['/', '/admin', '/sub?token=whatever']) {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}${路径}`);
		assert.equal(响应.status, 200, 路径);
		assert.match(await 响应.text(), /Welcome to nginx/, 路径);
	}

	const 版本响应 = await 环境.mf.dispatchFetch(`${测试地址}/version?uuid=${UUID}`);
	assert.equal(版本响应.status, 200);
	assert.ok((await 版本响应.json()).Version > 0);
});

test('管理页 CSRF：跨站 Origin / Sec-Fetch-Site 被拒绝', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA, 'content-type': 'application/json' };
	const 配置 = await 读取管理员配置(环境.mf, cookie);

	// 同源 POST 正常
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { method: 'POST', headers: { ...头, origin: 测试地址 }, body: JSON.stringify(配置) });
	assert.equal(响应.status, 200);

	// 跨站 Origin 的 POST 被拒绝，KV 不变
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { method: 'POST', headers: { ...头, origin: 'https://evil.example' }, body: JSON.stringify({ ...配置, PATH: '/hacked' }) });
	assert.equal(响应.status, 403);
	assert.notEqual(JSON.parse(await 环境.KV.get('config.json')).PATH, '/hacked');

	// 跨站 GET（如 <img src=/admin/init>）也被拒绝
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/init`, { headers: { cookie, 'user-agent': 默认UA, 'sec-fetch-site': 'cross-site' } });
	assert.equal(响应.status, 403);
});

test('会话过期：过期令牌拒绝，未过期令牌可访问', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const 当前 = Math.floor(Date.now() / 1000);

	// 签名正确但已过期 1 秒
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: `auth=${构造认证令牌({ 过期时间: 当前 - 1 })}`, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.equal(响应.headers.get('location'), '/login');

	// 签名正确且仍有效
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: `auth=${构造认证令牌({ 过期时间: 当前 + 60 })}`, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 200);
	assert.match(await 响应.text(), /admin-page/);

	// 登录下发的 Cookie 有效期
	const 登录结果 = await 登录(环境.mf);
	assert.match(登录结果.setCookie, /Max-Age=86400/);
});

test('订阅路径超大请求头：不崩溃、日志截断并转义', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	const 超长UA = 'Mozilla/5.0 <script>alert(1)</script> ' + 'A'.repeat(8 * 1024);
	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': 超长UA } });
	assert.equal(响应.status, 200);
	assert.ok((await 响应.text()).includes('104.16.0.1:443'), '超大 header 不应影响订阅生成');

	const 日志 = JSON.parse(await 等待(async () => await 环境.KV.get('log.json')));
	const 条目 = 日志.find(项 => 项.TYPE === 'Get_SUB');
	assert.ok(条目, '应写入订阅日志');
	assert.ok(条目.UA.length <= 512 * 5, `UA 应有界（先截断 512 再转义，最坏 5 倍膨胀），实际 ${条目.UA.length}`);
	assert.ok(!条目.UA.includes('<script>'), 'UA 不得保留原始脚本标签');
	assert.ok(条目.UA.includes('&lt;script&gt;'), 'UA 应被 HTML 转义');

	// 超大 Cookie 走鉴权分支也不应崩溃
	const 大Cookie = 'auth=' + 'x'.repeat(16 * 1024);
	const 管理响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: 大Cookie, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(管理响应.status, 302);
});

test('/sub 输出快照：固定输入固定输出', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	// 固定 ADMIN/KEY + KV 中的固定 ADD.txt；改了测试凭据或默认配置时需同步更新这里
	assert.equal(await 响应.text(), 'vless://14b49e40-4f54-497a-8966-b3bdeae00a8f@104.16.0.1:443?security=tls&type=ws&host=example.com&fp=chrome&sni=example.com&path=%2F&encryption=none#%E6%B5%8B%E8%AF%95%E8%8A%82%E7%82%B9');
});

test('/admin/init 首次初始化会重置配置并写日志', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA };

	const 原始配置 = await 读取管理员配置(环境.mf, cookie);
	await 环境.KV.put('config.json', JSON.stringify({ ...原始配置, PATH: '/custom-path' }));

	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/init`, { headers: 头 });
	assert.equal(响应.status, 200);
	const 结果 = await 响应.json();
	assert.equal(结果.init, '配置已重置为默认值');
	assert.equal(结果.PATH, '/');
	assert.equal(结果.HOST, 'example.com');
	assert.equal(结果.UUID, 原始配置.UUID);

	const 重置后 = JSON.parse(await 环境.KV.get('config.json'));
	assert.equal(重置后.PATH, '/');

	const 日志 = JSON.parse(await 等待(async () => await 环境.KV.get('log.json')));
	assert.ok(日志.some(项 => 项.TYPE === 'Init_Config'), '应记录 Init_Config 日志');
});

test('/admin/init 重复调用幂等', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA };
	const 调用初始化 = async () => {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/init`, { headers: 头 });
		assert.equal(响应.status, 200);
		return 响应.json();
	};
	const 忽略易变字段 = ({ TIME, 加载时间, ...其余 }) => 其余;

	const 第一次 = await 调用初始化();
	const 日志一 = JSON.parse(await 等待(async () => await 环境.KV.get('log.json')));
	const 第二次 = await 调用初始化();
	await new Promise(继续 => setTimeout(继续, 150));
	const 日志二 = JSON.parse(await 环境.KV.get('log.json'));

	assert.deepEqual(忽略易变字段(第二次), 忽略易变字段(第一次), '除时间外配置应完全一致');
	assert.equal(第二次.PATH, '/');
	assert.equal(日志一.filter(项 => 项.TYPE === 'Init_Config').length, 1);
	assert.equal(日志二.filter(项 => 项.TYPE === 'Init_Config').length, 1, '重复 init 的日志应被去重');
});

test('/sub 对 HEAD 与 Range 请求的行为', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 地址 = `${测试地址}/sub?token=${token}`;

	const 普通响应 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA } });
	const 完整内容 = await 普通响应.text();
	assert.equal(普通响应.status, 200);

	// Range 被忽略：仍是完整 200，不返回 206
	const 范围响应 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA, range: 'bytes=0-9' } });
	assert.equal(范围响应.status, 200);
	assert.equal(范围响应.headers.get('content-range'), null);
	assert.equal(await 范围响应.text(), 完整内容);

	// HEAD：无响应体，头部与 GET 一致
	const HEAD响应 = await 环境.mf.dispatchFetch(地址, { method: 'HEAD', headers: { 'user-agent': 默认UA } });
	assert.equal(HEAD响应.status, 200);
	assert.equal(await HEAD响应.text(), '');
	assert.equal(HEAD响应.headers.get('content-type'), 普通响应.headers.get('content-type'));
	// Subscription-Userinfo 里的用量按当前时间变化，只校验格式
	assert.match(HEAD响应.headers.get('subscription-userinfo') || '', /^upload=\d+; download=\d+; total=\d+; expire=\d+$/);
});

test('管理路径边界：编码穿越与超长 key 不会越界', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA };

	// 编码后的 ../ 仍按 admin 前缀处理，只会请求 Pages 的 /admin，不会跑到别处
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/%2e%2e%2f%2e%2e%2fetc%2fpasswd`, { headers: 头 });
	assert.equal(响应.status, 200);
	assert.match(await 响应.text(), /admin-page/);
	const Pages请求 = 环境.外部请求.filter(地址 => 地址.startsWith('https://edt-pages.github.io/'));
	assert.ok(Pages请求.length > 0);
	for (const 地址 of Pages请求) assert.ok(地址.startsWith('https://edt-pages.github.io/admin'), 地址);

	// 超长 key 不崩溃
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/${'a'.repeat(8192)}`, { headers: 头 });
	assert.equal(响应.status, 200);
	assert.match(await 响应.text(), /admin-page/);

	// 未认证时超长路径仍然先跳登录
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/${'a'.repeat(8192)}`, { redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.equal(响应.headers.get('location'), '/login');
});

test('并发订阅请求互不串数据', async (t) => {
	const 环境 = await 创建测试环境({
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'generator-a.example') return new Response(btoa('vless://00000000-0000-4000-8000-000000000000@1.1.1.1:443?security=tls&host=example.com#A'), { headers: { 'content-type': 'text/plain' } });
			if (url.hostname === 'generator-b.example') return new Response(btoa('vless://00000000-0000-4000-8000-000000000000@2.2.2.2:443?security=tls&host=example.com#B'), { headers: { 'content-type': 'text/plain' } });
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	const 请求 = (目标) => 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=${encodeURIComponent(目标)}`, { headers: { 'user-agent': 默认UA } });

	// 多轮并发，增加请求交错的机会
	for (let 轮次 = 0; 轮次 < 5; 轮次++) {
		const [A, B] = await Promise.all([请求('https://generator-a.example'), 请求('https://generator-b.example')]);
		const [文本A, 文本B] = [await A.text(), await B.text()];
		assert.ok(文本A.includes('1.1.1.1:443'), `第 ${轮次} 轮 A 应包含自己的节点`);
		assert.ok(!文本A.includes('2.2.2.2'), `第 ${轮次} 轮 A 不应串到 B 的节点`);
		assert.ok(文本B.includes('2.2.2.2:443'), `第 ${轮次} 轮 B 应包含自己的节点`);
		assert.ok(!文本B.includes('1.1.1.1'), `第 ${轮次} 轮 B 不应串到 A 的节点`);
	}
});

test('/sub 单请求超时：生成器挂起时按时返回', async (t) => {
	const 环境 = await 创建测试环境({
		bindings: { SUB_TIMEOUT: '150' },
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'slow.example') {
				return new Promise(继续 => setTimeout(() => 继续(new Response(btoa('vless://00000000-0000-4000-8000-000000000000@9.9.9.9:443?security=tls&host=example.com#slow'), { headers: { 'content-type': 'text/plain' } })), 1000));
			}
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	const 开始 = Date.now();
	const 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=${encodeURIComponent('https://slow.example')}`, { headers: { 'user-agent': 默认UA } });
	const 耗时 = Date.now() - 开始;
	const 文本 = await 响应.text();
	assert.equal(响应.status, 200);
	assert.ok(耗时 < 800, `应在超时后尽快返回，实际 ${耗时}ms`);
	assert.ok(!文本.includes('9.9.9.9'), '挂起的生成器不应返回节点');
});

test('SUB_TIMEOUT 边界：超时前返回可用，超时后丢弃', async (t) => {
	// 恰好等于超时时间是竞态（abort 与响应谁先到不确定），这里固定「明显早于」和「明显晚于」两侧。
	const 环境 = await 创建测试环境({
		bindings: { SUB_TIMEOUT: '400' },
		外部响应: (request) => {
			const url = new URL(request.url);
			const 延迟 = url.hostname === 'fast.example' ? 100 : url.hostname === 'slow.example' ? 900 : -1;
			if (延迟 < 0) return 默认外部响应(request);
			const 地址 = url.hostname === 'fast.example' ? '3.3.3.3' : '4.4.4.4';
			return new Promise(继续 => setTimeout(() => 继续(new Response(btoa(`vless://00000000-0000-4000-8000-000000000000@${地址}:443?security=tls&host=example.com#x`), { headers: { 'content-type': 'text/plain' } })), 延迟));
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 请求 = (目标) => 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=${encodeURIComponent(目标)}`, { headers: { 'user-agent': 默认UA } });

	const 快响应 = await 请求('https://fast.example');
	assert.ok((await 快响应.text()).includes('3.3.3.3:443'), '超时前返回的节点应保留');

	const 开始 = Date.now();
	const 慢响应 = await 请求('https://slow.example');
	const 慢文本 = await 慢响应.text();
	const 耗时 = Date.now() - 开始;
	assert.ok(!慢文本.includes('4.4.4.4'), '超时后返回的节点应丢弃');
	assert.ok(耗时 < 800, `应在 400ms 超时附近返回，实际 ${耗时}ms`);
});

test('KV 数据损坏时降级：非法 JSON 不影响 /sub 与 /admin', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);

	// config.json 损坏：读取时回落默认配置
	await 环境.KV.put('config.json', '{ 不是合法 JSON');
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.match(响应.headers.get('content-type') || '', /text\/plain/);
	await 响应.text();

	// log.json 损坏：下一次写日志时重置为合法数组
	await 环境.KV.put('log.json', '不是 JSON');
	await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': 默认UA } });
	const 日志 = await 等待(async () => {
		const 内容 = await 环境.KV.get('log.json');
		try { return Array.isArray(JSON.parse(内容)) ? JSON.parse(内容) : null; } catch { return null; }
	});
	assert.ok(Array.isArray(日志));

	// tg.json / cf.json 损坏：管理配置接口仍可用
	await 环境.KV.put('tg.json', '坏');
	await 环境.KV.put('cf.json', '坏');
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.ok((await 响应.json()).UUID);
});

test('/sub 生成器抛异常时降级为错误节点', async (t) => {
	const 环境 = await 创建测试环境({
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'broken.example') throw new Error('生成器爆炸');
			if (url.hostname === 'garbage.example') return new Response('这不是 base64', { headers: { 'content-type': 'text/plain' } });
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 请求 = (目标) => 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}&sub=${encodeURIComponent(目标)}`, { headers: { 'user-agent': 默认UA } });
	const 异常标记 = encodeURIComponent('优选订阅生成器异常');

	// 生成器 fetch 直接抛错
	let 响应 = await 请求('https://broken.example');
	assert.equal(响应.status, 200, '生成器异常不应把订阅打成 500');
	let 文本 = await 响应.text();
	assert.ok(文本.includes('127.0.0.1:1234'), '应返回占位错误节点');
	assert.ok(文本.includes(异常标记), '备注应说明异常');

	// 生成器返回无法解码的内容（atob 抛错）
	响应 = await 请求('https://garbage.example');
	assert.equal(响应.status, 200);
	文本 = await 响应.text();
	assert.ok(文本.includes('127.0.0.1:1234'));
	assert.ok(文本.includes(异常标记));
});

test('登录失败次数限制：连续失败后锁定，成功后清零', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const 失败登录 = (IP) => 登录(环境.mf, { 密码: 'wrong-password', 额外头: { 'cf-connecting-ip': IP } });
	const 正确登录 = (IP) => 登录(环境.mf, { 额外头: { 'cf-connecting-ip': IP } });

	// A: 5 次失败后锁定，锁定期间正确密码也被拒
	for (let 次 = 0; 次 < 5; 次++) assert.equal((await 失败登录('10.0.0.1')).响应.status, 200);
	const 锁定 = await 失败登录('10.0.0.1');
	assert.equal(锁定.响应.status, 429);
	assert.equal((await 正确登录('10.0.0.1')).响应.status, 429, '锁定期间正确密码也应拒绝');

	// B: 成功登录后计数清零（4 失败 + 成功 + 4 失败仍是 200）
	for (let 次 = 0; 次 < 4; 次++) assert.equal((await 失败登录('10.0.0.2')).响应.status, 200);
	assert.equal((await 正确登录('10.0.0.2')).响应.status, 200);
	for (let 次 = 0; 次 < 4; 次++) assert.equal((await 失败登录('10.0.0.2')).响应.status, 200, '成功登录后计数应清零');

	// C: 不同 IP 互不影响
	assert.equal((await 正确登录('10.0.0.3')).响应.status, 200);
});

test('管理会话 Cookie 篡改变体全部拒绝', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const 访问 = (令牌) => 环境.mf.dispatchFetch(`${测试地址}/admin`, { headers: { cookie: `auth=${令牌}`, 'user-agent': 默认UA }, redirect: 'manual' });
	const 当前 = Math.floor(Date.now() / 1000);
	const 有效 = 构造认证令牌({ 过期时间: 当前 + 60 });

	assert.equal((await 访问(有效)).status, 200, '有效令牌应可访问');

	const [, 过期时间, 签名] = 有效.split('.');
	const 篡改签名 = (签名[0] === '0' ? '1' : '0') + 签名.slice(1);
	const 变体 = {
		'延长过期时间': `v2.${Number(过期时间) + 60}.${签名}`,
		'修改签名': `v2.${过期时间}.${篡改签名}`,
		'错误密钥签名': 构造认证令牌({ 过期时间: 当前 + 60, 密钥: 'wrong-key' }),
		'签名多一位': `v2.${过期时间}.${签名}0`,
		'版本前缀错误': `v1.${过期时间}.${签名}`,
		'空令牌': '',
	};

	for (const [名称, 令牌] of Object.entries(变体)) {
		assert.equal((await 访问(令牌)).status, 302, 名称);
	}
});

test('登录 POST 缺字段与超长字段：按失败处理且计入锁定', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const 提交 = (body, IP = '10.1.0.1') => 环境.mf.dispatchFetch(`${测试地址}/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 默认UA, 'cf-connecting-ip': IP },
		body,
	});

	// 缺 password、空 password、JSON body、只有用户名：都按失败处理，不发 Cookie
	for (const body of ['', 'password=', '{"password":"x"}', 'username=admin']) {
		const 响应 = await 提交(body);
		assert.equal(响应.status, 200, body);
		assert.equal(响应.headers.get('set-cookie'), null, body);
	}

	// 超长字段不崩溃，也计入失败次数：4 + 1 次后第 6 次应被锁定
	assert.equal((await 提交('password=' + 'A'.repeat(100 * 1024))).status, 200);
	assert.equal((await 提交('password=' + 'A'.repeat(100 * 1024))).status, 429, '超长密码也应计入失败次数');

	// 锁定期间正确密码也被拒
	assert.equal((await 登录(环境.mf, { 额外头: { 'cf-connecting-ip': '10.1.0.1' } })).响应.status, 429);
});

test('/sub 缓存头：no-store 且不返回 ETag/304', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token, 配置 } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 地址 = `${测试地址}/sub?token=${token}`;

	const 响应 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA } });
	assert.equal(响应.status, 200);
	assert.equal(响应.headers.get('cache-control'), 'no-store');
	assert.equal(响应.headers.get('etag'), null);
	assert.equal(响应.headers.get('last-modified'), null);
	assert.equal(响应.headers.get('profile-update-interval'), String(配置.优选订阅生成.SUBUpdateTime));
	assert.equal(响应.headers.get('profile-web-page-url'), `${测试地址}/admin`);
	await 响应.text();

	// 带条件请求头也不会得到 304
	const 条件响应 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA, 'if-none-match': '"anything"' } });
	assert.equal(条件响应.status, 200);
	assert.ok((await 条件响应.text()).length > 0);
});

test('/sub 的 UA 分支与 v2ray base64 格式', async (t) => {
	const 环境 = await 创建测试环境({
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'converter.example') {
				if (url.searchParams.get('target') === 'clash') return new Response('proxies: []\nmode: rule\n', { headers: { 'content-type': 'text/yaml' } });
				return new Response('{}', { headers: { 'content-type': 'application/json' } });
			}
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token, 配置 } = await 准备订阅(环境.mf, 环境.KV, cookie);
	配置.订阅转换配置.SUBAPI = 'https://converter.example';
	await 环境.KV.put('config.json', JSON.stringify(配置));
	const 地址 = `${测试地址}/sub?token=${token}`;

	const 普通 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA } });
	const 普通文本 = await 普通.text();

	// v2rayN 这类非浏览器 UA 自动返回 base64 订阅
	const v2ray = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 'v2rayN/6.0' } });
	assert.equal(v2ray.headers.get('content-type'), 'text/plain; charset=utf-8');
	assert.equal(atob(await v2ray.text()), 普通文本);

	// Clash UA -> 转换后端 target=clash，返回 YAML
	const clash = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 'ClashX/1.0' } });
	assert.equal(clash.status, 200);
	assert.match(clash.headers.get('content-type') || '', /application\/x-yaml/);
	assert.ok(环境.外部请求.some(地址 => 地址.includes('target=clash')), '应以 target=clash 请求转换后端');

	// Sing-box UA -> 转换后端 target=singbox，返回 JSON
	const singbox = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 'sing-box 1.9' } });
	assert.equal(singbox.status, 200);
	assert.match(singbox.headers.get('content-type') || '', /application\/json/);
	assert.ok(环境.外部请求.some(地址 => 地址.includes('target=singbox')));
});

test('订阅节点过滤与内容大小边界', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 地址 = `${测试地址}/sub?token=${token}`;
	const 取订阅 = async () => {
		const 响应 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA } });
		assert.equal(响应.status, 200);
		return 响应.text();
	};

	// 非法节点被丢弃，合法节点保留
	await 环境.KV.put('ADD.txt', [
		'104.16.0.1:443#ok1',
		'坏节点 带空格',
		'not-a-host!',
		'[2606:4700::1]:443#v6',
		'example.net:8443#域名',
		'1.2.3.4#无端口',
	].join('\n'));
	let 文本 = await 取订阅();
	const 行 = 文本.trim().split('\n');
	assert.equal(行.length, 4, '只保留 4 个合法节点');
	assert.ok(文本.includes('104.16.0.1:443'));
	assert.ok(文本.includes('[2606:4700::1]:443'));
	assert.ok(文本.includes('example.net:8443'));
	assert.ok(文本.includes('1.2.3.4:443'), '无端口默认 443');
	assert.ok(!文本.includes(encodeURIComponent('坏节点 带空格')));
	assert.ok(!文本.includes('not-a-host'));

	// 大列表：200 个节点全部生成
	const 大量节点 = Array.from({ length: 200 }, (_, i) => `198.51.100.${(i % 250) + 1}:${10000 + i}#节点${i}`);
	await 环境.KV.put('ADD.txt', 大量节点.join('\n'));
	文本 = await 取订阅();
	assert.equal(文本.trim().split('\n').length, 200);
	assert.ok(文本.length > 200 * 100, `订阅内容应随节点数增长，实际 ${文本.length} 字节`);
});

test('管理 KV 写入：cf.json/tg.json 校验与敏感字段掩码', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA, 'content-type': 'application/json' };
	const 提交 = (路径, 数据) => 环境.mf.dispatchFetch(`${测试地址}/admin/${路径}`, { method: 'POST', headers: 头, body: JSON.stringify(数据) });

	// cf.json：不完整拒绝，完整写入
	let 响应 = await 提交('cf.json', {});
	assert.equal(响应.status, 400);
	响应 = await 提交('cf.json', { Email: 'a@example.com', GlobalAPIKey: 'cf-global-key-123456' });
	assert.equal(响应.status, 200);
	const cf = JSON.parse(await 环境.KV.get('cf.json'));
	assert.equal(cf.Email, 'a@example.com');
	assert.equal(cf.GlobalAPIKey, 'cf-global-key-123456');

	// tg.json：不完整拒绝，完整写入
	响应 = await 提交('tg.json', { BotToken: 'bot-token-123456' });
	assert.equal(响应.status, 400);
	响应 = await 提交('tg.json', { BotToken: 'bot-token-123456', ChatID: '12345' });
	assert.equal(响应.status, 200);
	assert.equal(JSON.parse(await 环境.KV.get('tg.json')).BotToken, 'bot-token-123456');

	// 管理配置响应里敏感字段是掩码，不回显原文
	const 配置响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': 默认UA } });
	const 配置文本 = await 配置响应.text();
	assert.ok(!配置文本.includes('cf-global-key-123456'), '不得回显 CF API Key');
	assert.ok(!配置文本.includes('bot-token-123456'), '不得回显 TG BotToken');
	assert.ok(配置文本.includes('*'), '应返回掩码');
});

test('管理接口鉴权与来源校验分支', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);

	// 未认证时，敏感管理接口都跳登录而不是返回数据
	for (const 路径 of ['/admin', '/admin/config.json', '/admin/log.json', '/admin/getADDAPI?url=https%3A%2F%2Fgenerator.example%2F']) {
		const 响应 = await 环境.mf.dispatchFetch(`${测试地址}${路径}`, { redirect: 'manual' });
		assert.equal(响应.status, 302, 路径);
		assert.equal(响应.headers.get('location'), '/login', 路径);
	}

	// 同源 GET 带 Origin 允许
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': 默认UA, origin: 测试地址 } });
	assert.equal(响应.status, 200);

	// Origin: null 与跨站 Sec-Fetch-Site 拒绝
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { headers: { cookie, 'user-agent': 默认UA, origin: 'null' } });
	assert.equal(响应.status, 403);
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/admin/getADDAPI?url=${encodeURIComponent('https://generator.example/')}`, { headers: { cookie, 'user-agent': 默认UA, 'sec-fetch-site': 'cross-site' } });
	assert.equal(响应.status, 403);
});

test('/sub 的 UA/参数组合矩阵', async (t) => {
	const 环境 = await 创建测试环境({
		外部响应: (request) => {
			const url = new URL(request.url);
			if (url.hostname === 'converter.example') {
				if (url.searchParams.get('target') === 'singbox') return new Response('{}', { headers: { 'content-type': 'application/json' } });
				return new Response('proxies: []\nmode: rule\n', { headers: { 'content-type': 'text/yaml' } });
			}
			return 默认外部响应(request);
		},
	});
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token, 配置 } = await 准备订阅(环境.mf, 环境.KV, cookie);
	配置.订阅转换配置.SUBAPI = 'https://converter.example';
	await 环境.KV.put('config.json', JSON.stringify(配置));
	const 地址 = `${测试地址}/sub?token=${token}`;

	const 组合 = [
		{ 名称: 'Mozilla 默认 mixed', 期望: null },
		{ 名称: 'Clash UA', 头: { 'user-agent': 'ClashX' }, 期望: 'clash' },
		{ 名称: 'Mihomo UA', 头: { 'user-agent': 'mihomo/1.18' }, 期望: 'clash' },
		{ 名称: 'Surge UA', 头: { 'user-agent': 'Surge/5' }, 期望: 'surge' },
		{ 名称: 'Quantumult UA', 头: { 'user-agent': 'Quantumult X' }, 期望: 'quanx' },
		{ 名称: 'Loon UA', 头: { 'user-agent': 'Loon/3' }, 期望: 'loon' },
		{ 名称: 'sing-box UA', 头: { 'user-agent': 'sing-box' }, 期望: 'singbox' },
		{ 名称: 'Clash + Surge UA（Clash 优先）', 头: { 'user-agent': 'Clash Surge' }, 期望: 'clash' },
		{ 名称: 'Mozilla + sb 参数', 查询: '&sb=1', 期望: 'singbox' },
		{ 名称: 'Mozilla + surge 参数', 查询: '&surge', 期望: 'surge' },
		{ 名称: 'Mozilla + target=quanx（target 优先）', 查询: '&target=quanx', 期望: 'quanx' },
	];

	for (const { 名称, 头 = {}, 查询 = '', 期望 } of 组合) {
		环境.外部请求.length = 0;
		const 响应 = await 环境.mf.dispatchFetch(地址 + 查询, { headers: { 'user-agent': 默认UA, ...头 } });
		assert.equal(响应.status, 200, 名称);
		await 响应.text();
		const 转换请求 = 环境.外部请求.find(地址 => 地址.startsWith('https://converter.example/sub?'));
		if (期望 === null) {
			assert.equal(转换请求, undefined, 名称);
		} else {
			assert.ok(转换请求, `${名称}: 应请求转换后端`);
			assert.equal(new URL(转换请求).searchParams.get('target'), 期望, 名称);
		}
	}
});

test('/sub 大响应与 Accept-Encoding：内容完整且不自行压缩', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const 节点数 = 2000;
	await 环境.KV.put('ADD.txt', Array.from({ length: 节点数 }, (_, i) => `198.51.100.${(i % 250) + 1}:${10000 + i}#大节点${i}`).join('\n'));

	const 地址 = `${测试地址}/sub?token=${token}`;
	const 带压缩 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA, 'accept-encoding': 'gzip, br' } });
	assert.equal(带压缩.status, 200);
	assert.equal(带压缩.headers.get('content-encoding'), null, 'worker 不应自行压缩');
	const 文本 = await 带压缩.text();
	const 行 = 文本.trim().split('\n');
	assert.equal(行.length, 节点数);
	assert.ok(行.every(行内容 => 行内容.startsWith('vless://') && 行内容.includes('@')));
	assert.ok(文本.length > 200 * 1024, `响应应超过 200KB，实际 ${文本.length} 字节`);

	// 不带 Accept-Encoding 时内容一致
	const 无压缩 = await 环境.mf.dispatchFetch(地址, { headers: { 'user-agent': 默认UA } });
	assert.equal(await 无压缩.text(), 文本);

	// base64 变体同样完整
	const b64 = await 环境.mf.dispatchFetch(地址 + '&b64=1', { headers: { 'user-agent': 默认UA } });
	assert.equal(atob(await b64.text()), 文本);
});

test('管理登出：清除 Cookie 并跳转登录页', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);

	// 登录状态下访问 /login 会跳到 /admin
	let 响应 = await 环境.mf.dispatchFetch(`${测试地址}/login`, { headers: { cookie, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.equal(响应.headers.get('location'), '/admin');

	// /logout 清除 Cookie
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/logout`, { headers: { cookie, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.equal(响应.headers.get('location'), '/login');
	const 清除 = 取Cookie(响应);
	assert.match(清除, /^auth=;/);
	assert.match(清除, /Max-Age=0/);
	assert.match(清除, /HttpOnly/);

	// 任意 UUID 形状的路径同样清除
	响应 = await 环境.mf.dispatchFetch(`${测试地址}/00000000-0000-4000-8000-000000000000`, { headers: { cookie, 'user-agent': 默认UA }, redirect: 'manual' });
	assert.equal(响应.status, 302);
	assert.match(取Cookie(响应), /Max-Age=0/);
});

test('管理配置保存失败与并发写入', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const 头 = { cookie, 'user-agent': 默认UA, 'content-type': 'application/json' };
	const 提交 = (body) => 环境.mf.dispatchFetch(`${测试地址}/admin/config.json`, { method: 'POST', headers: 头, body });
	const 配置 = await 读取管理员配置(环境.mf, cookie);

	// 非法 JSON -> 500，KV 保持原样
	const 原值 = await 环境.KV.get('config.json');
	let 响应 = await 提交('{ 不是合法 JSON');
	assert.equal(响应.status, 500);
	assert.match((await 响应.json()).error, /保存配置失败/);
	assert.equal(await 环境.KV.get('config.json'), 原值);

	// 并发写入：两个都成功，最终是其中一个完整配置
	const [A, B] = await Promise.all([
		提交(JSON.stringify({ ...配置, PATH: '/concurrent-a' })),
		提交(JSON.stringify({ ...配置, PATH: '/concurrent-b' })),
	]);
	assert.equal(A.status, 200);
	assert.equal(B.status, 200);
	const 最终 = JSON.parse(await 环境.KV.get('config.json'));
	assert.ok(['/concurrent-a', '/concurrent-b'].includes(最终.PATH), `最终 PATH=${最终.PATH}`);
	assert.equal(最终.UUID, 配置.UUID);
});

test('KV 日志：token 脱敏、UA 转义', async (t) => {
	const 环境 = await 创建测试环境();
	t.after(() => 环境.mf.dispose());
	const { cookie } = await 登录(环境.mf);
	const { token } = await 准备订阅(环境.mf, 环境.KV, cookie);
	const UA = 'Mozilla/5.0 <script>alert(1)</script>';

	await 环境.mf.dispatchFetch(`${测试地址}/sub?token=${token}`, { headers: { 'user-agent': UA } });
	const 日志文本 = await 等待(async () => await 环境.KV.get('log.json'));

	assert.ok(!日志文本.includes(token), '日志不得包含原始订阅 token');
	assert.ok(日志文本.includes('*'), '日志应包含掩码');
	assert.ok(!日志文本.includes('<script>'), '日志不得包含原始脚本标签');
	assert.ok(日志文本.includes('&lt;script&gt;'), '日志应转义脚本标签');
});
