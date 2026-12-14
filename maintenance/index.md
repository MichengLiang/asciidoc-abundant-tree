# 维护 asciidoc-abundant-tree

写给改这个包、发这个包的人。包是什么、怎样用，读 [README](../README.md)；规约在 `bookshelf/books/` 的 06（RDF 投影）、09（解析器）、
10（book-entry）三本书里，行为要变，先改规约再改代码。还没做的事在 `docs/issues/`。

## 门禁

`pnpm check`，加上 `pnpm check:browser`（浏览器里跑一遍，含 projection-teacher 的 e2e）。

## 谁在用本地这一份

有些书架与工具用 `link:` 指着这个仓库，读的是 `dist/`，所以这里一构建，它们立刻用上新的。在 workbench 根目录查此刻有谁：

```bash
rg -l 'link:.*asciidoc-abundant-tree' -g package.json projects playground
```

- 跟上新版是它们自己的事，这边不替它们逐个验。
- quire 是例外：它的 AsciiDoc 前端起 `dist/cli.mjs --serve --mode literal`（读法在 09 号书第 13 章）。改了照字面模式，或 core 补丁里
  照字面的开关，就是改 quire 读到的东西，要去跑它的 `just check`。
- 书架装依赖用 `pnpm install --ignore-workspace`，免得被上层目录的 pnpm 工作区收进去。
- 工作区模板（`micheng-ts/projects/asciidoc-multi-book-workspace`）的测试跑在 `link:` 的这一份上，看不出模板写给别人的版本范围已经落后。
  这边发了破坏性版本，就去升它的 `templates/default-workspace/package.json.template`，并给它发版；怎样发读它自己的文档。

## 让上一版当裁判

每一轮收尾都做：新旧两版投影同一批书，差异要能逐类说出原因，写进发版提交的正文。手写的断言只盖得住想到的，真书盖得住没想到的。

1. 铺出上一版并构建：

   ```bash
   git worktree add --detach tmp/wt-base v<上一版>
   ln -s ../../node_modules tmp/wt-base/node_modules
   (cd tmp/wt-base && pnpm exec tsdown)
   ```

   这一轮升的是依赖本身（例如 `@asciidoctor/core`）时不能用链接：基线会跑在新依赖上，比了等于没比。改成在 worktree 里
   `pnpm install --frozen-lockfile`，照旧的锁文件装。

2. 两份 `dist` 紧挨着跑同一份输入。书是活的，随时有人在改，隔久了比的就是书的变化：

   ```bash
   node maintenance/oracle.mjs <dist 目录> <book.adoc> <书架目录> <输出前缀>
   ```

   书用这个仓库自己书架上的全部：`bookshelf/books/*/book.adoc`。

3. `.ttl` 用 pyoxigraph 比三元组的集合，被删掉的逐条去看同一主语、同一谓词的新值；`.json` 递归比路径。
4. 完了 `git worktree remove --force tmp/wt-base`。

## 发版

1. 改 `package.json` 的版本与 `CHANGELOG.md`，提交。
2. `git tag -a vX.Y.Z -m X.Y.Z`，推 `main` 与标签；标签触发发布，流程在 `.github/workflows/publish.yml`。
3. 发布用仓库的 secret `NPM_TOKEN`。npm 报 401 时是它过期了，在交互式终端里换上新的：`printf %s "$NPM_TOKEN" | gh secret set NPM_TOKEN`。

升 `@asciidoctor/core` 要重打补丁，做法在 09 号书第 11 章「带出处的 core」。

## 写测试时

- 测试里的假对象照 core 的真实形状写，例如 `Cell#lines` 是方法，不是数组。
- 写期望之前，先对一遍官方的 AST：引语的第一行写成 `> 术语:: 解释` 时，先匹配的是描述列表，引语不成立。
- 期望可能和代码错在一起。改坏一条分支，看有没有测试变红，才知道它被守着。
