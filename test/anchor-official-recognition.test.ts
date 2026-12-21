import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAbundantTreeFromSource } from "../src/browser-parser";
import type { AbundantDocument } from "../src/model";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 锚点由官方认定（09 号书第 8 章 Anchor Occurrence；asciidoc-abundant-tree#026）：行内锚点看官方转换时
// convert_inline_anchor 接到了谁，与 xref 同一个机制；块锚点、节标题末尾的锚点与参考文献条目看 refs 目录里的登记。
describe("anchors recognized by Asciidoctor", () => {
	it("leaves out anchors written inside passthroughs", async () => {
		const document = await parse(
			"= T\n\n== 甲\n\n写法：`pass:[[[锚点]]]`，真锚点 [[真锚点]] 在这里。\n\n+++[[三加号]]+++\n",
		);

		expect(anchorIds(document)).toEqual(["真锚点"]);
		expect(
			document.targets
				.filter((target) => target.targetType === "inline-anchor")
				.map((target) => target.id),
		).toEqual(["真锚点"]);
	});

	it("keeps anchors that Asciidoctor converts but does not catalog", async () => {
		const document = await parse(
			[
				"= T",
				"",
				"== 节标题 [[sec-anchor]]",
				"",
				"术语:: 描述里 anchor:desc-anchor[] 在这里",
				"",
				"* 列表项 [[li-anchor]]",
				"",
				"|===",
				"|单元格 [[cell-anchor]]",
				"|===",
				"",
				".块标题 [[title-anchor]]",
				"段落",
				"",
				"[[block-para]]",
				"段落二",
				"",
				"[bibliography]",
				"* [[[书目]]] 某书",
				"",
			].join("\n"),
		);

		expect(anchorIds(document).toSorted()).toEqual(
			[
				"sec-anchor",
				"desc-anchor",
				"li-anchor",
				"cell-anchor",
				"title-anchor",
				"block-para",
				"书目",
			].toSorted(),
		);
	});

	it("keeps identical anchors written at the same place in different included files", async () => {
		const book = writeBook("same-place", {
			"book.adoc": [
				"= 书",
				"",
				"include::a.adoc[]",
				"",
				"include::b.adoc[]",
				"",
			].join("\n"),
			"a.adoc": "== 甲\n\n* 同项 [[同锚]]\n",
			"b.adoc": "== 乙\n\n* 同项 [[同锚]]\n",
		});
		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: dirname(book),
		});

		expect(
			document.anchorOccurrences.map((anchor) => [
				anchor.ids[0],
				anchor.source?.relativePath,
				anchor.sourceSpan?.start.line,
				anchor.sourceSpan?.start.column,
			]),
		).toEqual([
			["同锚", "a.adoc", 3, 6],
			["同锚", "b.adoc", 3, 6],
		]);
	});

	// 文档标题与节标题写同样的锚点，交出同样的出现；标题行的写法各试一种。
	it.each([
		["at the end", (m: string) => `${m} 章 [[b]]`],
		["below an ID", (m: string) => `[#a]\n${m} 章 [[b]]`],
		["in a symmetric title", (m: string) => `${m} 章 [[b]] ${m}`],
		["after a subtitle", (m: string) => `${m} 章: 副 [[b, 文字]]`],
		["in the middle", (m: string) => `${m} 章 [[b]] 尾`],
		["as a macro", (m: string) => `${m} 章 anchor:b[]`],
		["on the line above", (m: string) => `[[b]]\n${m} 章`],
		["overridden on the line above", (m: string) => `[[b]]\n[#a]\n${m} 章`],
		["escaped", (m: string) => `${m} 章 \\[[b]]`],
	])("hands out an anchor of the document title %s as it does for a section", async (_where, heading) => {
		const occurrences = async (text: string, lines: number, columns: number) =>
			(await parse(text)).anchorOccurrences.map((anchor) => [
				anchor.raw,
				anchor.reftext,
				anchor.anchorScope,
				(anchor.sourceSpan?.start.line ?? 0) - lines,
				// 记号多一个等号，标题行上的列就多一。
				(anchor.sourceSpan?.start.column ?? 0) -
					(anchor.anchorScope === "block" ? 0 : columns),
			]);

		expect(await occurrences(`${heading("=")}\n\n文\n`, 0, 0)).toEqual(
			await occurrences(`= 书\n\n${heading("==")}\n\n文\n`, 2, 1),
		);
	});

	it.each([
		["Chapter [[b]] xref:c[]\n======================", 9],
		["# 章 [[b]] xref:c[]", 5],
	])("reads a document title written in another way: %j", async (heading, column) => {
		const document = await parse(`${heading}\n\n文 [[c]]\n`);

		expect(
			document.anchorOccurrences.map((anchor) => [
				anchor.raw,
				anchor.sourceSpan?.start,
			]),
		).toEqual([
			["[[b]]", { line: 1, column }],
			["[[c]]", { line: heading.split("\n").length + 2, column: 3 }],
		]);
		expect(document.xrefOccurrences.map((xref) => xref.raw)).toEqual([
			"xref:c[]",
		]);
	});

	it("keeps an anchor the ID above the document title overrides out of the targets", async () => {
		const targets = async (text: string) =>
			(await parse(text)).targets.map((target) => [
				target.id,
				target.targetType,
			]);

		expect(await targets("[#a]\n= 章 [[b]]\n\n文 [[c]]\n")).toEqual([
			["c", "inline-anchor"],
			["a", "section"],
		]);
		expect(await targets("= 章 [[b]] =\n\n文\n")).toEqual([["b", "section"]]);
		// 标题中间的官方转换得出，链接到得了。
		expect(await targets("= 章 [[b]] 尾\n\n文\n")).toEqual([
			["b", "inline-anchor"],
		]);
	});

	it("gives the anchor of a book's title the place in the book file", async () => {
		const book = writeBook("title", {
			"book.adoc": "= 书 [[b]]\n\ninclude::a.adoc[]\n",
			"a.adoc": "== 甲 [[a]]\n",
		});
		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: dirname(book),
		});

		expect(
			document.anchorOccurrences
				.map((anchor) => [
					anchor.ids[0],
					anchor.source?.relativePath,
					anchor.sourceSpan?.start.line,
				])
				.toSorted(),
		).toEqual([
			["a", "a.adoc", 1],
			["b", "book.adoc", 1],
		]);
	});
});

function parse(sourceText: string): Promise<AbundantDocument> {
	return parseAbundantTreeFromSource({ sourceText });
}

function anchorIds(document: AbundantDocument): string[] {
	return document.anchorOccurrences.flatMap((anchor) => anchor.ids);
}

function writeBook(name: string, files: Record<string, string>): string {
	const root = join(
		dirname(writeFixture(`anchor-${name}.marker`, "")),
		`anchor-${name}`,
	);
	mkdirSync(root, { recursive: true });
	for (const [file, text] of Object.entries(files)) {
		writeFileSync(join(root, file), text, "utf8");
	}
	return join(root, "book.adoc");
}
