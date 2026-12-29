// Reference-only vendor authentication help. Never accepts, reads, or sends
// credentials; callers must render plain text and fixed official HTTPS links.
const guides=Object.freeze({
 codex:Object.freeze({url:'https://learn.chatgpt.com/docs/auth',account:'在终端运行 codex login，然后在官方浏览器页面登录 ChatGPT。',key:'若使用 OpenAI API 密钥，按官方说明通过标准输入登录，不把密钥写在命令参数里。API 费用与 ChatGPT 订阅分开。',check:'在终端手动运行 codex login status。登录状态不等于模型连接已通过。'}),
 dsh:Object.freeze({url:'https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md',account:'打开 DeepSeek Harness，在它自己的设置中选择支持的 DeepSeek 账号授权方式（不同版本可能不同）。',key:'使用 API 时，在官方工具的设置 → 模型中填写密钥并保存。不要填在 CLI Graph 里。',check:'在 DSH 自己的设置中查看配置；账号授权不代表无界面命令可用。'}),
 'kimi-code':Object.freeze({url:'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html',account:'在终端启动 kimi，输入 /login，选择 Kimi Code 账号并按提示登录。',key:'如果使用 Kimi Platform API 密钥，在同一个 /login 流程里选择对应平台，并在 Kimi CLI 内填写。',check:'在 Kimi 的登录流程内核对结果；账号订阅与平台 API 额度可能不同。'}),
 'minimax-code':Object.freeze({url:'https://github.com/MiniMax-AI/minimax-code#2-sign-in-or-bring-your-own-api-key',account:'在终端运行 mcode login；国际账号可按官方文档使用 mcode login --region global。',key:'如需自备 API 密钥，在 mcode 的 /provider 中按官方说明配置；不要把明文密钥写在命令参数里。',check:'在 mcode 中查看 /status。账号计划和 API 费用取决于自己的服务提供方。'})
});
export function authenticationGuide(id){return Object.hasOwn(guides,id)?guides[id]:null;}
