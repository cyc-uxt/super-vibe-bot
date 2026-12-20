# Super Vibe Bot 0.18.0 · 从空白开始

## DSH 插件

在 Super Vibe Bot 的插件设置里选择「仅下方虚影」「仅上方预览」或「上下都显示」。默认只在输入框显示候选，上方保留序号和快捷键。行尾空间不足时，虚影另起一行。仅下方模式中，输入框达到高度上限时会尝试在输入框下沿另留一行。默认按 Tab 采用，Shift+Esc 换一条。两项都可以在「快捷键」里修改。插件会检查两个动作是否用了同一个按键，以及 DSH 已报告的冲突。单独的 Esc 由 DSH 处理。

点击插件名旁的「检查更新」会查询 GitHub Releases 的最新稳定版。确认前不会下载安装包。使用本机网页和标准插件目录的用户可确认安装带 SHA-256 校验值的 DSH 压缩包。插件将覆盖的文件先备份到 ~/.dsh/backups/super-vibe-bot，保留个人词库与设置。更新后请重启 DSH。其他安装方式请通过版本链接手动下载。

## OpenCode

**Windows 试用**　双击项目根目录的 START.cmd。它会在 OpenCode 的输入框里显示建议。需要本机有 Node.js 和已配置可用模型的 OpenCode。验证过的宿主版本为 OpenCode 2.1.4。

## 不知道做什么也可以用

光标放在空白输入框里，稍等模型生成灰字。也可以打几个字，描述不方便的地方、一个感觉，或者只说“我也说不清”。不用先决定做软件、画面、声音还是别的东西。

- **Tab** 把眼前的建议填进草稿。可以删改，可以再等一个建议。
- **Shift + Tab** 跳过它。当前候选看完后，插件把刚跳过的表达带给模型，请它换个方向。它可能仍会给出相近的想法。
- **Esc** 收起。没有合适的建议时，继续用平常的话打字就行。
- **Enter** 由你发送给开发助手。助手会根据会话、可用工具和权限执行请求。想改主意时直接说不喜欢哪里。已经明确的目标可以直接动手，无需填表或完成固定步骤。

建议是可编辑的猜测。插件没有读心能力。你不发送就不会把建议当成开发指令执行。模型预测本身会发起请求，可能产生费用。插件不自动批准外发、付款、部署等操作。

## 项目和配置放在哪里

- 双击 START.cmd 时默认打开本副本的 .svb-preview/ideas 文件夹。也可把自己的项目文件夹拖到 START.cmd 上，在那个项目里打开。重要项目请保留版本备份。
- 启动器只在它自己的进程里设置 XDG_CONFIG_HOME，使用 .svb-preview/config/opencode/opencode.json 和 OpenCode 的 --standalone 模式。不会替换你已安装的旧插件。预览配置与全局配置分开，OpenCode 自身的数据、登录、缓存和项目设置仍可能共用。预览模式没有复制全局的模型配置、其他插件和自定义选项。
- 如遇模型不可用、空白或 503，可在 OpenCode 的模型菜单选择可用模型，或在 /super-vibe-bot 内指定预测模型。更换模型可能改变数据接收方和费用。关闭“模型整句预测”后保留本地词库和对话复用；离线不会伪造新创意。
- 请保留整个项目目录。启动器依赖相邻的 scripts 和 adapters 目录。移动目录后若提示路径改变，请同步修改预览配置中的插件地址。

## 其他宿主

DSH 的模型层也支持空白输入和连续补全。DSH 请按 Shift+Esc 换候选，按 Esc 收起。上方提示栏显示实际条数和当前按键。在该目录执行 node scripts/install.mjs --target dsh 可查看安装计划。VS Code 保留本地词库。Codex 等 MCP 客户端可使用 node adapters/mcp/server.mjs 启动本地服务，调用 super_vibe_bot_explore 或在支持 MCP prompts 的客户端中使用 explore。可以不带参数，也可以提供用户原话 idea 和近期感受 reactions。MCP 提供给当前助手的上下文，由当前助手推理或执行，不会替换 Codex 自带的输入框。

## 隐私和验证

DSH 和 OpenCode 的模型层默认开启。即使不按回车，输入草稿、最近对话片段、跳过的建议和词库提示也可能提交给宿主配置的模型。跳过记录只在运行时保留最近六条。凭据过滤并不完备。敏感内容请先关闭模型预测，并注意宿主本身的存储和发送行为。

使用 Node.js 22 或 24 运行 npm run build、npm test 和 npm run evaluate。evaluate 默认只核对输入传递，不给生成质量打分。显式设置 SVB_CHAT_URL 和 SVB_CHAT_MODEL 后会向配置的兼容服务发起七次合成输入测试，SVB_CHAT_KEY 可选。可选浏览器测试依赖 playwright-core 和 Edge，运行 node tests/browser-smoke.mjs。它使用模拟宿主与模型。

独立接入请导入 adapters/predict.mjs，使用 predictDraft({draft,rows,skipped,model,signal})。rows 为当前会话中带 kind（user 或 assistant）和 text 的对象数组。skipped 为本轮跳过的表达。model 可使用 chatProvider({url,model,apiKey}) 或 codexProvider({rpc,threadId,expectedTurnId})。Codex 调用方需要传入启用实验接口且已有加载会话的 App Server 连接。该接口还会使用会话本身的上下文。该模块不自动连接用户账号。
