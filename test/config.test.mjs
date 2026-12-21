import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const 根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrangler配置 = readFileSync(path.join(根目录, 'wrangler.toml'), 'utf8');
// 只看生效配置，忽略注释掉的 KV 模板
const 生效配置 = wrangler配置.split('\n').filter(行 => !行.trim().startsWith('#')).join('\n');

test('wrangler.toml 指向真实入口且绑定名合法', () => {
	const 入口 = /main\s*=\s*"([^"]+)"/.exec(生效配置)?.[1];
	assert.equal(入口, '_worker.js');
	assert.ok(existsSync(path.join(根目录, 入口)), `入口文件不存在: ${入口}`);

	const 兼容日期 = /compatibility_date\s*=\s*"([^"]+)"/.exec(生效配置)?.[1];
	assert.match(兼容日期, /^\d{4}-\d{2}-\d{2}$/);

	// 代码里写死了 env.KV，绑定名不能改
	for (const 匹配 of 生效配置.matchAll(/binding\s*=\s*"([^"]+)"/g)) {
		assert.equal(匹配[1], 'KV');
	}
});
