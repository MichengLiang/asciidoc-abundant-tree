# 035 文档标题前写的 custom ID 没有进模型：不在 target 目录里，也不是文档标题的地址标签

:发现: 2026-12-07，小汤，自省第 3 项（标题切片）时实测
:代码版本: ``9d0a677``
:影响: ``xref:quick-ref[]`` 这样按文档标题的 custom ID 引用，在 label space 里绑不上；文档标题节点没有 ``aat:addressLabel`` 与 ``aat:metadataStartLine`` / ``aat:metadataEndLine``
:涉及: ``src/model.ts`` 的 ``TitleNode`` ；``src/parser-core.ts`` 构造 title 的那段；``src/rdf12-projection/heading-slice.ts`` 的 ``resolveDocumentTitleHeadingSlice``

## 现象

``[#quick-ref]\n= 速查\n\n导言。\n\n== 节\n`` 单文件解析：``targets`` 里没有 ``quick-ref``；RDF 的文档标题节点（heading-1）
有 headline、切片（从 ``[#quick-ref]`` 那一行起）与内容范围，没有 ``aat:addressLabel "quick-ref"`` ，也没有 metadata 的行范围。
节写同样的 ``[#id]`` 时这些都有。seekmoon 等书架的附录单独解析时就是这种写法。

## 原因

``TitleNode`` 只有 ``text`` 与 ``source`` ，没有节那样的 ``ids`` 、 ``idOrigin`` 与 ``metadata`` ；文档标题的 ID 也不登记进 target 目录。
06 号书第 2 章说标题的 custom ID 进 label space，文档标题是标题节点之一，却没有这条路径。

## 修复要守住的

- 材料已经有了：出处补丁把文档标题之前官方读掉的 metadata 挂在 ``document.header.sourceRange.metadata`` （``9d0a677`` 的前一个
  提交起），aat 用 ``officialMetadata`` 读它，与节同一个函数；官方把 ``[#id]`` 、 ``[[id]]`` 设成 ``document.id`` 。
- ``TitleNode`` 补 ``ids`` 、 ``idOrigin`` 、 ``metadata`` （09 号书第 5 章），文档标题的 ID 登记进 target 目录（第 8 章），投影写
  ``aat:addressLabel`` 与 metadata 行范围（06 号书第 2、3 章）；整本书与单文件含义相同。
- 改之前看清 book-entry 的入口文件：书的 ``book.adoc`` 文档标题前一般没有 metadata，但规则要一样。
