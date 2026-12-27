@README.md

# 开发须知

## 规则

- 仓库是公开的：不要提交密钥、聊天记录、数据库、`.wwebjs_auth` 或服务器信息。
- 生产只通过 `scripts/deploy.sh` 更新，不要直接在服务器上改代码。部署会重启 bot。
- 不要把生产的 `.wwebjs_auth` 复制到本机，两边共用登录会话可能冲突掉线。

## 验证

- 改完先跑 `npm test`，再用 `npm run sim` 实测（真实 API 调用，会产生少量费用）。
- 改了提示词、工具或 `services/ai/providers/`，主备两家都要测。让主模型失败即可测到备用：
  `OPENAI_API_KEY=invalid npm run sim`（语音转写也用 OpenAI，此时不可用）。
- 模拟器不经过 `app.js`，连接、定时任务和退出逻辑要另外验证。

## 容易踩的坑

- 对话历史只存文字，模型看不到以前的工具调用。会改数据的工具，要把当前状态写进系统提示
  （见 `services/ai/prompt.js` 的提醒列表），否则模型会以为没做过而重复执行。
- 配置里只写模型档位。`initialModels` 只是起点，实际使用的型号记录在数据库的 `model_state` 表，
  用 `npm run models` 查看。

## 已定的取舍

- 继续用 whatsapp-web.js，不换 Baileys；内存增长靠每周重启解决。
- 忽略频道消息。
- 所有人可用，靠每日限额控制费用。
- 模型自动升级，不通知。
