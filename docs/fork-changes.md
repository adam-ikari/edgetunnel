# edgetunnel fork 改动清单

- 上游基线：cmliu/edgetunnel `main` @ `7238831`（`_worker.js` 约 3520 行）
- 本仓库：adam-ikari/edgetunnel
- 部署方式不变：仍是单个 `_worker.js`，不依赖本地文件

## 提交记录

| hash | 内容 |
| :--- | :--- |
| `2adaceb` | 安全加固、重复样板去重、首次加入 Miniflare 测试 |
| `2790355` | Miniflare 配置对齐 `wrangler.toml`，README 补本地测试步骤 |
| `9d85b88` | 管理接口响应去重、锁释放去重、新增本清单 |
| `34dbb3b` | README 增加 17/17 测试 badge |
| `1d59955` | 测试入口与兼容日期统一从 `wrangler.toml` 读取，部署文档校对 |
| `1bbffd8` | 新增 CI workflow（check + test）与本地 pre-commit 钩子 |
| `351eab0` | README 补充「CI 不可用时的本地门禁」说明 |
| `559ead0` | 把 pre-commit 钩子内容与启用方式写进本清单 |
| `451709f` | README 说明 Actions 失败对部署的影响，新增快速订阅路径测试 |
| `8589810` | 订阅路径边界输入测试，修复空 `sub` 导致的异常 |
| `87259c8` | 新增 `scripts/push.sh` 推送重试脚本 |
| `fce8e3c` | push.sh 增加远端 hash 核对（对齐 cluster/push-retry.sh） |
| `470bb20` | 新增订阅鉴权拒绝测试；wrangler dry-run 通过 |
| `9d5303e` | README 补 wrangler 部署、排查与回滚步骤 |
| `645578b` | 新增回滚演练脚本，记录 `470bb20` 的演练结果 |
| `fb4675d` | 补充 noADMIN/noKV 静态提示页测试 |
| `d6e0360` | README 补 noADMIN/noKV 降级行为说明 |
| `7cdc4b4` | 补 KV 缺失但设置 UUID 时的运行时测试 |
| `328a703` | 新增测试数量同步校验脚本（`npm run check` 中执行） |
| `d45a161` | 新增 wrangler 部署配置回归测试 |
| `8c0250f` | 在 fork-changes 加测试清单总览 |
| `f0b77e0` | 新增 `npm run smoke` 请求链路 smoke 并记录耗时 |
| `ce64da5` | README 写入耗时基线，check 中加入 2x 基线软断言 |
| `590e6f8` | 管理页 CSRF 防护（Origin / Sec-Fetch-Site）与测试 |
| `301d86a` | 会话过期专项测试（过期拒绝、有效可访问、Max-Age） |
| `046c1c5` | 订阅路径超大请求头边界测试 |
| `48c62e1` | `/sub` 输出快照测试（固定输入固定输出） |
| `b4b3ada` | `/admin/init` 首次初始化集成测试 |
| `6eca29b` | `/admin/init` 重复调用幂等测试 |
| `8631667` | `/sub` 的 HEAD / Range 行为测试 |
| `fee7588` | 管理路径穿越与超长 key 边界测试 |
| `3df88d0` | 并发订阅请求隔离测试 |
| `e6a16fb` | 订阅请求超时（`SUB_TIMEOUT`）与行为测试 |
| `3844d79` | `SUB_TIMEOUT` 边界测试（超时前保留、超时后丢弃） |
| `4cd3bdf` | KV 数据损坏降级测试；数量守卫增加分项合计校验 |
| `9286b30` | 生成器抛异常/返回乱码时的降级测试 |
| `7235565` | 登录失败次数限制（内存级）与测试 |
| `b875b12` | README 补充登录锁定的 per-isolate 限制说明 |
| `a44d5bc` | 管理会话 Cookie 篡改变体测试 |
| `c8821db` | 登录 POST 缺字段/超长字段测试 |
| `04bc18a` | `/sub` 缓存头与 ETag 行为测试 |
| `f3a0da6` | `/sub` UA 分支与 v2ray base64 格式测试 |
| `35838f2` | 订阅节点过滤与内容大小边界测试 |
| `d0f1a7b` | 管理 KV 写入校验与敏感字段掩码测试 |
| `e28e148` | 管理接口鉴权与来源校验分支测试 |
| `5e987e9` | `/sub` 的 UA/参数组合矩阵测试 |
| `713caf5` | `/sub` 大响应与 Accept-Encoding 测试 |
| `3f9a580` | 管理登出测试；记录无状态会话的登出限制 |
| 本次提交 | 管理配置保存失败与并发写入测试 |

## 安全修复

| # | 问题 | 修复 | 验证 |
| :-- | :--- | :--- | :--- |
| 1 | 管理密码用 `===` 比较，可被前缀时序区分 | `恒定时间比较`：两边先 SHA-256，再逐字节异或 | `unit` 恒定时间比较；`worker` 密码正确/错误 |
| 2 | `auth` Cookie 是静态 MD5，永不过期、不绑定会话 | HMAC-SHA256 的 `v2.<过期时间>.<签名>`，绑定 UA、24h 过期 | `unit` 篡改/过期/换 UA；`worker` 同上 |
| 3 | Cookie 缺少 `Secure` / `SameSite` | 加 `HttpOnly; Secure; SameSite=Lax` | `worker` 断言 Set-Cookie |
| 4 | `/sub` token、`/version` UUID 普通比较 | 同样走恒定时间比较 | `worker` 正确/错误 token |
| 5 | 1101 伪装页把 Host 和 `X-Real-IP` 直接拼进 HTML | `HTML转义` 后再插值 | `worker` `<img onerror>` 载荷 |
| 6 | KV 日志存原始 URL、UA、IP，管理面板渲染 | 写入前 HTML 转义、截断；URL 中 token/代理口令脱敏 | `unit` 脱敏；`worker` 日志内容 |
| 7 | `sub=` / 优选订阅生成器可请求任意地址（SSRF） | `校验外链URL`：只允许公网 `http(s)` | `unit` 私网/元数据/file；`worker` 断言未发出请求 |
| 8 | `/admin/getADDAPI` 可请求任意 URL | 同上，非法地址返回 400 | `worker` 内网/元数据/file 被拒 |
| 9 | CF UsageAPI、伪装页地址可指向内网 | 同上，非法则回退默认 | `unit` 校验函数 |
| 10 | `proxyip` 等反代地址可含换行、URL、口令 | `校验反代地址`：只接受 `host[:port]` | `unit` 注入字符串被拒 |
| 11 | 隧道目标主机名直接进入 HTTP CONNECT，可 CRLF 注入 | `校验目标地址` 校验主机/端口，SOCKS5 限制主机长度 | `unit` CRLF、端口 0/70000 |
| 12 | `/sub` 转换失败回显后端异常详情 | 只返回通用错误，详情写 `console.error` | `worker` 不泄露后端文本与 token |
| 13 | 管理接口无 CSRF 防护，跨站请求可携带 Cookie | 校验 `Origin` 与 `Sec-Fetch-Site`，跨站返回 403 | `worker` 跨站 POST/GET 被拒且 KV 不变 |
| 14 | 登录无失败次数限制，可暴力尝试 | 内存级限流：5 次失败锁定 10 分钟，成功登录清零 | `worker` 锁定 429、锁定期间正确密码也拒绝、不同 IP 互不影响 |

## 质量与去重

- `noADMIN` / `noKV` 两段重复的静态页 fetch：合并为 `静态页面响应`。
- 管理接口的 JSON 响应样板：统一为 `JSON响应` / `错误响应`（`new Response(JSON.stringify(...))` 从 26 处减到 1 处）。
- 四个 KV 保存分支：统一为 `保存KV配置`（校验、写入、日志、成功/失败响应）。
- `try { x.releaseLock() } catch {}`：统一为 `静默释放`（16 处）。
- `request.cf` 访问加空值保护，便于本地测试与非 CF 运行时。
- `node --check _worker.js` 通过。

## 测试

要求 Node.js >= 22.15（开发使用 Node 24）：

```bash
npm install
npm test        # test/*.test.mjs
npm run check   # node --check _worker.js + 测试数量同步校验
```

- 共 48 项：9 项纯函数单元测试 + 38 项 Miniflare 集成测试 + 1 项部署配置回归测试。
- 集成测试加载真实 `_worker.js`，绑定独立 KV；所有出站请求由 `outboundService` 桩接管并记录。
- Miniflare 的 `compatibilityDate` 从 `wrangler.toml` 读取。
- 不使用任何真实密钥，测试里是固定的 `ADMIN` / `KEY`。
- `npx --yes wrangler@4 deploy --dry-run` 通过（打包 206.86 KiB / gzip 45.80 KiB，KV 未绑定时也可打包）。

### 测试清单总览

| 文件 | 类型 | 覆盖内容 |
| :--- | :--- | :--- |
| `test/unit.test.mjs` | 纯函数单元测试 | 恒定时间比较、认证令牌生成/验证、Cookie 读取、外链/私有主机/目标地址/反代地址校验、HTML 转义、日志 URL 脱敏 |
| `test/worker.test.mjs` | Miniflare 集成测试 | 管理页鉴权与 Cookie、Cookie 篡改变体、登录失败锁定、登录 POST 缺字段/超长字段、管理页 CSRF 与来源校验、会话过期、管理登出、`/admin/init` 初始化与幂等、管理路径穿越/超长 key、管理 KV 写入与掩码、管理配置保存失败与并发写入、`/sub` 订阅与鉴权拒绝、`/sub` 输出快照、UA 分支、UA/参数组合矩阵、v2ray base64、缓存头/ETag、HEAD/Range 行为、节点过滤与内容大小、大响应/Accept-Encoding、并发订阅隔离、单请求超时与 `SUB_TIMEOUT` 边界、KV 数据损坏降级、生成器异常降级、优选生成器 SSRF、`/admin/getADDAPI` SSRF、1101 页 XSS、订阅转换错误、快速订阅、订阅边界输入、超大请求头、noADMIN/noKV 降级、KV 日志脱敏 |
| `test/config.test.mjs` | 部署配置回归 | `wrangler.toml` 的入口文件、兼容日期、KV 绑定名 |

用例总数见上文「共 N 项」，由 `npm run check` 校验（`scripts/check-test-count.mjs`）。

### 本地 smoke 耗时

`npm run smoke` 在 Miniflare 里跑完整链路（未登录跳转 → 登录 → 读配置 → 快速订阅 → `/sub` → 读日志 → 伪装页）并打印每步耗时。

2026-12-21 记录（Node v24.21.0，miniflare 4.20260730.0，三次运行）：

| 运行 | 合计 |
| :--- | :--- |
| 1 | 115.6ms |
| 2 | 87.9ms |
| 3 | 101.2ms |

第一次运行的分步耗时：冷启动 24.8ms、登录 17.5ms、读配置 38.0ms、快速订阅 3.5ms、`/sub` 20.4ms、读日志 4.8ms、伪装页 6.6ms。

口径：单次请求墙钟时间，包含测试进程与 IPC 开销，不是 CF 生产延迟；Miniflare 实例在计时前已启动，冷启动数字不含 workerd 进程启动时间。数值随机器负载波动，只用于同一机器上的回归对比。

`npm run check` 会跑一次 smoke，与 README 的耗时基线比较：超过 2 倍只告警（软断言），`SMOKE_STRICT=1` 时失败。基线读取自 README 的「耗时基线：N ms」，改基线时同步改 README。

### 本地门禁（pre-commit）

`.githooks/pre-commit` 的内容：

```bash
#!/usr/bin/env bash
# 本地预提交检查：语法检查 + 测试（约 4 秒）。
# 启用：npm run hooks:install（git config core.hooksPath .githooks）
# 跳过：git commit --no-verify
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
echo "[pre-commit] node --check _worker.js"
npm run --silent check
echo "[pre-commit] npm test"
npm test
```

- 启用：`npm run hooks:install`（等价于 `git config core.hooksPath .githooks`）；跳过：`git commit --no-verify`。
- 任一检查失败则提交被拒绝。
- 当前仓库的 GitHub Actions 返回 `startup_failure`（最小 workflow 也一样），所以这个钩子是当前唯一有效的自动化门禁；`.github/workflows/ci.yml` 保留，Actions 恢复后执行同样的命令。

### 回滚演练记录

- 2026-12-21：`scripts/rollback-rehearsal.sh 470bb20`（`470bb20d0ac51f50a39ef2240cd8f717a24283fc`）
  - `npm run check` 通过
  - `npm test`：20/20
  - `wrangler deploy --dry-run`：206.86 KiB / gzip 45.80 KiB
  - 结论：回滚目标可独立通过检查、测试和打包。`wrangler rollback` 需要账号权限，未在本地执行；KV 与 secret 不随代码回滚。

## 部署注意

- 单文件部署（Workers 控制台粘贴、Pages 上传）保持不变。
- 升级后旧版 `auth` Cookie 失效，需要重新登录一次。
- 新 Cookie 带 `Secure`，只在 HTTPS（或 localhost）下由浏览器回传。
- `BEST_SUB=true` 时优选订阅生成器仍靠 User-Agent 识别调用方，这是上游的互操作协议。

## 已知限制

- 私网判断基于字面地址，未做 DNS 解析后的二次校验（Workers 没有同步 DNS API）。
- 登录限流是内存级的（每 isolate 独立、冷启动重置），只能减缓暴力尝试，不替代强密码。
- 管理会话是无状态签名令牌：登出只清除浏览器 Cookie，已泄露的令牌在过期前仍然有效。
- 订阅 token 仍是 `MD5MD5(host + userID)`，为兼容已分发的订阅链接未改动。
- 管理面板前端在外部 Pages 静态站点，只能在数据侧（日志、配置）做 XSS 防护。

## 现状总结

- 分支 `main`，测试 48/48，`npm run check` 通过。
- 已完成：安全修复 14 项（每项有测试或行为证明）；重复样板去重（静态页响应、JSON 响应、KV 保存分支、锁释放）；Miniflare 测试 48 项（出站请求全部打桩）；本地 pre-commit 门禁（GitHub Actions 当前 `startup_failure`，已文档化）；`scripts/push.sh` 指数退避 + 远端 hash 核对；wrangler 部署/排查/回滚文档与回滚演练脚本；smoke 耗时基线与 2x 软断言。
- 尚未覆盖（有意保留）：
  - WS / gRPC / XHTTP 隧道数据面：需要真实 socket 级测试环境，Miniflare 下成本高。
  - SS 入站解密细节、优选 CIDR 随机 IP 的完整路径。
  - KV 真正 `get()` 失败：Miniflare 无法注入，只覆盖了数据损坏降级。
  - 管理面板前端（外部 Pages 站点）与真实 CF 部署。
- 结论：没有需要立即补的新测试空白，以上作为后续可选项。本小结后挂起。
