// 把一本书投影成 <输出前缀>.ttl 与 .json。两个版本的 dist 各跑一次，比的就是这两份；步骤见 index.md《让上一版当裁判》。

import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [dist, entry, shelf, out] = process.argv.slice(2);
const { parseAbundantTree, rdf12 } = await import(
	pathToFileURL(join(dist, "index.mjs")).href
);
const config = join(shelf, "adoc-books.config.mjs");
const shelfConfig = existsSync(config)
	? (await import(pathToFileURL(config).href)).default
	: undefined;
const declared = shelfConfig?.documentRoot;
const includeResolvers = shelfConfig?.includeResolvers ?? [];
const root = resolve(shelf, declared ?? ".");
const t0 = performance.now();
const document = await parseAbundantTree({
	sourcePath: entry,
	mode: "book-entry",
	documentRoot: root,
	includeResolvers,
});
const ms = Math.round(performance.now() - t0);
const { ttl } = await rdf12(document, { documentRoot: root });
writeFileSync(`${out}.ttl`, ttl);
writeFileSync(`${out}.json`, JSON.stringify(document, null, 1));
console.log(
	JSON.stringify({ ms, root, diagnostics: document.toolDiagnostics?.length }),
);
