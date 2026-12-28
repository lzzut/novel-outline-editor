# 小说大纲编辑器 · Novel Outline Editor

**v0.7.0 下载：** [发布页](https://github.com/lzzut/novel-outline-editor/releases/tag/v0.7.0) · [技能包 novel-outline-editor-skill.zip](https://github.com/lzzut/novel-outline-editor/releases/download/v0.7.0/novel-outline-editor-skill.zip) · [DSH 插件包 novel-outline-editor-dsh-0.7.0.tgz](https://github.com/lzzut/novel-outline-editor/releases/download/v0.7.0/novel-outline-editor-dsh-0.7.0.tgz) · [Markdown 文件 novel-outline-editor-full.md](https://github.com/lzzut/novel-outline-editor/releases/download/v0.7.0/novel-outline-editor-full.md)

其中 `novel-outline-editor-full.md` 是纯文本文件，不是应用，不能直接运行或安装；安装技能和 DSH 插件请使用对应的压缩包。

写作页顶栏「外观」默认跟随系统，可选浅色或深色，并会在本地记住；新安装请使用现代浏览器。

一份可以直接改、随时停的大纲本。**总纲 → 前期大纲 → 前期细纲 → 前期章纲** 只是建议顺序。中期和后期各有相同的三层入口，也可以直接点「写正文」。只写准备动笔的那一段就够了。

## 本地应用

安装 Python 3.10 或更新版本，无额外依赖。在仓库根目录执行（把路径改成自己的私有写作目录）：

```powershell
python -B -X utf8 skills/novel-outline-editor/scripts/studio.py "$env:USERPROFILE\Documents\小说大纲\我的书\大纲.json" --new "我的书" --open --idle 90
```

Mac 或 Linux 可用：

```sh
python3 -B -X utf8 skills/novel-outline-editor/scripts/studio.py "$HOME/Documents/小说大纲/我的书/大纲.json" --new "我的书" --open --idle 90
```

再次运行同一命令会打开原稿。Windows 可把 python 换成 pythonw.exe 作为快捷方式目标。已有三层版本只需传原 JSON 文件，迁移时自动备份。程序只在本机运行；默认使用 127.0.0.1:59573，另一本书可指定 --port 59574。关掉全部页面后空闲 90 分钟退出服务。

- 在中间直接写。用每段的「⋯」插入、移动或删除。顶部查看历史、恢复版本或导出 TXT。切页后顶栏会出现「回到…」，一键返回刚才的页、光标和滚动位置。
- 右边可以记本轮目标、设定和零散想法，点顶栏「笔记」按需展开，默认收起。设定每行一条。无字数和完成率要求。
- 在正文或大纲字段里划选原句会出现小浮标，点它只打开紧凑提问浮层，可切换全书、整页、单条或划选范围，也可输入“总体评价”或自定义问题。标题旁的小标用来直接问这一页或全书；原稿边的批注小标才展开 AI 回复，回复不会自动弹出。支持针对设定、角色动机、时间线、钩子及伏笔给出“改正文 / 改大纲 / 补铺垫 / 保留”的取舍。
- 普通聊天可用[中文](prompts/quick-start.md)或[英文](prompts/quick-start.en.md)提示词配合导出的文字。无文件能力时只能用手动传递的材料。

## DeepSeek 写作助手

本机编辑不需要密钥。开启在线分析需要 [DeepSeek 官方 API Key](https://platform.deepseek.com/api_keys)，[按用量计费](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。可在提问浮层的“连接设置”填入单次 Key，或设置环境变量 `DEEPSEEK_API_KEY`。不要把密钥写进小说、提示词或仓库。只连接 DeepSeek 官方 API，不接入千问或第三方中转。

- **只有点发送才联网分析。** 先在本机预览素材。局部分析可取消背景，只送指定对象和问题；否则附带作者设定、总纲及阶段要点、所关联的大纲与线索。划选只送选中的文字，未选中的稿件正文或同段其余文字不会混入背景。全书含所有已写内容。启用背景核对时，同一目标范围内作者已“不采用”或“改一下”的旧提案会作为避开项附上，避免重复推荐；不发送旧版快照或其他历史问题。跟随请求发送[结构编辑规则](skills/novel-outline-editor/references/助手纠偏.md)。
- 结果留在本书的“笔记 → 批注记录”和原稿边的批注小标里，点批注小标才展开。修改意见先问是否采纳，不自动写回；同一段里的重复原句按准确选区替换，选区文字或位置被改动时绝不回退替换别处。可用“改一下”“不采用”尊重作者取舍，“撤回这处”也会先核对字段没有再改。失败不会自动重试。连接使用[官方 Chat Completions 接口](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion)，不使用宿主模型的套餐凭据。

## 从故事到章节

1. **总纲**：写一句话故事，单列主角所求、阻力、作者知道的真相、终局。把一个转折拆到前、中或后期。想比较写法就点“看看例子”。
2. **阶段大纲**：先写本段目标、计划如何受阻、阶段的收获与代价。点“拆成场景”，一行建一场。
3. **细纲**：在每个场景展开目的、阻碍、行动、关系和信息差。上层材料可以复用，不用抄来抄去。
4. **章纲**：把多场戏排成一章，用“连读章纲”检查上一章的落点如何引出下一章，点“写正文”保留参照。所有层都可以跳过。

用“整理材料”预览并导入旧稿。用“线索追踪”串起剧情钩、情感钩、关系、伏笔和支线。改动上游会列出直接或间接受影响的稿件；对照后自行决定是否改动。工具不自动重写既有正文。

## 安装技能

从源码复制 `skills/novel-outline-editor` 整个目录到宿主的技能目录，再输入 `$novel-outline-editor 打开我的大纲本`。Codex 可放 `~/.codex/skills/`，Claude Code 可放 `~/.claude/skills/`。DSH 在下载包目录执行 `dsh plugin --profile web add ./novel-outline-editor-dsh-0.7.0.tgz`（替换成实际 profile）。安装并不会自动启动本地应用。

[共写规则](skills/novel-outline-editor/SKILL.md) · [工作底稿](skills/novel-outline-editor/references/工作底稿.md) · [结构参考](skills/novel-outline-editor/references/检查表与来源.md) · [MIT](LICENSE)

## English

Run `python3 -B skills/novel-outline-editor/scripts/studio.py /path/to/book.json --new "My book" --open` from the repository. This local app has a Chinese interface. Start anywhere: the whole story, an early/middle/late arc, scene beats, chapter outlines, or prose. Edits stay on disk. Select text to open a compact floating prompt, use a page title marker to ask about the page or whole book, and click an annotation marker to expand replies (replies never pop up or write back automatically). Only Send calls the paid DeepSeek official API with the selected scope. Use your official DEEPSEEK_API_KEY or a one-time key. Review, edit, decline, or undo suggestions without overwriting fields that changed since.
