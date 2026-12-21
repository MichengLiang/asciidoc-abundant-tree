import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AbundantNode, SectionNode, TitleNode } from "../src/model";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 09 号书第 5 章：headingSpan 是标题自己占的行，几行照官方读标题时的认定；titleSpan 是标题文字的位置。

function sections(nodes: readonly AbundantNode[]): SectionNode[] {
	return nodes.flatMap((node) => [
		...(node.kind === "section" ? [node] : []),
		...sections(node.children ?? []),
	]);
}

// 名字、标题占的行、标题文字的起止（行都相同，只写列）。
function spans(node: SectionNode | TitleNode) {
	const { headingSpan, titleSpan } = node;
	return [
		node.kind === "title" ? node.text : node.title,
		headingSpan && [headingSpan.startLine, headingSpan.endLine],
		titleSpan && [
			titleSpan.start.line,
			titleSpan.start.column,
			titleSpan.end.line,
			titleSpan.end.column,
		],
	];
}

const every = [
	"[#top]",
	"= 书名 [[t]]",
	":x: 甲",
	"",
	"== 平常",
	"",
	"[.rule]",
	"[[id]]",
	"=== 带元数据",
	"",
	"## 井号",
	"",
	"两行的标题",
	"------",
	"",
	"正文。",
	"",
	"[.rule]",
	"Under it",
	"~~~~~~~~",
	"",
	"== 末尾 [[b]]",
	"",
	"== 对称 ==",
	"",
	"段落，不是标题",
	"",
].join("\n");

describe("the lines a heading takes", () => {
	it.each([
		"literal",
		"single-file",
	] as const)("counts the underline of a two-line title and leaves the metadata out (%s)", async (mode) => {
		const document = await parseAbundantTree({
			sourcePath: writeFixture(`heading-span-${mode}.adoc`, every),
			mode,
		});

		expect(document.title && spans(document.title)).toEqual([
			// metadata 里写了 ID，末尾的锚点官方照样摘下。
			"书名",
			[2, 2],
			[2, 3, 2, 11],
		]);
		expect(sections(document.children).map(spans)).toEqual([
			["平常", [5, 5], [5, 4, 5, 6]],
			["带元数据", [9, 9], [9, 5, 9, 9]],
			["井号", [11, 11], [11, 4, 11, 6]],
			["两行的标题", [13, 14], [13, 1, 13, 6]],
			["Under it", [19, 20], [19, 1, 19, 9]],
			["末尾", [22, 22], [22, 4, 22, 12]],
			["对称", [24, 24], [24, 4, 24, 9]],
		]);
	});

	it("knows a two-line document title", async () => {
		const document = await parseAbundantTree({
			sourcePath: writeFixture(
				"heading-span-title.adoc",
				"// 注释\n\nBook\n====\n\nChapter\n-------\n\nbody\n",
			),
			mode: "literal",
		});

		expect(document.title && spans(document.title)).toEqual([
			"Book",
			[3, 4],
			[3, 1, 3, 5],
		]);
		expect(sections(document.children).map(spans)).toEqual([
			["Chapter", [6, 7], [6, 1, 6, 8]],
		]);
	});

	it("keeps the lines written in the file when a directive before the heading is taken out", async () => {
		const document = await parseAbundantTree({
			sourcePath: writeFixture(
				"heading-span-directive.adoc",
				"include::head.adoc[]\n\n= 书\n\nifdef::x[]\n== 甲\nendif::[]\n\nifdef::x[]\n乙乙\n--\nendif::[]\n",
			),
			mode: "literal",
		});

		expect(document.title && spans(document.title)).toEqual([
			"书",
			[3, 3],
			[3, 3, 3, 4],
		]);
		expect(sections(document.children).map(spans)).toEqual([
			["甲", [6, 6], [6, 4, 6, 5]],
			["乙乙", [10, 11], [10, 1, 10, 3]],
		]);
	});

	it("gives lines of the included file in book-entry mode", async () => {
		const directory = join(dirname(writeFixture(".keep", "")), "heading-span");
		mkdirSync(directory, { recursive: true });
		const book = writeFixture(
			"heading-span/book.adoc",
			"Book\n====\n\n导言。\n\ninclude::ch.adoc[]\n",
		);
		writeFixture(
			"heading-span/ch.adoc",
			"// 注释\n\n[.rule]\nChapter\n-------\n\n### 节\n",
		);

		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: directory,
		});

		expect(document.title && spans(document.title)).toEqual([
			"Book",
			[1, 2],
			[1, 1, 1, 5],
		]);
		expect(sections(document.children).map(spans)).toEqual([
			["Chapter", [4, 5], [4, 1, 4, 8]],
			["节", [7, 7], [7, 5, 7, 6]],
		]);
	});

	it("leaves the lines out when the underline comes from another file", async () => {
		const directory = join(dirname(writeFixture(".keep", "")), "heading-rule");
		mkdirSync(directory, { recursive: true });
		const book = writeFixture(
			"heading-rule/book.adoc",
			"= 书\n\nChapter\ninclude::rule.adoc[]\n\n正文\n",
		);
		writeFixture("heading-rule/rule.adoc", "-------\n");

		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: directory,
		});

		// 没有一个文件装得下这两行；标题文字在书里，位置照给。
		expect(sections(document.children).map(spans)).toEqual([
			["Chapter", undefined, [3, 1, 3, 8]],
		]);
	});

	it("leaves both out when no title line is written", async () => {
		const document = await parseAbundantTree({
			sourcePath: writeFixture(
				"heading-span-none.adoc",
				":doctitle: 书\n\n正文\n",
			),
		});

		expect(document.title && spans(document.title)).toEqual([
			"书",
			undefined,
			undefined,
		]);
	});
});
