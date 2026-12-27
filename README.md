# 小说大纲编辑器 · Novel Outline Editor

**读者还想翻页吗？如果想，是为了谁，在等什么？** 从一句脑洞排出可写的章纲，或审读已有大纲，找出最可能让读者停下的节点。只谈剧情结构和人物选择，不给文笔打分。

[下载 v0.1.0](https://github.com/lzzut/novel-outline-editor/releases/tag/v0.1.0) · [看两份改稿案例](skills/novel-outline-editor/references/原创对照案例.md) · [长篇工作底稿](skills/novel-outline-editor/references/工作底稿.md) · [方法与来源](skills/novel-outline-editor/references/检查表与来源.md) · [MIT](LICENSE)

## 先试一句

> 妹妹瞒着姐姐出海。姐姐用掉了唯一一次开潮门的机会，救她回来。第三章两人喝粥，姐姐替她签了放弃领航员补考的申请，妹妹说“谢谢”。第四章姐姐再次开门救人，第五章妹妹拿到了证。保留喝粥和结局，哪儿会让我弃书？

**编辑意见示例**：我会在“谢谢”那里停下。我等着看姐姐付出这么大代价后，还敢不敢让妹妹自己选。让姐姐把笔递回去，妹妹仍说“谢谢”，但她勾的是补考。下一次遇险，姐姐已不能开门，只能报水深，由妹妹决定是否改走第一章埋下的浅道。

一次报数既给了救援必需的信息，也回答了“姐姐还信不信她”。同一难题带着上次的后果回来，才有了下一轮选择。

## 选一个入口

| 使用环境 | 怎么开始 |
| --- | --- |
| DeepSeek、Qwen、ChatGPT、Gemini 等纯聊天 | 复制[精简提示词](prompts/quick-start.md)后贴大纲；英文可用 [English prompt](prompts/quick-start.en.md)。 |
| 支持上传文档的模型 | 上传[完整单文件](https://github.com/lzzut/novel-outline-editor/releases/download/v0.1.0/novel-outline-editor-full.md)，让模型按其中的规则审稿。文件包含底稿、检查表和案例。 |
| Codex | 把[技能 ZIP](https://github.com/lzzut/novel-outline-editor/releases/download/v0.1.0/novel-outline-editor-skill.zip)解压到 `~/.codex/skills/`，新会话输入 `$novel-outline-editor`。 |
| Claude Code | 将同一 ZIP 解压到项目的 `.claude/skills/` 或用户的 `~/.claude/skills/`，使用 `/novel-outline-editor`。 |
| 其他 Agent Skills 客户端 | 将 [novel-outline-editor 目录](skills/novel-outline-editor)放入该客户端指定的技能目录，保留 `SKILL.md` 与 `references/` 的相对位置。 |
| DeepSeek Harness | 用下方的自定义索引，或下载 [DSH 安装包](https://github.com/lzzut/novel-outline-editor/releases/download/v0.1.0/novel-outline-editor-dsh-0.1.0.tgz)。 |

### DeepSeek Harness

**发现页**：在支持自定义插件索引的 DSH 中启用该功能，打开「插件 → 发现 → 添加索引源」，粘贴下面的地址并搜索“小说大纲编辑器”。这是本项目自己的索引，安装来源固定到对应发行版本的 Git 提交。

```text
https://raw.githubusercontent.com/lzzut/novel-outline-editor/main/dsh-index.json
```

**命令行**：在下载包所在目录运行。把 `web` 换成你实际使用的 profile，例如 `desktop` 或 `headless`。

```sh
dsh plugin --profile web add ./novel-outline-editor-dsh-0.1.0.tgz
```

重载对应客户端或新开一次会话，输入「用 novel-outline-editor 检查我的第 3 章……」。插件通过 DSH 自带的技能提供器注册一项技能，不含安装脚本或额外运行依赖，沿用已配置的模型。无需 npm 账号或单独配置密钥。

## 它会检查什么

- **追读动机**：指出哪一章、什么选择使期待落空，给出最小改法和代价。安静的日常也可以兑现承诺。
- **重大事件的余波**：对照前后情节与情感钩子，追踪双方各自的判断和行动，检查主支线如何改变彼此的计划。
- **铺垫和回收**：分清作者、人物、读者分别知道什么。改动节点后，列出后面需要一起改的章节。
- **二创**：按作者指定的原作版本、改动范围和可核证据判断。保留合理的分歧；资料不足时标记待核。
- **长篇续接**：上下文较短时一次处理一个事件，保存本轮给出的续接摘要，下次连同相关章节一起粘贴。提案和作者定案分开。

## English quick start

Paste the [standalone English prompt](prompts/quick-start.en.md) into any chat, then provide a premise or a chapter outline. For example: *Keep the sisters' reunion. Where might a reader stop, and how can the same choice advance the rescue plot and their trust?*

For Agent Skills, unpack the [skill ZIP](https://github.com/lzzut/novel-outline-editor/releases/download/v0.1.0/novel-outline-editor-skill.zip) under the client's skills directory. For DeepSeek Harness, use the index or install the release tarball with the command above. The full guide and examples are in Chinese. The editor follows your requested language. Compatibility depends on the host's file and skill support; a chat prompt needs neither.

[Editorial instructions](skills/novel-outline-editor/SKILL.md) · [MIT license](LICENSE)
