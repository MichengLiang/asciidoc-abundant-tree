import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { rdf12 } from "../src/index";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

// 09 号书第 5、8 章：文档标题前写的 custom ID 与节一样进模型：文档标题的 ids 与 metadata、target 目录；06 号书：投影写
// aat:addressLabel 与 metadata 的行范围，按这个 ID 写的引用绑到文档标题。

describe("the document title's custom ID", () => {
	it("is in the model, the target catalog and the label space in single-file mode", async () => {
		const path = writeFixture(
			"document-title-id.adoc",
			"[#quick-ref]\n= 速查\n\n导言。\n\n== 节\n\n见 xref:quick-ref[]。\n",
		);
		const document = await parseAbundantTree({ sourcePath: path });

		expect(document.title).toMatchObject({
			text: "速查",
			ids: ["quick-ref"],
			metadata: [expect.objectContaining({ raw: "[#quick-ref]", line: 1 })],
		});
		expect(document.targets).toContainEqual(
			expect.objectContaining({
				id: "quick-ref",
				targetType: "section",
				title: "速查",
				idOrigin: "source",
			}),
		);
		const { ttl } = rdf12(document, { documentRoot: dirname(path) });
		expect(ttl).toMatch(/aat:addressLabel "quick-ref"/u);
		expect(ttl).toMatch(/aat:metadataStartLine 1;/u);
		expect(ttl).toMatch(/<<\(:heading-2 aat:references :heading-1\)>>/u);
	});

	it("takes the trailing [[id]] when no ID is written above, and only the one above when both are", async () => {
		const trailing = await parseAbundantTree({
			sourcePath: writeFixture(
				"document-title-anchor.adoc",
				"= 速查 [[top]]\n\n正文\n",
			),
		});
		const both = await parseAbundantTree({
			sourcePath: writeFixture(
				"document-title-both.adoc",
				"[#above]\n= 速查 [[gone]]\n\n正文\n",
			),
		});

		expect([trailing.title?.text, trailing.title?.ids]).toEqual([
			"速查",
			["top"],
		]);
		expect(both.title?.ids).toEqual(["above"]);
		expect(both.targets.map((target) => target.id)).not.toContain("gone");
	});

	it("binds from another file in book-entry mode", async () => {
		mkdirSync(
			join(dirname(writeFixture(".keep", "")), "document-title-id-book"),
			{
				recursive: true,
			},
		);
		const book = writeFixture(
			"document-title-id-book/book.adoc",
			"[#book-top]\n= 书\n\ninclude::ch.adoc[]\n",
		);
		writeFixture(
			"document-title-id-book/ch.adoc",
			"== 章\n\n见 xref:book-top[]。\n",
		);
		const root = dirname(book);
		const document = await parseAbundantTree({
			sourcePath: book,
			mode: "book-entry",
			documentRoot: root,
		});

		expect(document.title?.ids).toEqual(["book-top"]);
		const { ttl } = rdf12(document, { documentRoot: root });
		expect(ttl).toMatch(/aat:addressLabel "book-top"/u);
		expect(ttl).toMatch(/aat:metadataStartLine 1;/u);
		expect(ttl).toMatch(/<<\(:heading-2 aat:references :heading-1\)>>/u);
	});
});
