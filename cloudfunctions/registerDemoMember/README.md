# ITW 体验注册

体验版注册页调用此函数。函数使用微信调用上下文中的用户身份，并仅向 CloudBase 的 `users` 模型写入体验数据。认证和员工申请均以普通会员身份等待审核。

在 `miniprogram-2026-d7e2q4t739a5d49` 环境中使用 Node.js 20，入口为 `index.main`。部署到体验环境使用时，需要安装此目录的 npm 依赖，并在云函数设置中配置以下环境变量。

| 变量 | 值 |
| --- | --- |
| `ITW_DEMO_REGISTRATION` | `enabled` |
| `ITW_DEMO_WECHAT_APPID` | 已关联 CloudBase 环境的微信小程序 AppID |

在微信开发者工具中使用同一 AppID。提交一条样例注册后，在 `users` 的体验数据中核对姓名、关注行业、会员身份和审核状态。短信通知可以在腾讯云国内短信控制台用已通过的签名和正文模板单独测试。
