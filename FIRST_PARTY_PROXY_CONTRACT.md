# 同源代理与真实访客信息透传契约

本文档定义本仓库（`gaezon/umami`）与博客仓库（`gaezon/AstroPaper-blog`）在 Vercel 上通过同源代理采集访问统计时的跨仓库契约。

## 1. 脚本与上报路径契约

| 职责 | 博客同源路径 | Umami 上游配置 / 路径 | 说明 |
| --- | --- | --- | --- |
| 追踪脚本 | `GET /p/v.js` | `GET /script.js` | 博客通过 Vercel 静态 Rewrite 转发并配置 CDN 缓存 |
| 数据上报 | `POST /p/e.json` | `COLLECT_API_ENDPOINT=/e.json` → `POST /api/send` | `vercel.json` 的 `buildCommand` 默认注入 `COLLECT_API_ENDPOINT=${COLLECT_API_ENDPOINT:-/e.json}` |

Umami Tracker 会取 `document.currentScript.src` 的目录（`https://blog.gaazeon.com/p`）并拼接构建期注入的 `__COLLECT_API_ENDPOINT__`（`/e.json`），最终向同源 `POST /p/e.json` 发起上报。`.json` 后缀用于避免与博客站点 `trailingSlash` 重定向规则冲突。

## 2. 代理鉴权与共享密钥

- 双方 Vercel 运行时环境必须配置相同的环境变量 `UMAMI_PROXY_SECRET`。
- **博客侧（fail-closed）**：当 `UMAMI_PROXY_SECRET` 缺失或为空时，`/p/e.json` 直接返回 `503`（`Cache-Control: no-store`），拒绝在无鉴权状态下静默降级上报，避免产生缺失真实 IP / 地理位置的失真数据。
- **Umami 侧（对称 fail-closed + 保留直连兼容）**：
  - [src/lib/trusted-proxy.ts](./src/lib/trusted-proxy.ts) 使用 SHA-256 摘要 + `crypto.timingSafeEqual` 比对请求头 `x-umami-proxy-secret` 与 `UMAMI_PROXY_SECRET`。
  - 在 [src/app/api/send/route.ts](./src/app/api/send/route.ts) 入口处，凡携带 `x-umami-proxy-secret` 头但服务端 `UMAMI_PROXY_SECRET` 缺失/为空或密钥不匹配的请求，**直接返回 HTTP `403`**，绝不回退读取第二跳 IP/Geo 并写入失真记录。
  - 未携带 `x-umami-proxy-secret` 的普通直连采集请求保留原有行为，且忽略任何未鉴权的 `x-umami-proxy-*` 头。

## 3. 首跳 IP 与地理位置透传头

当 `x-umami-proxy-secret` 校验通过时，博客代理会剥离外部客户端传入的任何 `x-umami-proxy-*` 伪造头，并将首跳从 Vercel 边缘节点拿到的真实头映射如下：

| 博客首跳来源头 | 转发给 Umami 的自定义头 | Umami 消费位置 |
| --- | --- | --- |
| `x-real-ip`（兜底 `x-forwarded-for` 首个 IP） | `x-umami-proxy-ip` | [src/lib/ip.ts](./src/lib/ip.ts) `getIpAddress` |
| `x-vercel-ip-country` | `x-umami-proxy-country` | [src/lib/detect.ts](./src/lib/detect.ts) `getLocation` |
| `x-vercel-ip-country-region` | `x-umami-proxy-region` | [src/lib/detect.ts](./src/lib/detect.ts) `getLocation` |
| `x-vercel-ip-city` | `x-umami-proxy-city` | [src/lib/detect.ts](./src/lib/detect.ts) `getLocation` |

### 缺失国家头时的严格行为

当请求已通过 `UMAMI_PROXY_SECRET` 鉴权、但未携带 `x-umami-proxy-country` 时，`getLocation` 直接返回 `null`（存储 `undefined`），**绝不**回退读取第二跳已被 Vercel 覆写的 `x-vercel-ip-*` 请求头，也不尝试加载 Vercel 未打包的 MaxMind `GeoLite2-City.mmdb`。

### 代理请求的客户端 JSON 边界

当请求已通过 `UMAMI_PROXY_SECRET` 鉴权（`isTrustedProxyRequest` 为真）时，[src/lib/detect.ts](./src/lib/detect.ts) 的 `getClientInfo` 会忽略客户端 JSON 请求体中的 `payload.ip` 与 `payload.userAgent`（固定使用可信代理 IP、实际 HTTP `user-agent` 请求头并将 `skipHeaders` 设为 `false`），防止外部请求覆盖可信代理头或意外触发 MaxMind 本地库回退；未携带代理鉴权头的普通直连请求保持原有行为。
