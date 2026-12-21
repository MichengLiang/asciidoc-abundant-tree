import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { runCli, runServing, serveLiteral } from "../src/cli";
import { rdf12 } from "../src/index";
import type {
	AbundantDocument,
	AbundantNode,
	IncludeNode,
	ListingNode,
	SectionNode,
	SourceSpan,
} from "../src/model";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 09 号书第 13 章「照字面读一个文件」：include 不展开，条件指令的各个分支都读，层级偏移不生效，属性引用照写下的字。
// 结构仍由 Asciidoctor 定，交出的字取自源文本。

const read = (sourceText: string, sourcePath = "literal.adoc") =>
	parseAbundantTree({ sourcePath, sourceText, mode: "literal" });

describe("literal mode: include", () => {
	const source = [
		"= 书",
		"include::head.adoc[]",
		":doctype: book",
		"include::attrs.adoc[]",
		":toc:",
		"include::more.adoc[]",
		":sectnums:",
		"",
		"[preface]",
		"include::preface.adoc[]",
		"",
		"[#part-one.r, partintro=yes]",
		"include::{chapters}/one.adoc[leveloffset=+1,lines=1..5]",
		"",
		"----",
		"include::code.adoc[]",
		"----",
		"",
		"|===",
		"|单元格",
		"include::cell.adoc[]",
		"|===",
	].join("\n");

	it("reads an include line in the body as an include node carrying the block attributes above it", async () => {
		const document = await read(source);
		const includes = collect(document.children, "include") as IncludeNode[];

		expect(
			includes.map((node) => [
				node.line,
				node.raw,
				node.target,
				node.attrlist,
				node.metadata?.map((item) => item.raw),
				node.span,
			]),
		).toEqual([
			[
				10,
				"include::preface.adoc[]",
				"preface.adoc",
				"",
				["[preface]"],
				{ startLine: 9, endLine: 10 },
			],
			[
				13,
				"include::{chapters}/one.adoc[leveloffset=+1,lines=1..5]",
				"{chapters}/one.adoc",
				"leveloffset=+1,lines=1..5",
				["[#part-one.r, partintro=yes]"],
				{ startLine: 12, endLine: 13 },
			],
		]);
		expect(includes.map((node) => node.attributes)).toEqual([
			{},
			{ leveloffset: "+1", lines: "1..5" },
		]);
		expect(includes[0]?.metadata?.[0]?.style).toBe("preface");
		expect(includes[1]?.metadata?.[0]).toMatchObject({
			ids: ["part-one"],
			roles: ["r"],
			attributes: { partintro: "yes" },
		});
		expect(document.toolDiagnostics).toEqual([]);
	});

	it("records every include, and keeps the ones in a listing and a table cell as text", async () => {
		const document = await read(source);

		expect(
			document.directives?.map((directive) => [
				directive.name,
				directive.line,
				directive.raw,
			]),
		).toEqual([
			["include", 2, "include::head.adoc[]"],
			["include", 4, "include::attrs.adoc[]"],
			["include", 6, "include::more.adoc[]"],
			["include", 10, "include::preface.adoc[]"],
			[
				"include",
				13,
				"include::{chapters}/one.adoc[leveloffset=+1,lines=1..5]",
			],
			["include", 16, "include::code.adoc[]"],
			["include", 21, "include::cell.adoc[]"],
		]);
		const listing = collect(document.children, "listing")[0];
		expect(listing).toMatchObject({ content: "include::code.adoc[]" });
		expect(collect(document.children, "table")).toHaveLength(1);
	});

	it("takes an include out of the document header, as Asciidoctor replaces it there", async () => {
		const document = await read(source);

		// 留在行流里，紧跟标题的 include 会被读成作者行；夹在属性条目之间的会让文档头提前结束。
		expect(document.title).toMatchObject({ text: "书", line: 1 });
		expect(document.children[0]).toMatchObject({ kind: "include", line: 10 });
		expect(
			(collect(document.children, "include") as IncludeNode[]).map(
				(node) => node.line,
			),
		).toEqual([10, 13]);
	});

	it("reads an escaped include as text", async () => {
		const document = await read(
			["= 书", "", "\\include::esc.adoc[]", "", "段落"].join("\n"),
		);

		expect(collect(document.children, "include")).toEqual([]);
		expect(document.directives).toEqual([]);
		expect(document.children[0]).toMatchObject({
			kind: "paragraph",
			text: "\\include::esc.adoc[]",
		});
	});

	it("takes an include before the document title out, as Asciidoctor replaces it there", async () => {
		const document = await read(
			["include::attrs.adoc[]", "= 书", "", "== 节"].join("\n"),
		);

		// 留在行流里，官方判断文档标题时看到的第一行是 include，`= 书` 就成了零级节。
		expect(document.title).toMatchObject({ text: "书", line: 2 });
		expect(sections(document).map((section) => section.level)).toEqual([1]);
		expect(collect(document.children, "include")).toEqual([]);
		expect(
			document.directives?.map((directive) => [directive.name, directive.line]),
		).toEqual([["include", 1]]);
		expect(document.toolDiagnostics).toEqual([]);
	});

	it("keeps the includes of a file without a document title as blocks", async () => {
		const document = await read(
			["[preface]", "include::a.adoc[]", "", "include::b.adoc[]"].join("\n"),
		);

		expect(document.title).toBeUndefined();
		expect(
			(collect(document.children, "include") as IncludeNode[]).map((node) => [
				node.target,
				node.metadata?.map((item) => item.raw),
			]),
		).toEqual([
			["a.adoc", ["[preface]"]],
			["b.adoc", []],
		]);
	});

	it("reads the include in a one-line conditional directive as an include node", async () => {
		const document = await read(
			["= 书", "", "ifdef::x[include::y.adoc[lines=2]]"].join("\n"),
		);

		// 补丁照条件成立时的读法把这一行换成方括号里的 include；目标、参数与坐标取补丁记下的那一截。
		expect(collect(document.children, "include")).toEqual([
			expect.objectContaining({
				line: 3,
				raw: "include::y.adoc[lines=2]",
				target: "y.adoc",
				attrlist: "lines=2",
				attributes: { lines: "2" },
			}),
		]);
		expect(
			document.directives?.map((directive) => [
				directive.name,
				directive.raw,
				directive.sourceSpan,
			]),
		).toEqual([
			[
				"ifdef",
				"ifdef::x[include::y.adoc[lines=2]]",
				{ start: { line: 3, column: 1 }, end: { line: 3, column: 35 } },
			],
			[
				"include",
				"include::y.adoc[lines=2]",
				{ start: { line: 3, column: 10 }, end: { line: 3, column: 34 } },
			],
		]);
	});
});

describe("literal mode: include parameters", () => {
	it("splits the bracket text the way Asciidoctor does, without substituting attributes", async () => {
		const document = await read(
			[
				"= 书",
				":x: 甲",
				"",
				"----",
				"include::{x}/a.adoc[lines=1;3, opts=optional]",
				"----",
				"",
				'include::b.adoc[一,,"三, 四",tag={x}]',
			].join("\n"),
		);

		expect(
			document.directives?.map((directive) => [
				directive.line,
				directive.target,
				directive.attributes,
			]),
		).toEqual([
			// 官方把 opts= 读成 名字-option（include 处理器也按这个名字查）。
			[5, "{x}/a.adoc", { lines: "1;3", "optional-option": "" }],
			[8, "b.adoc", { "1": "一", "2": null, "3": "三, 四", tag: "{x}" }],
		]);
		const include = collect(document.children, "include")[0] as IncludeNode;
		expect(include.attributes).toEqual(document.directives?.[1]?.attributes);
	});
});

describe("literal mode: discrete headings", () => {
	it("hands out every discrete heading in its block sequence, with the written title and ids", async () => {
		const document = await read(
			[
				"= 书",
				":x: 甲",
				"",
				"== 节",
				"",
				"[discrete]",
				"=== 独立 {x}",
				"",
				"[discrete#d1.r]",
				"=== 有 ID [[d2]]",
				"",
				"[float]",
				"=== 尾 [[d3]]",
				"",
				"段落",
			].join("\n"),
		);
		const section = sections(document)[0];

		expect(
			section?.children?.map((node) =>
				node.kind === "discreteHeading"
					? [
							node.kind,
							node.title,
							node.line,
							node.ids,
							node.metadata?.map((item) => [item.raw, item.style]),
							node.span,
						]
					: [node.kind],
			),
		).toEqual([
			[
				"discreteHeading",
				"独立 {x}",
				7,
				[],
				[["[discrete]", "discrete"]],
				{ startLine: 6, endLine: 7 },
			],
			[
				"discreteHeading",
				"有 ID",
				10,
				["d1", "d2"],
				[["[discrete#d1.r]", "discrete"]],
				{ startLine: 9, endLine: 10 },
			],
			[
				"discreteHeading",
				"尾",
				13,
				["d3"],
				[["[float]", "float"]],
				{ startLine: 12, endLine: 13 },
			],
			["paragraph"],
		]);
		// 目标照旧：生成的 ID 不留。
		expect(
			document.targets
				.filter((target) => target.targetType === "block")
				.map((target) => [target.id, target.title]),
		).toEqual([
			["d1", "有 ID"],
			["d3", "尾"],
		]);
	});
});

describe("literal mode: logs", () => {
	it.each([
		["a list item", ["* 甲", "+", "----", "没闭合"], 3],
		["a description", ["甲:: 乙", "+", "----", "没闭合"], 3],
		["a markdown quote", ["段落", "", "> 引", ">", "> ----", "> 没闭合"], 5],
	])("reports an unterminated block inside %s, not on the console", async (_where, lines, line) => {
		const console = vi.spyOn(globalThis.console, "warn");
		const document = await read(lines.join("\n"));

		expect(console).not.toHaveBeenCalled();
		console.mockRestore();
		expect(
			document.toolDiagnostics.map((entry) => [
				entry.message,
				entry.source?.start.line,
			]),
		).toContainEqual(["unterminated listing block", line]);
	});
});

describe("literal mode: conditionals and leveloffset", () => {
	it("reads both branches and records the directives without evaluating them", async () => {
		const document = await read(
			[
				"= 书",
				"",
				"ifdef::backend-html5[]",
				"== 甲支",
				"endif::backend-html5[]",
				"ifndef::backend-html5[]",
				"== 乙支",
				"endif::[]",
				"",
				"ifdef::nowhere[单行的文字]",
				"",
				'ifeval::["{x}" == "1"]',
				"== 丙支",
				"endif::[]",
			].join("\n"),
		);

		expect(sections(document).map((section) => section.title)).toEqual([
			"甲支",
			"乙支",
			"丙支",
		]);
		expect(
			document.directives?.map((directive) => [directive.name, directive.line]),
		).toEqual([
			["ifdef", 3],
			["endif", 5],
			["ifndef", 6],
			["endif", 8],
			["ifdef", 10],
			["ifeval", 12],
			["endif", 14],
		]);
		// 单行的条件指令照条件成立时的读法：这一行读成一个段落；段落的字照字面取源文里的这一行。
		expect(
			collect(document.children, "paragraph").map((node) => [
				(node as { text?: string }).text,
				node.source?.span,
			]),
		).toEqual([["ifdef::nowhere[单行的文字]", { startLine: 10, endLine: 10 }]]);
	});

	it("keeps the coordinates of the blocks right after a conditional directive", async () => {
		// 官方退回往前多看的行时不算其间拿走的指令行，游标多出一行；块的坐标取出处补丁记下的第一行。
		const document = await read(
			[
				"= 书",
				"",
				"ifdef::x[]",
				"* 甲项 xref:a[]",
				"endif::x[]",
				"ifndef::x[]",
				"====",
				"ifdef::y[]",
				"例中段 xref:b[]",
				"endif::y[]",
				"====",
				"endif::x[]",
				"",
				"ifdef::z[]",
				"段落 xref:c[]",
				"endif::z[]",
			].join("\n"),
		);

		expect(
			document.xrefOccurrences.map((xref) => [
				xref.raw,
				xref.sourceSpan?.start.line,
			]),
		).toEqual([
			["xref:a[]", 4],
			["xref:b[]", 9],
			["xref:c[]", 15],
		]);
		expect(
			collect(document.children, "paragraph").map((node) => [
				(node as { text?: string }).text,
				node.source?.span,
			]),
		).toEqual([
			["例中段 xref:b[]", { startLine: 9, endLine: 9 }],
			["段落 xref:c[]", { startLine: 15, endLine: 15 }],
		]);
		expect(document.toolDiagnostics).toEqual([]);
	});

	// 一条条件指令管着哪几行：[行号, governs 的起止]，没有给的是 undefined。
	async function governed(lines: string[]) {
		const document = await read(lines.join("\n"));
		return {
			spans: document.directives?.map(({ line, governs }) => [
				line,
				governs && [governs.startLine, governs.endLine],
			]),
			logs: document.toolDiagnostics.map((entry) => [
				entry.source?.start.line,
				entry.message,
			]),
		};
	}

	it("says which lines a conditional governs", async () => {
		expect(
			await governed([
				"ifdef::x[]",
				"甲",
				"",
				"ifndef::Y[]",
				"乙",
				"endif::y[]",
				'ifeval::["{x}" == "1"]',
				"丙",
				"endif::[]",
				"endif::x[]",
				"",
				"ifdef::z[单行]",
				"ifdef::z[include::a.adoc[]]",
				"ifdef::x[]",
				"endif::[]",
				"",
				":leveloffset: +1",
				"",
				"----",
				"ifdef::x[]",
				"代码",
				"endif::[]",
				"----",
			]),
		).toEqual({
			spans: [
				[1, [2, 9]],
				[4, [5, 5]],
				[6, undefined],
				[7, [8, 8]],
				[9, undefined],
				[10, undefined],
				[12, [12, 12]],
				// 同一行两条：条件指令与方括号里的 include。
				[13, [13, 13]],
				[13, undefined],
				[14, undefined],
				[15, undefined],
				[17, undefined],
				[20, [21, 21]],
				[22, undefined],
			],
			logs: [],
		});
	});

	it("governs to the end of the file when it is never closed", async () => {
		const { spans, logs } = await governed([
			"ifdef::x[]",
			"甲",
			"ifdef::y[]",
			"乙",
			"",
		]);

		expect(spans).toEqual([
			[1, [2, 4]],
			[3, [4, 4]],
		]);
		expect(logs.map(([, message]) => message)).toEqual([
			"detected unterminated preprocessor conditional directive: ifdef::x[]",
			"detected unterminated preprocessor conditional directive: ifdef::y[]",
		]);
	});

	it("does not let a conditional on the first line of a cell reach out of it", async () => {
		// 官方拿一个只装这一行的读取器读单元格的第一行，它在那里没有收尾，管不到后面。
		const { spans } = await governed([
			"|===",
			"a|ifdef::x[]",
			"甲",
			"endif::[]",
			"|===",
			"",
			"后面",
		]);

		expect(spans).toEqual([
			[2, undefined],
			[4, undefined],
		]);
	});

	it("pairs endif as Asciidoctor does and ignores malformed directives", async () => {
		expect(
			await governed([
				"ifdef::a[]",
				"ifdef::[]",
				"甲",
				"endif::b[]",
				'ifeval::a["1" == "1"]',
				"ifeval::[不成形]",
				"乙",
				"endif::a[]",
				"endif::[]",
			]),
		).toEqual({
			spans: [
				// 目标对不上的、写坏的都不算数：第 1 行配到第 8 行。
				[1, [2, 7]],
				[2, undefined],
				[4, undefined],
				[5, undefined],
				[6, undefined],
				[8, undefined],
				[9, undefined],
			],
			logs: [
				[2, "malformed preprocessor directive - missing target: ifdef::[null]"],
				[
					4,
					"mismatched preprocessor directive: endif::b[], expected endif::a[]",
				],
				[
					5,
					'malformed preprocessor directive - target not permitted: ifeval::a["1" == "1"]',
				],
				[
					6,
					"malformed preprocessor directive - invalid expression: ifeval::[不成形]",
				],
				[9, "unmatched preprocessor directive: endif::[]"],
			],
		});
	});

	it("does not nest a conditional that is written in a comment block", async () => {
		expect(
			await governed([
				"ifdef::x[]",
				"////",
				"ifdef::y[]",
				"////",
				"甲",
				"endif::[]",
			]),
		).toEqual({
			spans: [
				[1, [2, 5]],
				[6, undefined],
			],
			logs: [],
		});
	});

	it("records :leveloffset: and does not apply it", async () => {
		const document = await read(
			[
				"= 书",
				"",
				":leveloffset: +1",
				"",
				"== 一级",
				"",
				":leveloffset!:",
			].join("\n"),
		);

		expect(sections(document).map((section) => section.level)).toEqual([1]);
		expect(
			document.directives?.map((directive) => [
				directive.name,
				directive.line,
				directive.raw,
			]),
		).toEqual([
			["leveloffset", 3, ":leveloffset: +1"],
			["leveloffset", 7, ":leveloffset!:"],
		]);
	});
});

describe("literal mode: written text", () => {
	const source = [
		"= 书 {x}",
		":x: 甲",
		":book: ../03/book.adoc",
		"",
		"[.r, key={x}]",
		"== 标题 {x}",
		"",
		"见 xref:{book}#照字面读[] 与 <<{x}>> 与 xref:t[rel={x}]。",
		"",
		"[#id-{x}]",
		"段落",
		"",
		"include::{x}/f.adoc[lines={x}]",
		"",
		"[discrete]",
		"=== 独立 {x}",
	].join("\n");

	it("hands out no evaluated attribute value anywhere", async () => {
		const document = await read(source);
		const strings: [string, string][] = [];
		collectStrings(document, "", strings);

		// 只有覆盖着属性条目那一行的源文本切片里有“甲”。
		expect(
			strings.filter(
				([path, value]) =>
					path !== "/sourceText" &&
					value.includes("甲") &&
					!value.includes(":x: 甲"),
			),
		).toEqual([]);
		expect(document.title?.text).toBe("书 {x}");
		expect(sections(document)[0]).toMatchObject({
			title: "标题 {x}",
			ids: [],
			idOrigin: "asciidoctor-generated",
		});
		expect(sections(document)[0]?.metadata?.[0]?.attributes).toEqual({
			key: "{x}",
		});
		expect(
			document.targets.find((target) => target.targetType === "block"),
		).toBeUndefined();
	});

	it("gives every written target as the slice of the source text", async () => {
		const document = await read(source);
		const lines = source.split("\n");
		const slice = (span: SourceSpan | undefined) =>
			span && span.start.line === span.end.line
				? [...(lines[span.start.line - 1] ?? "")]
						.slice(span.start.column - 1, span.end.column - 1)
						.join("")
				: undefined;

		expect(
			document.xrefOccurrences.map((xref) => [
				xref.raw,
				slice(xref.sourceSpan),
				xref.target,
				xref.selector,
				xref.document,
				xref.attributes,
			]),
		).toEqual([
			[
				"xref:{book}#照字面读[]",
				"xref:{book}#照字面读[]",
				"{book}#照字面读",
				"照字面读",
				"{book}",
				undefined,
			],
			["<<{x}>>", "<<{x}>>", "{x}", "{x}", undefined, undefined],
			[
				"xref:t[rel={x}]",
				"xref:t[rel={x}]",
				"t",
				"t",
				undefined,
				{ rel: "{x}" },
			],
		]);
		for (const xref of document.xrefOccurrences) {
			expect(xref.asciidoctor).toBeUndefined();
		}
		const include = collect(document.children, "include")[0] as IncludeNode;
		expect(include.raw).toBe(lines[include.line - 1]);
		expect(include).toMatchObject({
			target: "{x}/f.adoc",
			attrlist: "lines={x}",
		});
	});

	it("takes the section ids Asciidoctor recognizes: the last one written above the title and the one at its end", async () => {
		const document = await read(
			[
				"= 书",
				"",
				"[#a]",
				"== 甲 [[b]]",
				"",
				"[[c]]",
				"[#d%open.r]",
				"== 乙",
				"",
				"== 丙 [[e, 参考]]",
				"",
				"[#s1, id=s2]",
				"== 丁",
				"",
				"== 戊 [[f]] ==",
				"",
				"[.a, role=b, opts=y]",
				"[%x%y]",
				"== 己",
				"",
				"[discrete]",
				"=== 庚 [[g]] ===",
			].join("\n"),
		);

		expect(
			sections(document).map((section) => [
				section.title,
				section.ids,
				section.idOrigin,
			]),
		).toEqual([
			["甲", ["a", "b"], "source"],
			// [[c]] 再 [#d]：官方只认后写的 d，c 不是任何东西的 ID。
			["乙", ["d"], "source"],
			["丙", ["e"], "source"],
			// 官方先拆命名属性、再拆简写：#s1 盖掉 id=s2。
			["丁", ["s1"], "source"],
			// 对称写法：官方在去掉末尾等号的标题组上认锚点。
			["戊", ["f"], "source"],
			["己", [], "asciidoctor-generated"],
		]);
		expect(sections(document)[1]?.metadata?.[1]).toMatchObject({
			ids: ["d"],
			roles: ["r"],
			options: ["open"],
		});
		// 官方的 role 是 `role= 的值 简写的值`；option 是 `名字-option` 键，命名的在前，已有的不挪位置。opts= 不在 attributes。
		expect(
			sections(document)[5]?.metadata?.map((item) => [
				item.roles,
				item.options,
				item.attributes,
			]),
		).toEqual([
			[["b", "a"], ["y"], { role: "b" }],
			[[], ["x", "y"], {}],
		]);
		expect(collect(document.children, "discreteHeading")).toEqual([
			expect.objectContaining({ title: "庚", ids: ["g"] }),
		]);
	});

	it("takes a block's id the way Asciidoctor does: the last one written", async () => {
		const source = ["= 书", "", "[[a]]", "[#c]", "----", "code", "----"].join(
			"\n",
		);
		const listingIds = (document: AbundantDocument) =>
			(collect(document.children, "listing") as ListingNode[]).map(
				(node) => node.ids,
			);

		expect(listingIds(await read(source))).toEqual([["c"]]);
		expect(
			listingIds(
				await parseAbundantTree({
					sourcePath: writeFixture("block-ids.adoc", source),
				}),
			),
		).toEqual([["c"]]);
	});

	it("leaves a description list under a heading among its children", async () => {
		const document = await read(
			["= 书", "", "== 菜", "", "难度:: 中 {x}", "火候::", "  小火"].join("\n"),
		);
		const section = sections(document)[0];

		expect(section?.descriptionMetadata).toBeUndefined();
		const list = section?.children?.[0];
		expect(list?.kind).toBe("descriptionList");
		if (list?.kind !== "descriptionList") return;
		expect(
			list.items.map((item) => [
				item.terms.map((term) => [term.text, term.sourceSpan]),
				item.description?.text,
				item.description?.sourceSpan,
			]),
		).toEqual([
			[
				[
					[
						"难度",
						{ start: { line: 5, column: 1 }, end: { line: 5, column: 3 } },
					],
				],
				"中 {x}",
				{ start: { line: 5, column: 6 }, end: { line: 5, column: 11 } },
			],
			[
				[
					[
						"火候",
						{ start: { line: 6, column: 1 }, end: { line: 6, column: 3 } },
					],
				],
				"  小火",
				{ start: { line: 7, column: 1 }, end: { line: 7, column: 5 } },
			],
		]);
	});

	it("gives the document title its line and the metadata read before it", async () => {
		const document = await read(
			["// 注释", "[#top]", "= 书 [[gone]]", "", "正文"].join("\n"),
		);

		// 文档标题末尾的锚点官方总是摘下；metadata 里写了 ID 时文档的 ID 是后者。
		expect(document.title).toMatchObject({ text: "书", line: 3, ids: ["top"] });
		expect((await read("= 书 [[t3]]\n")).title?.ids).toEqual(["t3"]);
		expect(
			document.title?.metadata?.map((item) => [item.raw, item.ids]),
		).toEqual([["[#top]", ["top"]]]);
		// 没有标题行时（标题来自 doctitle 属性）不交 title：那是求过值的字。
		expect(
			(await read([":doctitle: 外来", "", "== 节"].join("\n"))).title,
		).toBeUndefined();
	});

	it("leaves Asciidoctor's log in toolDiagnostics", async () => {
		const stderr = vi.spyOn(process.stderr, "write");
		const document = await read(
			["= 书", "", "=== 跳级", "", "文字"].join("\n"),
		);

		expect(document.toolDiagnostics).toContainEqual(
			expect.objectContaining({
				level: "warning",
				code: "asciidoctor.log",
				source: { start: { line: 3, column: 1 }, end: { line: 3, column: 7 } },
			}),
		);
		expect(stderr).not.toHaveBeenCalled();
		stderr.mockRestore();
	});
});

describe("literal mode: what Asciidoctor substitutes", () => {
	it("extends a description list item to the last line read for it, nested lists included", async () => {
		const document = await read(
			[
				"= 书",
				"",
				"== 节",
				"",
				"键:: 第一行",
				"* 甲",
				"* 乙",
				"",
				"术语::",
				"说明",
				"*** End",
				"",
				"后:: 有挂件",
				"+",
				"----",
				"code",
				"----",
				"",
				"末:: 一",
				"",
				"段落",
			].join("\n"),
		);
		const list = collect(document.children, "descriptionList")[0];

		expect(list?.kind).toBe("descriptionList");
		if (list?.kind !== "descriptionList") return;
		expect(list.items.map((item) => [item.terms[0]?.text, item.span])).toEqual([
			["键", { startLine: 5, endLine: 7 }],
			["术语", { startLine: 9, endLine: 11 }],
			["后", { startLine: 13, endLine: 17 }],
			["末", { startLine: 19, endLine: 19 }],
		]);
	});

	it("hands out the anchors Asciidoctor converts in list items, a bibliography-like entry outside a bibliography list included", async () => {
		// [bibliography] 写在引入它的文件里时，这个文件自己读到的是普通列表：官方转换时 [[[id]]] 是 [ 加锚点 id 加 ]。
		const document = await read(
			[
				"== 参考资料",
				"",
				"* [[[upper-volume]]] 样本。",
				"* 项 [[x1]] 与 anchor:x2[]",
				". 有序 [[x3]]",
				"",
				"[bibliography]",
				"* [[[bib1, 书一]]] 书 [[in1]]。",
			].join("\n"),
		);

		expect(
			document.anchorOccurrences.map((anchor) => [
				anchor.raw,
				anchor.ids,
				anchor.syntax,
			]),
		).toEqual([
			["[[upper-volume]]", ["upper-volume"], "double-bracket"],
			["[[x1]]", ["x1"], "double-bracket"],
			["anchor:x2[]", ["x2"], "macro"],
			["[[x3]]", ["x3"], "double-bracket"],
			["[[[bib1, 书一]]]", ["bib1"], "bibliography"],
			["[[in1]]", ["in1"], "double-bracket"],
		]);
		expect(document.targets.map((target) => target.id)).toEqual([
			"upper-volume",
			"x1",
			"x2",
			"x3",
			"bib1",
			"in1",
		]);
	});

	it("reads the xrefs in a verbatim block whose subs include macros", async () => {
		const document = await read(
			[
				"= 书",
				"",
				"[subs=+macros]",
				"----",
				"xref:宏[]",
				"----",
				"",
				"----",
				"xref:不读[]",
				"----",
				"",
				"[source,sh,subs=normal]",
				"----",
				"<<自然>>",
				"----",
				"",
				"[subs=macros]",
				"....",
				"xref:字面[]",
				"....",
			].join("\n"),
		);

		expect(
			document.xrefOccurrences.map((xref) => [
				xref.raw,
				xref.sourceSpan?.start.line,
			]),
		).toEqual([
			["xref:宏[]", 5],
			["<<自然>>", 14],
			["xref:字面[]", 19],
		]);
	});
});

describe("literal mode: reading files", () => {
	it("reads the file system only when sourceText is not given", async () => {
		const path = writeFixture(
			"literal-file.adoc",
			"= 文件\n\ninclude::x.adoc[]\n",
		);
		const document = await parseAbundantTree({
			sourcePath: path,
			mode: "literal",
		});

		expect(document.mode).toBe("literal");
		expect(collect(document.children, "include")).toHaveLength(1);
		const result = await runCli([path, "--mode", "literal", "--json"]);
		expect(result.code).toBe(0);
		expect(JSON.parse(result.stdout).mode).toBe("literal");
	});
});

describe("literal mode: serving", () => {
	it("answers each request with one line and keeps reading after a bad one", async () => {
		const input = new PassThrough();
		const output = new PassThrough();
		const chunks: string[] = [];
		output.on("data", (chunk) => chunks.push(String(chunk)));
		const stderr = vi.spyOn(process.stderr, "write");
		const serving = serveLiteral(input, output);
		input.write(
			`${JSON.stringify({ path: "a.adoc", text: "= 甲\n\ninclude::x.adoc[]\n" })}\n`,
		);
		input.write("{not json}\n");
		input.write(`${JSON.stringify({ path: "b.adoc" })}\n`);
		input.end(`${JSON.stringify({ path: "c.adoc", text: "=== 跳级\n" })}\n`);
		await serving;
		stderr.mockRestore();

		const replies = chunks
			.join("")
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));
		expect(
			replies.map((reply) => [reply.path, Object.keys(reply).sort()]),
		).toEqual([
			["a.adoc", ["document", "path"]],
			[null, ["error", "path"]],
			["b.adoc", ["error", "path"]],
			["c.adoc", ["document", "path"]],
		]);
		const first = replies[0].document as AbundantDocument;
		expect(first.mode).toBe("literal");
		expect(first.title?.text).toBe("甲");
		expect(collect(first.children, "include")).toHaveLength(1);
		expect(stderr).not.toHaveBeenCalled();
	});

	it("serves only literal mode and takes no file", async () => {
		expect((await runCli(["--serve"])).stderr).toMatch(/--mode literal/);
		expect(
			(await runCli(["--serve", "--mode", "literal", "a.adoc"])).code,
		).toBe(1);
	});

	it("has no RDF 1.2 projection", async () => {
		expect(
			(await runCli(["a.adoc", "--mode", "literal", "--format", "rdf12"]))
				.stderr,
		).toMatch(/no RDF 1\.2 output/);
		const document = await read("= 书\n");
		expect(() => rdf12(document, { documentRoot: "." })).toThrow(
			/literal-mode document/,
		);
	});

	it("answers --help without waiting for stdin", async () => {
		const input = new PassThrough();
		const result = await runServing(
			["--serve", "--mode", "literal", "--help"],
			input,
			new PassThrough(),
		);

		expect(result.code).toBe(0);
		expect(result.stdout).toMatch(/--serve --mode literal/);
		input.destroy();
	});
});

function sections(document: AbundantDocument): SectionNode[] {
	return collect(document.children, "section") as SectionNode[];
}

function collect(
	nodes: readonly AbundantNode[] | undefined,
	kind: AbundantNode["kind"],
): AbundantNode[] {
	return (nodes ?? []).flatMap((node) => [
		...(node.kind === kind ? [node] : []),
		...collect(node.children, kind),
	]);
}

function collectStrings(
	value: unknown,
	path: string,
	into: [string, string][],
): void {
	if (typeof value === "string") {
		into.push([path, value]);
	} else if (Array.isArray(value)) {
		for (const [index, item] of value.entries()) {
			collectStrings(item, `${path}/${index}`, into);
		}
	} else if (value !== null && typeof value === "object") {
		for (const [key, item] of Object.entries(value)) {
			collectStrings(item, `${path}/${key}`, into);
		}
	}
}
