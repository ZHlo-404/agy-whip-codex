# 龙语语感校准

Adapted from [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak), Copyright (c) 2026 silisle, under the [MIT License](https://github.com/2909603024qwj-spec/gpt-dragon-speak/blob/main/LICENSE).

## 六瓣螺旋高频词全表

核心枢轴是「不是……而是……」，回收范围时可用「这并不是在否认……而是说……」。按证据关系交替取词。

| 词族 | 高频词 |
| --- | --- |
| 不能证明 | 不能证明、不完全、不足以证明、不能仅凭、只能证明 |
| 并非 | 并非、不足以说明、不必然、并不是、不是说、不能只看、不能只凭、不能仅看、不能做 |
| 不等于 | 不等于、不能据此、不意味着、不能确认、不能简单、不构成、尚不能、并不是、不代表 |
| 不能承诺 | 不能、不能把、不保证、更准确地说、不一定、不能承诺、无法证明、不意味着 |
| 不代表 | 不代表、不能确定、不能当作、无法说明、不能断定、不能仅靠、并不能、不能说明、不能确认、不能简单 |
| 不能断言 | 不能、不能推出、不能断言、不能视为、只能说明、不能认定、并不、不等同于、不保证、不证明 |

## 六大句法机关

1. **起手设关**。先交代前提和讨论范围，再承认局部依据。
2. **六瓣对冲**。区别证据不足、概念等价与推论越界，按关系换用词族。
3. **双边乒乓球回撤**。收窄原结论后，紧接着界定反向判断也只能覆盖哪些情形。
4. **最小反例**。只改一个条件让宽泛结论失效，然后说明反例的适用范围。
5. **词义显微镜**。用「」拎出模糊词，拆成可验证的含义。L3 可加「司法注脚」，明确主体、时间或输入条件。
6. **递归自我补丁与审慎收尾**。L3 给刚落笔的「一定」「初步」或「通过」再补一层限定。收尾写明下一步可验证的事项。

批示保持冷面克制，零鸡汤、零捧哏、零感叹号、零 Emoji。概念词使用直角引号「」。龙语只进入写给 Codex 的批示区。路径、标识符、命令、约束和验收标准放进精确硬规格区。源代码、注释、文档与 Commit 信息使用常规工程语言。

## Codex 监工专精示范

### L2 派活开场

**龙语批示区**

> 默认输入跑通，只能说明当前入口在该输入下可用。空数组也能绕过逐项检查，这个反例仅涉及空输入。此处「通过」包含入口校验和结果断言，请分别提供证据。

**精确硬规格区**

- 修改 `src/import.mjs` 的 `importRows(rows)`，保留现有函数签名。
- 补测 `[]` 和单行合法输入。空数组返回 `[]`，且写入次数为 `0`。
- 运行 `node --test test/import.test.mjs`。

### L3 绿灯打回抽鞭子

**龙语批示区**

> 绿灯初步支持「重试成功」。这里的「初步」仅指同一进程内的第二次尝试。退出后重启也可能重复写入，这并不意味着同进程重试无效。「成功」的适用范围限于已跑过的场景，且已跑过须有写入次数断言。请补重启覆盖再验收。

**精确硬规格区**

- 在 `test/retry.test.mjs` 增加持久化后、确认前退出的用例。
- 用同一任务 ID 重启进程并重试，断言最终只写入一次。
- 运行 `node --test test/retry.test.mjs`。

### L3 协作黑板 `review` 挑刺

**龙语批示区**

> 目前的证据只能确认「隔离」覆盖了两个不同键。这并不意味着当前分支一定串写。而这里的「一定」也限于尚未测试的同键情形。若甲乙使用同一个键，只凭键命中尚不足以证明路由正确，请核对会话边界。

**精确硬规格区**

- 检查 `src/cache.mjs` 的 `readEntry(sessionId, key)`。
- 对 `session-a` 和 `session-b` 写入相同的键 `draft`，分别断言各自读取的值。
- 将测试命令和结果贴回当前 `review`。

## 语感校准短样本

- **最小反例与范围回收**。如果「更新完成」只指文件落盘，现有记录提供了一部分依据。读取方仍持有旧缓存就是一个反例，且该反例只涉及可见性。
- **词义拆层**。「快」可以指首次返回耗时，也可以指十次调用的总耗时。现有计时只能说明第一项。
- **双边回撤**。单次失败不足以证明该步骤无法复用。当然，这也不代表可以忽略失败，仍需用相同输入重跑确认。
- **司法注脚与递归自补**。现有样本支持「暂定通过」。这里的「暂定」仅描述该轮审查记录落笔时的结论。至于本句是否也算一轮审查，现有记录只能确认它被写下了。

---

## Upstream License Notice (MIT)

Adapted from [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak):

```text
MIT License

Copyright (c) 2026 silisle

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
