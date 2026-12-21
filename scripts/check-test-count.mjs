#!/usr/bin/env node
// 校验 README 的测试徽章和「共 N 项」与 test/ 里的实际用例数一致。
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const 根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 测试目录 = path.join(根目录, 'test');
const 用例数 = readdirSync(测试目录)
	.filter(名称 => 名称.endsWith('.test.mjs'))
	.reduce((合计, 名称) => 合计 + (readFileSync(path.join(测试目录, 名称), 'utf8').match(/^test\(/gm) || []).length, 0);

const README = readFileSync(path.join(根目录, 'README.md'), 'utf8');
const 徽章 = /tests-(\d+)%2F(\d+)%20passing/.exec(README);
const 文字 = /共 (\d+) 项/.exec(README);
const 错误 = [];
if (!徽章) 错误.push('README 中找不到测试徽章');
else if (Number(徽章[1]) !== 用例数 || Number(徽章[2]) !== 用例数) 错误.push(`徽章是 ${徽章[1]}/${徽章[2]}，实际 ${用例数}`);
if (!文字) 错误.push('README 中找不到「共 N 项」');
else if (Number(文字[1]) !== 用例数) 错误.push(`「共 ${文字[1]} 项」与实际 ${用例数} 不一致`);

const 分项 = /共 \d+ 项：(\d+) 项[^+]*\+ (\d+) 项[^+]*\+ (\d+) 项/.exec(README);
if (!分项) 错误.push('README 中找不到测试分项（单元 + 集成 + 配置回归）');
else {
	const 分项合计 = Number(分项[1]) + Number(分项[2]) + Number(分项[3]);
	if (分项合计 !== 用例数) 错误.push(`分项合计 ${分项[1]}+${分项[2]}+${分项[3]}=${分项合计}，实际 ${用例数}`);
}

if (错误.length) {
	console.error('测试数量不同步:\n- ' + 错误.join('\n- '));
	process.exit(1);
}
console.log(`测试数量已同步: ${用例数}`);
