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

## 解决

:提交: 关闭本记录的那一个提交（``git log --follow --diff-filter=AR -G '^## 解决$' -- docs/issues/closed/035-document-title-custom-id-not-modeled.rst``）

文档标题与节同形：``TitleNode`` 在有标题行时带 ``metadata``（官方读文档头之前确认读掉的行，``officialMetadata`` 读
``header.sourceRange.metadata``）与 ``ids``（``heading-ids.ts`` 的 ``documentTitleIds``：metadata 里最后写下的 ID，没有时取标题
末尾的 ``[[id]]``）；三种模式相同。文档的 ID 以 ``section`` 类型进 target 目录。投影里文档标题节点写 ``aat:addressLabel``
（structure-projector 不再只取节的 ids）与 ``aat:metadataStartLine`` / ``aat:metadataEndLine``（切片带上 title 的 metadata，
投影不再只给节写 metadata 范围）。标题的 ID 规则（节、离散标题、文档标题）收进新文件 ``src/heading-ids.ts``，照字面模式
与默认模式共用。规约：09 号书第 5 章「Title」、第 8 章「Target Catalog」，第 13 章改为指向第 5 章。

新测试 ``test/document-title-id.test.ts``：单文件下 ID、metadata、target 与 RDF 的 addressLabel、metadata 行与绑定；末尾
``[[id]]`` 与"两样都写只取上方的"；book-entry 下从章文件引用书的 ID。四处变异（标题身份、目标登记、切片 metadata、投影
metadata）各有测试失败。裁判比对 v0.9.2：aat 书架 06–12 号书三元组逐条相同，JSON 只多 ``title.ids: []``；照字面的全
工作区语料只有 58 个写了文档 ID 的文件多出那个 target。
