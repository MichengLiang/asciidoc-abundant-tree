import { load, Reader } from "@asciidoctor/core";
import { describe, expect, it } from "vitest";
import type { AsciidoctorBlock } from "../src/asciidoctor-adapter";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 官方没有导出 Parser；按文件路径取它，正是包入口 src/index.js 用的同一份模块。
const { Parser } = (await import(
	new URL("../node_modules/@asciidoctor/core/src/parser.js", import.meta.url)
		.href
)) as {
	Parser: {
		readParagraphLines(
			reader: Reader,
			breakAtList: string | false,
			options: { skip_line_comments: boolean },
		): Promise<string[]>;
	};
};

// 段落与列表条目的文字读到哪一行，aat 取出处补丁交出的范围（block.sourceRange、条目的 textSourceRange）。这里拿官方
// Parser.readParagraphLines 的读法当裁判：升级 @asciidoctor/core、重打补丁以后，补丁给的最后一行仍须是官方读进的最后一行。
describe("paragraph ranges from the patched core", () => {
	it.each([
		["ends at a blank line", "一\n二\n\n三"],
		["skips line comments without ending", "一\n// 注\n二\n\n三"],
		["ends before trailing line comments", "一\n二\n// 注\n\n三"],
		["keeps a block comment delimiter out", "一\n////\n注\n////"],
		// 第一行写长：`一` 下面的 `+` 长度相近，官方会把两行认成 setext 节标题。
		["stops at a list continuation", "第一行文字\n+\n----"],
		["stops at a block attribute line", "一\n[source]\n----"],
		["stops at an anchor line", "一\n[[a]]\n二"],
		["stops at a delimiter", "一\n----\nx\n----"],
		["stops at a lengthened delimiter", "一\n------"],
		["reads a list marker as text outside lists", "一\n* 二\n. 三"],
		["reads a term-like line as text outside lists", "一\n术语:: 解释"],
		["ends at the end of the file", "一\n二"],
		["ends at a line of only spaces", "一\n   \n二"],
		["keeps a triple-slash line", "一\n/// 不是注释\n二"],
	])("reads what Asciidoctor reads outside a list: %s", async (_, text) => {
		await expectEnd(text, false);
	});

	it.each([
		["stops at the next item", "一\n二\n* 三"],
		["stops at an ordered marker", "一\n. 二"],
		["stops at a callout item", "一\n<1> 二"],
		["stops at a description term", "一\n术语:: 解释"],
		["does not take a comment for a term", "一\n// 注:: 不是术语\n二"],
	])("reads what Asciidoctor reads inside a list: %s", async (_, text) => {
		await expectEnd(text, "olist");
	});

	// 只有段落跳过行注释；verbatim 段落与分隔块按原样读，以 // 开头的行是代码，结尾是这样一行时也算在块里。
	// 裁判是官方块的源行：隐身段落从锚点行起，分隔块从开始分隔符的下一行起。
	it.each([
		["a cloaked source paragraph", "[source,js]\nfoo()\n// 注释\n\n后文", 2],
		["a cloaked literal paragraph", "[literal]\nfoo\n// 注释\n\n后文", 2],
		["an unterminated listing", "----\ncode\n// 注释", 2],
	])("keeps a trailing comment-like line in %s", async (_, text, firstLine) => {
		const document = await load(text, { sourcemap: true });
		const [block] = document.getBlocks() as unknown as (AsciidoctorBlock & {
			getSourceLines: () => string[];
		})[];
		expect(block?.sourceRange?.end?.line).toBe(
			firstLine + (block?.getSourceLines().length ?? 0) - 1,
		);
	});
});

describe("markdown quotes", () => {
	it.each([
		["an unordered list", ["> 引语。", ">", "> * 一 xref:a[A]", "> * 二"]],
		["only a list", ["> * 一 xref:a[A]", "> * 二"]],
		[
			"an ordered list and a credit line",
			["> . 一 xref:a[A]", "> . 二", ">", "> -- 某人"],
		],
	])("parses a quote ending in %s", async (name, lines) => {
		const document = await parseAbundantTree({
			sourcePath: writeFixture(
				`markdown-quote-${name.replaceAll(" ", "-")}.adoc`,
				["= 文", "", "== 节", "", ...lines, "", "后文。", ""].join("\n"),
			),
		});

		expect(document.toolDiagnostics).toEqual([]);
		expect(
			document.xrefOccurrences.map((xref) => [
				xref.target,
				xref.sourceSpan?.start.line,
			]),
		).toEqual([["a", lines.findIndex((line) => line.includes("xref")) + 5]]);
	});
});

async function expectEnd(text: string, breakAtList: string | false) {
	const lines = text.split("\n");
	// 文档的读取器去掉行尾空白（PreprocessorReader 以 normalize 建行，reader.js 1034 行）。
	const official = await Parser.readParagraphLines(
		new Reader(lines, null, { normalize: true }),
		breakAtList,
		{ skip_line_comments: true },
	);
	const expected = lastReadLine(lines, official);
	if (breakAtList === false) {
		const document = await load(text, { sourcemap: true });
		const [paragraph] = document.getBlocks() as unknown as AsciidoctorBlock[];
		expect(paragraph?.sourceRange?.start?.line).toBe(1);
		expect(paragraph?.sourceRange?.end?.line).toBe(expected);
		return;
	}
	// 在列表里读：紧挨着标记行的内容被读成段落、并进条目的文字。
	const document = await load(`. 项\n${text}`, { sourcemap: true });
	const [list] = document.getBlocks() as unknown as {
		getItems: () => AsciidoctorBlock[];
	}[];
	expect(list?.getItems()[0]?.textSourceRange?.end?.line).toBe(expected + 1);
}

// 官方读进的行是源行跳过行注释后的一段前缀：按顺序逐行对上，最后对上的那一行就是段落的最后一行。
function lastReadLine(lines: string[], official: string[]): number {
	let matched = 0;
	let last = 0;
	for (const [index, line] of lines.entries()) {
		if (matched < official.length && line.trimEnd() === official[matched]) {
			matched += 1;
			last = index + 1;
		}
	}
	return last;
}
