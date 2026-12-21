import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	type AsciidoctorBlock,
	createAsciidoctorAdapter,
} from "../src/asciidoctor-adapter";
import { parseAbundantTreeFromSource } from "../src/browser-parser";
import type { AbundantDocument, SourceSpan } from "../src/model";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 行内字面量由官方认定（09 号书第 8 章 Inline Literal Occurrence）：等宽看转换器接到的 monospaced 节点，透传看官方
// 抽走的占位符；位置由扫描器照官方的正则给出，起止各一个哨兵，两头都贴着官方认下的那一处才算。期望先对过官方转换的 HTML。
describe("inline literals recognized by Asciidoctor", () => {
	it("hands out monospace and passthroughs with the written text and the unwrapped content", async () => {
		const source =
			"= T\n\n写法：`docparts#038`、a``b``c、`+x+`、+y+、+++z+++、pass:[w]、++v++、$$u$$、[.role]`e`。\n";
		const document = await parse(source);

		expect(literals(document)).toEqual([
			["`", "`docparts#038`", "docparts#038"],
			["``", "``b``", "b"],
			["`", "`+x+`", "+x+"],
			["+", "+x+", "x"],
			["+", "+y+", "y"],
			["+++", "+++z+++", "z"],
			["pass:", "pass:[w]", "w"],
			["++", "++v++", "v"],
			["$$", "$$u$$", "u"],
			["`", "[.role]`e`", "e"],
		]);
		for (const literal of document.inlineLiteralOccurrences) {
			expect(covered(source, literal.sourceSpan)).toBe(literal.raw);
			expect(covered(source, literal.content.sourceSpan)).toBe(
				literal.content.raw,
			);
		}
		expect(document.inlineLiteralOccurrences[0]?.sourceSpan).toEqual({
			start: { line: 3, column: 4 },
			end: { line: 3, column: 18 },
		});
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("leaves out what Asciidoctor does not read as a literal", async () => {
		const document = await parse(
			[
				"= T",
				"",
				'a`b` 与 \\`c` 与 \\+d+ 与 <`f` 与 "`dq`"`m`',
				"",
				"// `注释`",
				"",
				"----",
				"`列表块`",
				"----",
				"",
			].join("\n"),
		);

		expect(literals(document)).toEqual([]);
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("keeps the literal after an escaped attribute list, which stays as text", async () => {
		// 属性列表前写了反斜杠：官方把 [.r] 留作文字，后面的仍是透传与等宽（substitutors.js 1604、2109 行）。
		const document = await parse("= T\n\na \\\\[.r]+++x+++ b \\\\[.r]`y` c\n");

		expect(literals(document)).toEqual([
			["+++", "+++x+++", "x"],
			["`", "`y`", "y"],
		]);
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("ends where Asciidoctor ends, across lines and past an inner backtick", async () => {
		const source = "= T\n\n`g\nh` 与 `a `(b)` 与 x +`code`+ y\n";
		const document = await parse(source);

		expect(literals(document)).toEqual([
			["`", "`g\nh`", "g\nh"],
			["`", "`a `(b)`", "a `(b)"],
			["+", "+`code`+", "`code`"],
		]);
		expect(document.inlineLiteralOccurrences[0]?.sourceSpan).toEqual({
			start: { line: 3, column: 1 },
			end: { line: 4, column: 3 },
		});
		for (const literal of document.inlineLiteralOccurrences) {
			expect(covered(source, literal.sourceSpan)).toBe(literal.raw);
		}
	});

	it("proposes candidates in Asciidoctor's order, so a wrong pairing does not hide a real one", async () => {
		// 官方先把 < 换成 &lt;，第一个反引号前面成了 ;，不是等宽的起点；照抄的正则若不照这样看，会把三个反引号连成
		// 一段，吞掉后面真正的 `b`。不约束的 ``…`` 在约束的之前换掉，里面的反引号不再拼出约束的等宽。
		const document = await parse("= T\n\n<`a `b` 与 ``c`d``\n");

		expect(literals(document)).toEqual([
			["`", "`b`", "b"],
			["``", "``c`d``", "c`d"],
		]);
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("probes without changing what Asciidoctor sees around the delimiters", async () => {
		// `"` 的收尾反引号连着后面的 "，是双引号写法 "` 的开头；原文里它后面是空格，不成立。探测的哨兵若插在收尾反引号
		// 后面，空格前多了一个非空白的字，这个开头就成立了，一路吞到后面。官方转换出三段 <code>（第三段跨过 `-- ` 里那个
		// 反引号，到 `"` 收尾）。
		const document = await parse(
			'= T\n\n以 `"` 开头，以 `"` 结尾，最后以 `-- ` 开头。去掉结尾的 `"`，取走。\n',
		);

		expect(literals(document).map(([, , content]) => content)).toEqual([
			'"',
			'"',
			'-- ` 开头。去掉结尾的 `"',
		]);
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("hides formula macros before looking for monospace, as Asciidoctor extracts them first", async () => {
		// 官方把 stem:[]` 与 `latexmath:[] 当一个公式宏抽走（方括号里至少一个字），外面那对反引号是一个等宽。
		const document = await parse(
			"= T\n\n`stem:[]` 与 `latexmath:[]` 也由官方抽走。\n",
		);

		expect(literals(document)).toEqual([
			["`", "`stem:[]` 与 `latexmath:[]`", "stem:[]` 与 `latexmath:[]"],
		]);
		expect(diagnosticCodes(document)).toEqual([]);
	});

	it("takes a candidate only when Asciidoctor starts it there and ends its content where the candidate does", async () => {
		const adapter = createAsciidoctorAdapter();
		const officialDocument = await adapter.loadSource("`ab` 与 +cd+\n");
		const paragraph = officialDocument.getBlocks?.()[0] as AsciidoctorBlock;
		const text = "`ab` 与 +cd+";

		const [result] = await adapter.probeInlineLiterals(officialDocument, [
			{
				owner: paragraph,
				title: false,
				text,
				// 一个止点早了一字，一个起点晚了一字：官方认下的那一处只对上其中一头，两个都不收。
				monospace: [
					{ start: 0, contentEnd: 2 },
					{ start: 1, contentEnd: 3 },
				],
				passthrough: [
					{ start: 7, contentEnd: 9 },
					{ start: 7, contentEnd: 10 },
				],
			},
		]);

		expect(result).toEqual({
			monospace: [false, false],
			passthrough: [false, true],
			monospaceWithoutSource: 1,
		});
	});

	it("reads titles, description terms and table cells", async () => {
		const document = await parse(
			[
				"= T",
				"",
				"== 标题 `t`",
				"",
				"术语 `k`:: `v`",
				"",
				"|===",
				"|`c`",
				"|===",
				"",
			].join("\n"),
		);

		expect(literals(document).map(([, raw]) => raw)).toEqual([
			"`t`",
			"`k`",
			"`v`",
			"`c`",
		]);
	});

	it("hands them out in literal mode, for a field value as for prose", async () => {
		const sourceText =
			"= 记录\n\n相关:: `kitchen#003`、`kitchen#004`\n\n正文 `docparts#038`。\n";
		const document = await parseAbundantTree({
			sourcePath: "docs/issues/001-x.adoc",
			sourceText,
			mode: "literal",
		});

		expect(literals(document).map(([, , content]) => content)).toEqual([
			"kitchen#003",
			"kitchen#004",
			"docparts#038",
		]);
		for (const literal of document.inlineLiteralOccurrences) {
			expect(covered(sourceText, literal.content.sourceSpan)).toBe(
				literal.content.raw,
			);
		}
	});

	it("points into the included file in book-entry mode", async () => {
		const book = writeBook("included", {
			"book.adoc": "= 书\n\ninclude::a.adoc[]\n",
			"a.adoc": "== 甲\n\n前文 `在甲里` 后文\n",
		});
		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: dirname(book),
		});

		expect(
			document.inlineLiteralOccurrences.map((literal) => [
				literal.raw,
				literal.source?.relativePath,
				literal.sourceSpan,
				literal.content.sourceSpan,
			]),
		).toEqual([
			[
				"`在甲里`",
				"a.adoc",
				{ start: { line: 3, column: 4 }, end: { line: 3, column: 9 } },
				{ start: { line: 3, column: 5 }, end: { line: 3, column: 8 } },
			],
		]);
	});
});

function parse(sourceText: string): Promise<AbundantDocument> {
	return parseAbundantTreeFromSource({ sourceText });
}

function literals(document: AbundantDocument): [string, string, string][] {
	return document.inlineLiteralOccurrences.map((literal) => [
		literal.syntax,
		literal.raw,
		literal.content.raw,
	]);
}

function diagnosticCodes(document: AbundantDocument): string[] {
	return document.toolDiagnostics
		.map((diagnostic) => diagnostic.code)
		.filter((code) => code.startsWith("inline-literal"));
}

// 源文本里一段坐标盖住的字：行与列从 1 起，列按码点数，止点是后面那一个字的位置。
function covered(source: string, span: SourceSpan | undefined): string {
	if (!span) return "";
	const lines = source.split("\n");
	const picked = lines.slice(span.start.line - 1, span.end.line);
	const last = picked.length - 1;
	return picked
		.map((line, index) => {
			const points = [...line];
			const from = index === 0 ? span.start.column - 1 : 0;
			const to = index === last ? span.end.column - 1 : points.length;
			return points.slice(from, to).join("");
		})
		.join("\n");
}

function writeBook(name: string, files: Record<string, string>): string {
	const root = join(
		dirname(writeFixture(`inline-literal-${name}.marker`, "")),
		`inline-literal-${name}`,
	);
	mkdirSync(root, { recursive: true });
	for (const [file, text] of Object.entries(files)) {
		writeFileSync(join(root, file), text, "utf8");
	}
	return join(root, "book.adoc");
}
