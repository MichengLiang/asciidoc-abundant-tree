import { type Block, load, MemoryLogger } from "@asciidoctor/core";
import { describe, expect, it } from "vitest";
import { writeFixture } from "./helpers";

// 出处补丁的 literal 开关（09 号书第 11 章「带出处的 core」、第 13 章「开关」）：默认关，关着时读法不变；打开时只改预处理的
// 三处（条件指令、include、:leveloffset:），记录挂在 document.literalDirectives 上。
type LiteralDocument = Awaited<ReturnType<typeof load>> & {
	literalDirectives?: {
		line: number;
		kind: string;
		text: string;
		governs?: { start: number; end: number | null };
	}[];
};

const source = [
	"= 书",
	"include::literal-switch-attrs.adoc[]",
	":doctype: book",
	"",
	":leveloffset: +1",
	"",
	"= 一级",
	"",
	"ifdef::nowhere[]",
	"被排除的段落",
	"endif::[]",
	"",
	"include::literal-switch-body.adoc[]",
].join("\n");

describe("literal switch of the patched core", () => {
	it("is off by default: includes expand, conditions are evaluated, leveloffset applies", async () => {
		const path = writeFixture("literal-switch-book.adoc", source);
		writeFixture("literal-switch-attrs.adoc", ":who: 甲\n");
		writeFixture("literal-switch-body.adoc", "引入的段落\n");
		const document = (await load(source, {
			safe: "unsafe",
			base_dir: path.slice(0, path.lastIndexOf("/")),
			sourcemap: true,
		} as Parameters<typeof load>[1])) as LiteralDocument;

		expect(document.literalDirectives).toBeUndefined();
		expect(document.getAttribute("who")).toBe("甲");
		expect(document.getSections().map((section) => section.getLevel())).toEqual(
			[1],
		);
		const paragraphs = (await document.findBy({
			context: "paragraph",
		})) as Block[];
		expect(
			paragraphs.map((paragraph) => paragraph.getSourceLines().join("\n")),
		).toEqual(["引入的段落"]);
	});

	it("when on, records the directives, reads both branches and keeps include lines in the line stream", async () => {
		const document = (await load(source, {
			safe: "secure",
			sourcemap: true,
			literal: true,
			// 部下没有章，官方报错；这里只看结构。
			logger: MemoryLogger.create(),
		} as Parameters<typeof load>[1])) as LiteralDocument;

		expect(document.literalDirectives).toEqual([
			{
				line: 2,
				kind: "include",
				text: "include::literal-switch-attrs.adoc[]",
			},
			{ line: 5, kind: "leveloffset", text: ":leveloffset: +1" },
			{
				line: 9,
				kind: "ifdef",
				text: "ifdef::nowhere[]",
				governs: { start: 10, end: 10 },
			},
			{ line: 11, kind: "endif", text: "endif::[]" },
			{
				line: 13,
				kind: "include",
				text: "include::literal-switch-body.adoc[]",
			},
		]);
		// 文档头里的 include 拿走：留下的话，紧跟标题的这一行会被读成作者行。
		expect(document.getAuthor()).toBeNull();
		expect(document.getDoctype()).toBe("book");
		// 层级偏移不生效：= 一级 仍是零级（book 的部）。
		expect(document.getSections().map((section) => section.getLevel())).toEqual(
			[0],
		);
		const paragraphs = (await document.findBy({
			context: "paragraph",
		})) as Block[];
		expect(
			paragraphs.map((paragraph) => paragraph.getSourceLines().join("\n")),
		).toEqual(["被排除的段落", "include::literal-switch-body.adoc[]"]);
	});
});
