#!/usr/bin/env node
// 软断言：smoke 合计耗时不超过 README 基线的 2 倍。
// 默认只告警；SMOKE_STRICT=1 时失败。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { 运行Smoke } from './smoke.mjs';

const 根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const README = readFileSync(path.join(根目录, 'README.md'), 'utf8');
const 基线 = Number(/耗时基线[：:]\s*([\d.]+)\s*ms/.exec(README)?.[1]);

if (!Number.isFinite(基线) || 基线 <= 0) {
	console.error('README 中找不到「耗时基线：N ms」');
	process.exit(1);
}

const { 总耗时 } = await 运行Smoke();
const 上限 = 基线 * 2;
console.log(`[smoke] 本次 ${总耗时.toFixed(1)}ms / 基线 ${基线}ms（上限 ${上限.toFixed(1)}ms）`);

if (总耗时 > 上限) {
	const 信息 = `[smoke] 耗时超过 2 倍基线: ${总耗时.toFixed(1)}ms > ${上限.toFixed(1)}ms`;
	if (['1', 'true'].includes(process.env.SMOKE_STRICT)) {
		console.error(信息);
		process.exit(1);
	}
	console.warn(`${信息}（软断言，仅告警）`);
}
