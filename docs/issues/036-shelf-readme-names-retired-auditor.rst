# 036 书架 README 仍叫人用 bookgraph 审引用，这个工具已经换代成 lectern

:发现: 2026-12-14，小汤，整理工作区记忆时，把记在那里的这件未了的事送回来
:代码版本: ``495ccf3``，写下时项目里有未提交的改动，行号可能与这个提交对不上
:影响: 照 README 审书架引用的人找不到工具；引用断了没有人报
:涉及: ``bookshelf/README.md:26-29``

## 现象与复现

``bookshelf/README.md`` 的末尾说，书里的引用对不对由 workbench 的 bookgraph 审，入口是
``bookgraph.audit("micheng-ts/projects/asciidoc-abundant-tree")``，并要求挂在提交前的检查上。workbench 里已经没有 bookgraph：
``ls .aktant`` 只有 ``lectern``。照这一段做，第一步就找不到工具，所以眼下没有谁在审这个书架的引用；``pnpm check`` 只管书库构建得出来，
CI 也一样。

## 原因

bookgraph 换代成 lectern，打开的单位从一本书变成一个仓库，要仓库根上有 ``.quire/config.toml`` 才投影得了。这个仓库还没有这份配置。
同一次换代对别的项目意味着什么、复工时怎样做，写在 workbench 的 ``playground/p5/回来之前先读.md``。

## 修复要守住的

* 照 ``bookshelf/README.md`` 写的做，真的审得了书架上的全部书，绑不上与对上几节的都报得出来。
* 照字面读的书里，``xref:{某书}#节名[]`` 这类跨书写法会报成未解析；哪些要改、哪些等网页构建改从书帖取链接，逐类说清，不把它们混进真的断链里。
* GitHub 上没有这些工具，CI 不因此变红。
