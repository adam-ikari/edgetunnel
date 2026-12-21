# 🚀 edgetunnel 2.1
![后台页面](./img.png)

[![Stars](https://img.shields.io/github/stars/cmliu/edgetunnel?style=flat-square&logo=github)](https://github.com/cmliu/edgetunnel/stargazers)
[![Forks](https://img.shields.io/github/forks/cmliu/edgetunnel?style=flat-square&logo=github)](https://github.com/cmliu/edgetunnel/network/members)
[![License](https://img.shields.io/github/license/cmliu/edgetunnel?style=flat-square)](https://github.com/cmliu/edgetunnel/blob/main/LICENSE)
[![Telegram](https://img.shields.io/badge/Telegram-Group-blue?style=flat-square&logo=telegram)](https://t.me/CMLiussss)
[![YouTube](https://img.shields.io/badge/YouTube-Channel-red?style=flat-square&logo=youtube)](https://www.youtube.com/watch?v=LeT4jQUh8ok)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/cmliu/edgetunnel)
[![tests](https://img.shields.io/badge/tests-41%2F41%20passing-brightgreen?style=flat-square)](./docs/fork-changes.md)
---

## 📖 项目简介

**edgetunnel** 是一个基于 CF Workers/Pages 平台的边缘计算隧道解密方案。它能够高效地处理网络流量，并提供强大的管理面板和灵活的节点配置能力。

- 🖥️ **Demo 演示站点**：[https://EDT-Pages.github.io/admin](https://EDT-Pages.github.io/admin)

### ✨ 核心特性

- 🛡️ **协议支持**：支持 VLESS、Trojan、Shadowsocks 等主流协议，深度集成加密传输。
- 📊 **管理面板**：内置可视化后台，支持实时配置修改、日志查看及流量统计。
- 🛠️ **部署灵活**：完整适配 CF Workers 及 CF Pages (GitHub / 上传)。
- 🔄 **订阅系统**：内置自动订阅生成及混淆转换，适配主流客户端（Clash, Sing-box, Surge 等）。
- ⚡ **性能加速**：支持自定义 ProxyIP、SOCKS5/HTTP 链式代理及优选 API，优化网络延迟。
- 🌐 **多台适配**：完美适配 Windows, Android, iOS, MacOS 及各种软路由固件。

---

## 🔒 本 fork 的改动

本仓库 fork 自 [cmliu/edgetunnel](https://github.com/cmliu/edgetunnel)，在上游基础上做了安全加固与可测试性改造。部署方式不变：仍然是单个 `_worker.js`，不需要本地依赖。完整清单见 [docs/fork-changes.md](./docs/fork-changes.md)。

### 安全修复

- **管理密码与令牌比较**：登录密码、管理 Cookie、订阅 token、`/version` UUID 全部改为恒定时间比较（先 SHA-256 再逐字节异或，不因前缀匹配提前返回）。
- **管理会话**：`auth` Cookie 改为 HMAC-SHA256 签名的 `v2.<过期时间>.<签名>`，绑定 User-Agent、24 小时过期，并新增 `Secure`、`SameSite=Lax`。旧版 MD5 Cookie 不再有效，升级后需要重新登录。
- **登录失败锁定**：同一客户端 5 次失败后锁定 10 分钟，锁定期间正确密码也返回 429，成功登录清零。限流是内存级的：每 isolate 独立、冷启动会重置，只能减缓暴力尝试，不能替代强密码。
- **XSS**：`1101` 伪装页对 Host 和客户端 IP 做 HTML 转义；KV 日志里的 IP、UA、URL、ASN、地区在写入前转义，管理面板读取日志时不再有存储型 XSS 入口。
- **SSRF / 反代目标校验**：优选订阅生成器、`/admin/getADDAPI`、CF UsageAPI、伪装页地址只允许公网 `http(s)`；`proxyip` 等反代地址只接受 `host[:port]`，拒绝空白、控制字符和 URL；隧道目标地址校验主机与端口，阻断 HTTP CONNECT 头注入（CRLF）和非法端口。
- **日志与错误信息**：日志 URL 中的 `token`、`password`、`socks5/http/https` 认证信息、`uuid` 等在写入 KV / Telegram 前脱敏；`/sub` 订阅转换失败只返回通用错误，不再回显后端异常详情。

已知限制：`BEST_SUB=true` 时“优选订阅生成器”仍靠 User-Agent 识别调用方（上游协议如此，加共享密钥会破坏实例互操作）；私网判断基于字面地址，未做 DNS 解析后的二次校验。

### 质量与测试

- 去重了 `noADMIN` / `noKV` 两处重复的静态页响应样板（`静态页面响应`）。
- `node --check _worker.js` 通过。
- 使用 [Miniflare](https://miniflare.dev/) 本地运行 Worker 测试，不依赖公网：

```bash
# 需要 Node.js >= 22.15（开发时使用 Node 24）
npm install     # 只安装 devDependency: miniflare
npm test        # 运行 test/*.test.mjs
npm run check   # node --check _worker.js + 测试数量同步校验
npm run smoke   # 完整请求链路 smoke，打印每步耗时
node --test test/worker.test.mjs   # 只跑集成测试
```

测试说明：
- `test/unit.test.mjs`：通过 Node 的模块解析钩子把 `cloudflare:sockets` 换成桩，直接导入 `_worker.js` 中的纯函数（恒定时间比较、认证令牌、SSRF 校验、HTML 转义、日志脱敏等）。
- `wrangler.toml` 与测试的一致性：测试从它读取 `main`（入口文件）和 `compatibility_date`；KV 绑定由 Miniflare 在测试里创建，所以 `[[kv_namespaces]]` 保持注释即可，部署时再填 id。
- `test/worker.test.mjs`：在 Miniflare（workerd）中加载真实的 `_worker.js`，绑定独立的 KV 命名空间；所有出站请求由 `outboundService` 桩接管并记录，因此可以断言“有没有真的请求内网地址”，也不需要网络。
- 不需要任何真实密钥：测试使用固定的 `ADMIN` / `KEY`。
- 共 41 项：9 项纯函数单元测试 + 31 项 Miniflare 集成测试 + 1 项部署配置回归测试（顶部徽章为最近一次运行结果，以 `npm test` 输出为准；`npm run check` 会校验徽章、总数和分项）。
- 耗时基线：101.2ms（合计中位数，2026-12-21 三次运行 115.6 / 87.9 / 101.2ms，详见 `docs/fork-changes.md`）。`npm run check` 会跑一次 smoke，超过 2 倍基线只告警；`SMOKE_STRICT=1` 时失败。
- CI：`.github/workflows/ci.yml` 在 push / PR 时执行 `npm ci && npm run check && npm test`（Node 24）。
- 推送重试脚本：`scripts/push.sh [remote] [branch]`（或 `npm run push`）对 TLS 握手失败、连接重置、超时按指数退避重试，默认 10 次、2s 起、上限 60s；推送返回成功后再用 `git ls-remote` 核对远端 hash，不一致继续重试；分支保护、non-fast-forward、认证失败等非网络错误立即退出。
- 本地预提交检查：`npm run hooks:install` 后，每次提交前自动跑 `npm run check` + `npm test`（约 4 秒）；`git commit --no-verify` 可跳过。
- **CI 不可用时的本地门禁**：本仓库的 GitHub Actions 目前返回 `startup_failure`（连最小 workflow 也不会创建 job）。在 Actions 恢复前，以本地门禁为准：`npm run hooks:install` 后正常提交即可，或手动执行 `npm run check && npm test`。CI workflow 保留在仓库里，Actions 恢复后自动生效。
- **Actions 失败对部署的影响**：不影响 Cloudflare 部署（Workers 控制台粘贴、Pages 上传都不经过 GitHub Actions）。目前受影响的是 push/PR 的自动检查和 `.github/workflows/sync.yml` 的上游每日同步，后者需要手动同步 fork。

测试覆盖：管理页登录与鉴权拒绝、篡改/过期/旧格式 Cookie、管理页 CSRF（跨站 Origin / Sec-Fetch-Site）、`/sub` 订阅与 token 拒绝（含空 token、`BEST_SUB` 关闭时伪造生成器 UA）、快速订阅 `/KEY` 跳转、订阅边界输入（空 `sub`、非法协议、超长/非 ASCII token）、优选生成器 SSRF 拦截、`/admin/getADDAPI` SSRF 拦截、1101 页 XSS 转义、KV 日志脱敏与转义。

---

## 💡 快速部署
>[!TIP]
> 📖 **详尽图文教程**：[edgetunnel 部署指南](https://cmliussss.com/p/edt2/)

>[!WARNING]
> ⚠️ **Error 1101问题**：[视频解析](https://www.youtube.com/watch?v=r4uVTEJptdE)

### ⚙️ Workers 部署

<details>
<summary><code><strong>「 Workers 部署文字教程 」</strong></code></summary>

1. 部署 CF Worker：
   - 在 CF Worker 控制台中创建一个新的 Worker。
   - 将 [_worker.js](https://github.com/cmliu/edgetunnel/blob/main/_worker.js) 的内容粘贴到 Worker 编辑器中。
   - 在左侧的 `设置`选项卡中，选择 `变量` > `添加变量`。
     变量名称填写**ADMIN**，值则为你的管理员密码，后点击 `保存`即可。

2. 绑定 KV 命名空间：
   - 在 `绑定`选项卡中选择 `添加绑定 +` > `KV 命名空间` > `添加绑定`，然后选择一个已有的命名空间或创建一个新的命名空间进行绑定。
   - `变量名称`填写**KV**，然后点击 `添加绑定`即可。

3. 给 Workers绑定 自定义域： 
   - 在 workers控制台的 `触发器`选项卡，下方点击 `添加自定义域`。
   - 填入你已转入 CF 域名解析服务的次级域名，例如:`vless.google.com`后 点击`添加自定义域`，等待证书生效即可。

4. 访问后台：
   - 访问 `https://vless.google.com/admin` 输入管理员密码即可登录后台。

</details>

### 🧰 wrangler CLI 部署与回滚

<details>
<summary><code><strong>「 wrangler 部署 / 回滚文字教程 」</strong></code></summary>

前置：Node.js >= 22.15，先 `npx wrangler login`（或在环境里设置 `CLOUDFLARE_API_TOKEN`）。

1. 创建并绑定 KV：
   - `npx wrangler kv namespace create KV`，记下返回的 id。
   - 取消 `wrangler.toml` 里 `[[kv_namespaces]]` 的注释，填入 id（binding 必须是 `KV`）。
2. 设置变量/密钥：
   - `npx wrangler secret put ADMIN` 设置管理员密码，需要时再设置 `KEY` 等。
   - 普通变量也可以直接在 CF 控制台的 `设置 > 变量` 里加；`keep_vars = true` 会在部署时保留它们。
3. 先 dry-run，确认能打包：
   ```bash
   npx wrangler deploy --dry-run --outdir dist
   ```
4. 部署：
   ```bash
   npx wrangler deploy
   ```
   `wrangler.toml` 里的 `name` 是 Worker 名，`main` 是入口文件，`compatibility_date` 同时也是本地测试读取的值。
5. 查看与排查：
   - `npx wrangler deployments list`
   - `npx wrangler tail`

回滚：
- CLI：`npx wrangler rollback <version-id>`，version-id 从 `npx wrangler deployments list` 里找。
- 控制台：Workers → 选择 Worker → `部署` → 选中上一个版本 → `回滚`。
- 回滚只切换代码版本，**不会**回滚 KV 里的 `config.json` / `log.json`，也不会回滚 secret；这些需要在后台或 `npx wrangler kv key` 里单独处理。
- 回滚后再访问一次 `/admin` 和 `/sub` 确认。
- 本地演练：`scripts/rollback-rehearsal.sh <commit>` 会在临时 worktree 里检出目标版本，复用当前 `node_modules`，跑 `npm run check`、`npm test` 和 `wrangler deploy --dry-run`，不接触真实部署。

</details>

### 🛠 Pages 上传 部署方法 **最佳推荐!!!** [图文教程](https://cmliussss.com/p/edt2/)

<details>
<summary><code><strong>「 Pages 上传文件部署文字教程 」</strong></code></summary>

1. 部署 CF Pages：
   - 下载 [main.zip](https://github.com/cmliu/edgetunnel/archive/refs/heads/main.zip) 文件，并点上 Star !!!
   - 在 CF Pages 控制台中选择 `上传资产`后，为你的项目取名后点击 `创建项目`，然后上传你下载好的 [main.zip](https://github.com/cmliu/edgetunnel/archive/refs/heads/main.zip) 文件后点击 `部署站点`。
   - 部署完成后点击 `继续处理站点` 后，选择 `设置` > `环境变量` > **制作**为生产环境定义变量 > `添加变量`。
     变量名称填写**ADMIN**，值则为你的管理员密码，后点击 `保存`即可。
   - 返回 `部署` 选项卡，在右下角点击 `创建新部署` 后，重新上传 [main.zip](https://github.com/cmliu/edgetunnel/archive/refs/heads/main.zip) 文件后点击 `保存并部署` 即可。

2. 绑定 KV 命名空间：
   - 在 `设置`选项卡中选择 `绑定` > `+ 添加` > `KV 命名空间`，然后选择一个已有的命名空间或创建一个新的命名空间进行绑定。
   - `变量名称`填写**KV**，然后点击 `保存`后重试部署即可。

3. 给 Pages绑定 CNAME自定义域：[视频教程](https://www.youtube.com/watch?v=LeT4jQUh8ok&t=851s)
   - 在 Pages控制台的 `自定义域`选项卡，下方点击 `设置自定义域`。
   - 填入你的自定义次级域名，注意不要使用你的根域名，例如：
     您分配到的域名是 `fuck.cloudns.biz`，则添加自定义域填入 `lizi.fuck.cloudns.biz`即可；
   - 按照 CF 的要求将返回你的域名DNS服务商，添加 该自定义域 `lizi`的 CNAME记录 `edgetunnel.pages.dev` 后，点击 `激活域`即可。
   
4. 访问后台：
   - 访问 `https://lizi.fuck.cloudns.biz/admin` 输入管理员密码即可登录后台。

</details>

### 🛠 Pages + GitHub 部署方法

<details>
<summary><code><strong>「 Pages + GitHub 部署文字教程 」</strong></code></summary>

1. 部署 CF Pages：
   - 在 Github 上先 Fork 本项目，并点上 Star !!!
   - 在 CF Pages 控制台中选择 `连接到 Git`后，选中 `edgetunnel`项目后点击 `开始设置`。
   - 在 `设置构建和部署`页面下方，选择 `环境变量（高级）`后并 `添加变量`
     变量名称填写**ADMIN**，值则为你的管理员密码，后点击 `保存并部署`即可。

2. 绑定 KV 命名空间：
   - 在 `设置`选项卡中选择 `绑定` > `+ 添加` > `KV 命名空间`，然后选择一个已有的命名空间或创建一个新的命名空间进行绑定。
   - `变量名称`填写**KV**，然后点击 `保存`后重试部署即可。

3. 给 Pages绑定 CNAME自定义域：[视频教程](https://www.youtube.com/watch?v=LeT4jQUh8ok&t=851s)
   - 在 Pages控制台的 `自定义域`选项卡，下方点击 `设置自定义域`。
   - 填入你的自定义次级域名，注意不要使用你的根域名，例如：
     您分配到的域名是 `fuck.cloudns.biz`，则添加自定义域填入 `lizi.fuck.cloudns.biz`即可；
   - 按照 CF 的要求将返回你的域名DNS服务商，添加 该自定义域 `lizi`的 CNAME记录 `edgetunnel.pages.dev` 后，点击 `激活域`即可。

4. 访问后台：
   - 访问 `https://lizi.fuck.cloudns.biz/admin` 输入管理员密码即可登录后台。

</details>

---

## 🔑 环境变量说明

| 变量名 | 必填 | 示例 | 详细备注 |
| :--- | :---: | :--- | :--- |
| **ADMIN** | ✅ | `123456` | 后台管理面板登录密码 |
| **KEY** | ❌ | `CMLiussss` | 快速订阅路径密钥，访问 `/CMLiussss` 即可快速获取节点 |
| **UUID** | ❌ | `90cd4a77-141a-43c9-991b-08263cfe9c10` | 强制固定UUID，只支持**UUIDv4**标准格式 |
| **PROXYIP** | ❌ | `proxyip.cmliussss.net:443` | 全局自定义反代 IP  |
| **URL** | ❌ | `https://cloudflare-error-page-3th.pages.dev` | 默认主页伪装地址（可填写网页 URL 或 `1101`） |
| **GO2SOCKS5** | ❌ | `blog.cmliussss.com`,`*.ip111.cn`,`*google.com` | 强制走 SOCKS5 的名单 (`*` 为全局，域名用逗号分隔) |
| **DEBUG** | ❌ | `1`或`true` | **开发者模式**，默认关闭调试日志功能（console.log），设置`1`或`true`则开启调试日志功能 |
| **OFF_LOG** | ❌ | `1`或`true` | 默认开启日志记录功能，设置`1`或`true`则关闭日志记录功能 |
| **BEST_SUB** | ❌ | `1`或`true` | 默认关闭作为**优选订阅生成器**的功能，设置`1`或`true`则开启该功能 |
| **SUB_TIMEOUT** | ❌ | `3000` | 订阅生成时请求外部优选 API / 生成器的超时（毫秒），默认 `3000` |

---

### 降级行为（缺 ADMIN / KV）

| 情况 | 行为 |
| :--- | :--- |
| 未设置 `ADMIN`（也没有 `KEY`、`UUID` 等后备变量） | 页面请求返回 404 静态提示页（`noADMIN`），不提供管理后台与订阅 |
| 有 `ADMIN`、没有绑定 `KV`，且未设置 `UUID` | 返回 404 静态提示页（`noKV`） |
| 有 `ADMIN`、没有 `KV`，但设置了 `UUID` | 继续走伪装页/隧道入口；管理后台与订阅仍不可用（依赖 KV） |

对应测试：`缺少 ADMIN 或 KV 时返回静态提示页`（`test/worker.test.mjs`）。

---

## 🔧 高级实用技巧
如需修改 **订阅地址里的TOKEN** 和 **用于节点验证的UUID** ，可通过修改变量
1. 修改`ADMIN`或`KEY`变量的值，可以随机修改 **订阅地址里的TOKEN** 和 **用于节点验证的UUID**
2. 设置`UUID`变量可以强制固定 **订阅地址里的TOKEN** 和 **用于节点验证的UUID**，注意必须是**UUIDv4**标准格式，否则会导致节点无法使用。

本工具支持通过 **PATH路径** 动态切换底层代理方案：

- 指定 `PROXYIP` 案例
   ```url
   /proxyip=proxyip.cmliussss.net
   /?proxyip=proxyip.cmliussss.net
   ```

- 指定 `SOCKS5` 案例
   ```url
   /socks5=user:password@127.0.0.1:1080
   /?socks5=user:password@127.0.0.1:1080
   /socks://dXNlcjpwYXNzd29yZA==@127.0.0.1:1080 (默认激活全局SOCKS5)
   /socks5://user:password@127.0.0.1:1080 (默认激活全局SOCKS5)
   ```

- 指定 `HTTP代理` 案例
   ```url
   /http=user:password@127.0.0.1:1080
   /http://user:password@127.0.0.1:8080 (默认激活全局SOCKS5)
   ```

---

## 💻 客户端适配情况

| 平台 | 推荐客户端 | 备注 |
| :--- | :--- | :--- |
| **Windows** | [v2rayN](https://github.com/2dust/v2rayN), [FlClash](https://github.com/chen08209/FlClash), [mihomo-party](https://github.com/mihomo-party-org/mihomo-party), [Clash Verge Rev](https://github.com/ClashVerge/ClashVerge-Rev) | 全面支持 |
| **Android** | [ClashMetaForAndroid](https://github.com/chen08209/ClashMetaForAndroid), [FlClash](https://github.com/chen08209/FlClash), [v2rayNG](https://github.com/2dust/v2rayNG) | 建议使用 Meta 核心 |
| **iOS** | [Surge](https://surgeapp.com/), [Shadowrocket](https://shadowrocket.com/), [Stash](https://stashapp.com/) | 完美适配 |
| **MacOS** | [FlClash](https://github.com/chen08209/FlClash), [mihomo-party](https://github.com/mihomo-party-org/mihomo-party), [Clash Verge Rev](https://github.com/ClashVerge/ClashVerge-Rev), [Surge](https://surgeapp.com/) | M1/M2 完美兼容 |

---

## ⭐ 项目热度

[![Stargazers over time](https://starchart.cc/cmliu/edgetunnel.svg?variant=adaptive)](https://starchart.cc/cmliu/edgetunnel)

---

## 🙏 特别鸣谢
### 💖 赞助支持 - 提供云服务器维持[订阅转换服务](https://sub.cmliussss.net/)
- [NodeLoc](https://www.nodeloc.com/)
- [Alice](https://url.cmliussss.com/alice)
- [EasyLinks](https://www.vmrack.net?ref_code=5Zk7eNhbgL7)
- [ZMTO(VTEXS)](https://zmto.com/?affid=1532)

### 🛠 开源代码引用
- [zizifn/edgetunnel](https://github.com/zizifn/edgetunnel)
- [3Kmfi6HP/EDtunnel](https://github.com/6Kmfi6HP/EDtunnel)
- [SHIJS1999/cloudflare-worker-vless-ip](https://github.com/SHIJS1999/cloudflare-worker-vless-ip)
- [Stanley-baby](https://github.com/Stanley-baby)
- [ACL4SSR](https://github.com/ACL4SSR/ACL4SSR/tree/master/Clash/config)
- [股神](https://t.me/CF_NAT/38889)
- [Workers/Pages Metrics](https://t.me/zhetengsha/3382)
- [白嫖哥](https://t.me/bestcfipas)
- [Mingyu](https://github.com/ymyuuu/workers-vless)
- [Alexandre Kojève](https://t.me/Enkelte_notif/784)
- [eooce](https://github.com/eooce/Cloudflare-proxy)
- [Sukka](https://ip.skk.moe/)
- [zhangtaile](https://github.com/cmliu/edgetunnel/pull/999)
- [1345695](https://github.com/1345695/edcloudwasm)

---

## ⚠️ 免责声明

1. 本项目（"edgetunnel"）仅供**教育、科学研究及个人安全测试**之目的。
2. 使用者在下载或使用本项目代码时，必须严格遵守所在地区的法律法规。
3. 作者 **cmliu** 对任何滥用本项目代码导致的行为或后果均不承担任何责任。
4. 本项目不对因使用代码引起的任何直接或间接损害负责。
5. 建议在测试完成后 24 小时内删除本项目相关部署。

---

**如果您觉得项目对您有帮助，请给一个 Star 🌟，这是对我最大的鼓励！**