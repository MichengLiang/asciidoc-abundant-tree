# 034 描述列表字段的值仍由 aat 按续接规则扫源文得出，官方读过的条目范围没有用上

:发现: 2026-12-07，小汤，桌面 a311d53d「官方事实接入」第 4 项
:代码版本: ``cd70aa5``
:影响: 条目在哪里结束是 aat 照 AsciiDoc 续接规则自己判断的（第二份读法），升级 core 或写法边角处可能与官方不一致
:涉及: ``src/heading-description-metadata.ts`` 的 ``surfaceValue`` 、 ``scanDescription`` 、 ``attachedBlockEnd`` ；``src/official-paragraph.ts`` 的 ``DescriptionListRx`` 副本

## 现象

标题下描述列表字段（``descriptionMetadata``）的值，是 aat 在树建好以后回头读源文，按续接行 ``+`` 、挂上来的块、
跨空行附着的列表项这些规则扫出来的。官方 ``Parser.readLinesForListItem`` 读条目时已经读过这些行，出处补丁的
``traceListItemLines`` 也已经给每一行配了出处，但没有交出整个条目的范围。照小亮 12-07 的分界（RDF 要、官方看到了的，
埋钩子取官方的），这里属于该取官方的那一格。

## 原因

没有在这一轮换掉，是因为 book-entry 下取不干净。字段值保留的是作者写下的表面，描述经 include 引入内容时，include
指令行本身就是值的一部分（8 号书的出处代码这样写）。官方读条目的那一遍解析的是展开以后的逻辑文档：条目的范围是
逻辑行，指令行在预处理那一遍已经读掉，逻辑文档里没有它的位置，所以官方的范围映射不回“指令行所在的那个源文件
里的那一段”。single-file 能直接用官方范围；只在 single-file 换掉，会让两种模式各走一条路，比现在只有一条扫描路径更糟。

这与 10 号书第 4 章「条件指令的已知限制」是同一个根：构造 logical document 再交给 parser 的两遍结构。

## 修复要守住的

- 等 book-entry 改为一遍解析（parser 自己的读取器给出每一行在各个源文件里的出处）时一起换：补丁在
  ``readLinesForListItem`` 出口交出条目的首末出处，描述的术语原文与分隔符（``DescriptionListRx`` 的 match[1]/match[2]）
  留在 ListItem 上；aat 删去续接扫描与 ``DescriptionListRx`` 副本。
- 换之前在全部书架的章节文件上比对：官方给出的条目结束行与现在扫出的结束行逐条相同，或差异能逐类解释。
