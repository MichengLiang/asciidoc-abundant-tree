import { describe, expect, it } from "vitest";
import type { ListingNode, ParagraphNode, SectionNode } from "../src/model";
import { parseAbundantTree } from "../src/parser";
import { writeFixture } from "./helpers";

describe("parser input edges", () => {
	it("keeps source spans stable for CRLF input", async () => {
		const path = writeFixture(
			"crlf-input.adoc",
			[
				"= Probe",
				"",
				"== Before",
				"",
				"See <<target>> in CRLF input.",
				"",
				"[#target]",
				"== Target",
				"",
			].join("\r\n"),
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const before = findNode(
			document.children,
			"section",
			"Before",
		) as SectionNode;
		const xref = document.xrefOccurrences[0];
		const target = findNode(
			document.children,
			"section",
			"Target",
		) as SectionNode;

		// 文档标题的 source 是它的标题切片，sourceSpan 与 raw、span 描述同一段（09 号书第 6 章 SourceLayer）。
		expect(document.title?.source?.sourceSpan).toEqual({
			start: { line: 1, column: 1 },
			end: { line: 2, column: 1 },
		});
		expect(before.titleSpan).toEqual({
			start: { line: 3, column: 4 },
			end: { line: 3, column: 10 },
		});
		expect(xref).toEqual(
			expect.objectContaining({
				raw: "<<target>>",
				sourceSpan: {
					start: { line: 5, column: 5 },
					end: { line: 5, column: 15 },
				},
				containingSectionId: "_before",
			}),
		);
		expect(target.titleSpan).toEqual({
			start: { line: 8, column: 4 },
			end: { line: 8, column: 10 },
		});
	});

	it("counts Unicode columns by code point for inline occurrences", async () => {
		const path = writeFixture(
			"unicode-columns.adoc",
			`= Probe

== Before

中文🙂 before [[锚点]] and <<目标🙂>>.

[#目标🙂]
== Target
`,
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const anchor = document.anchorOccurrences[0];
		const xref = document.xrefOccurrences[0];

		expect(anchor).toEqual(
			expect.objectContaining({
				raw: "[[锚点]]",
				sourceSpan: {
					start: { line: 5, column: 12 },
					end: { line: 5, column: 18 },
				},
			}),
		);
		expect(xref).toEqual(
			expect.objectContaining({
				raw: "<<目标🙂>>",
				sourceSpan: {
					start: { line: 5, column: 23 },
					end: { line: 5, column: 30 },
				},
			}),
		);
	});

	it("does not extend no-trailing-newline paragraph spans past EOF", async () => {
		const path = writeFixture(
			"no-trailing-newline-paragraph.adoc",
			"= Probe\n\n== Before\n\nFinal paragraph without trailing newline.",
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const before = findNode(
			document.children,
			"section",
			"Before",
		) as SectionNode;
		const paragraph = findNode(document.children, "paragraph") as ParagraphNode;

		expect(before.span).toEqual({ startLine: 3, endLine: 5 });
		expect(paragraph.text).toBe("Final paragraph without trailing newline.");
		expect(paragraph.source?.span).toEqual({ startLine: 5, endLine: 5 });
	});

	it("does not extend no-trailing-newline listing spans past EOF", async () => {
		const path = writeFixture(
			"no-trailing-newline-listing.adoc",
			"= Probe\n\n== Before\n\n----\ncode\n----",
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const listing = findNode(document.children, "listing") as ListingNode;

		expect(listing.span).toEqual({ startLine: 5, endLine: 7 });
		expect(listing.contentSpan).toEqual({ startLine: 6, endLine: 6 });
		expect(listing.content).toBe("code");
	});

	it("parses a document title only without manufacturing sections", async () => {
		const path = writeFixture("title-only.adoc", "= Only Title");

		const document = await parseAbundantTree({ sourcePath: path });

		expect(document.title).toEqual(
			expect.objectContaining({
				text: "Only Title",
				source: expect.objectContaining({
					line: 1,
					sourceSpan: {
						start: { line: 1, column: 1 },
						end: { line: 1, column: 13 },
					},
				}),
			}),
		);
		expect(document.children).toEqual([]);
		expect(document.targets).toEqual([]);
		expect(document.xrefOccurrences).toEqual([]);
		expect(document.anchorOccurrences).toEqual([]);
	});

	it("parses an empty document without manufacturing a title or structure", async () => {
		const path = writeFixture("empty-document.adoc", "");

		const document = await parseAbundantTree({ sourcePath: path });

		// 没有标题行，就没有标题的源坐标（09 号书第 5 章 Title）。
		expect(document.title?.text).toBe("");
		expect(document.title?.source).toBeUndefined();
		expect(document.children).toEqual([]);
		expect(document.targets).toEqual([]);
		expect(document.xrefOccurrences).toEqual([]);
		expect(document.anchorOccurrences).toEqual([]);
	});

	it("gives a section its heading slice as source, in single-file mode as in book-entry", async () => {
		const path = writeFixture(
			"heading-slice-source.adoc",
			"= 文\n\n导言。\n\n[#outer]\n== 外\n\n外文。\n\n=== 内\n\n内文。\n",
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const outer = document.children.find(
			(child) => child.kind === "section",
		) as SectionNode;
		const inner = outer.children?.find(
			(child) => child.kind === "section",
		) as SectionNode;

		// 切片从 metadata 起，到下一个标题切片的起点之前（06 号书第 3 章）：外节不含内节的文字。
		expect(outer.source?.span).toEqual({ startLine: 5, endLine: 9 });
		expect(outer.source?.raw).toBe("[#outer]\n== 外\n\n外文。\n\n");
		expect(outer.span).toEqual(outer.source?.span);
		// 最后一个切片到作者写下的最后一行：以换行结尾的文件，split 出来的最后那个空串不是一行。
		expect(inner.source?.span).toEqual({ startLine: 10, endLine: 12 });
		expect(document.title?.source?.span).toEqual({ startLine: 1, endLine: 4 });
	});

	it("starts the document title slice at the metadata written before the title", async () => {
		const path = writeFixture(
			"title-metadata-slice.adoc",
			"// 开头的注释\n[#quick-ref]\n= 速查\n\n导言。\n\n== 节\n",
		);

		const document = await parseAbundantTree({ sourcePath: path });

		// 与节相同：标题切片从标题头部的 metadata 起（06 号书第 3 章），行注释不是 metadata surface，不算起点。
		expect(document.title?.source?.line).toBe(3);
		expect(document.title?.source?.span).toEqual({ startLine: 2, endLine: 6 });
	});

	it("takes the document title line from the official header, not from line 1", async () => {
		const path = writeFixture(
			"title-after-comment.adoc",
			"// 开头的注释\n\n= 真正的 {x} 标题 xref:a[]\n:x: X\n\n[[a]]\n== 节\n",
		);

		const document = await parseAbundantTree({ sourcePath: path });

		expect(document.title?.text).toBe("真正的 X 标题 xref:a[]");
		expect(document.title?.source?.line).toBe(3);
		expect(document.title?.source?.sourceSpan?.start.line).toBe(3);
		// 标题里的 xref 同样从标题行认出。
		expect(
			document.xrefOccurrences.map((xref) => xref.sourceSpan?.start.line),
		).toEqual([3]);
	});

	it("reads headlines and custom IDs the way Asciidoctor reads the title line", async () => {
		const path = writeFixture(
			"headline-official-title.adoc",
			[
				"= 文",
				"",
				"== 红烧肉 [[hongshao]]",
				"",
				"[[given]]",
				"== 火候",
				"",
				"== 糖色",
				"",
				"Setext Title",
				"~~~~~~~~~~~~",
				"",
				"[discrete]",
				"== 浮标题 [[float]]",
				"",
			].join("\n"),
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const sections = (document.children as SectionNode[]).map((section) => [
			section.title,
			section.ids,
			section.idOrigin,
		]);

		expect(sections).toEqual([
			["红烧肉", ["hongshao"], "source"],
			["火候", ["given"], "source"],
			["糖色", ["_糖色"], "asciidoctor-generated"],
		]);
		const nested = (document.children[2] as SectionNode).children?.[0] as
			| SectionNode
			| undefined;
		expect([nested?.title, nested?.idOrigin]).toEqual([
			"Setext Title",
			"asciidoctor-generated",
		]);
		expect(
			document.targets
				.filter((target) => target.id === "float")
				.map((target) => target.idOrigin),
		).toEqual(["source"]);
	});

	it("preserves attrlist edge metadata on blocks without inventing structure", async () => {
		const path = writeFixture(
			"metadata-attrlist-edges.adoc",
			`= Probe

[source,ts,#late-id,.late-role,flag=,key=value=with=equals]
----
const value = 1;
----

[[anchored-listing,Anchored Listing]]
[quote]
----
quoted
----
`,
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const listings = collectNodes(
			document.children,
			"listing",
		) as ListingNode[];

		expect(listings[0]).toEqual(
			expect.objectContaining({
				// 官方只在第一个位置属性里认 #id 与 .role 的简写：#late-id、.late-role 是第 3、4 个位置属性，块没有 ID 与
				// role（09 号书第 8 章 Metadata Attachment，attrlist 由官方拆）。
				ids: [],
				style: "source",
				language: "ts",
				metadata: [
					expect.objectContaining({
						metadataKind: "attrlist",
						ids: [],
						roles: [],
						// source、ts 是位置属性推出的 style 与 language，只在块的 style、language 上（#031）。
						attributes: {
							flag: "",
							key: "value=with=equals",
						},
					}),
				],
			}),
		);
		expect(listings[1]).toEqual(
			expect.objectContaining({
				ids: ["anchored-listing"],
				style: "quote",
				metadata: [
					expect.objectContaining({
						metadataKind: "anchor",
						ids: ["anchored-listing"],
					}),
					expect.objectContaining({
						metadataKind: "attrlist",
						attributes: {},
					}),
				],
			}),
		);
	});

	it("preserves id and role attrlists that intentionally omit style and language", async () => {
		const path = writeFixture(
			"metadata-id-role-only.adoc",
			`= Probe

[.role-only]
----
content
----
`,
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const listing = findNode(document.children, "listing") as ListingNode;
		const attrlist = listing.metadata?.find(
			(metadata) => metadata.metadataKind === "attrlist",
		);

		expect(listing).toEqual(
			expect.objectContaining({
				ids: [],
				style: "listing",
			}),
		);
		expect(listing).not.toHaveProperty("language");
		expect(attrlist).toEqual(
			expect.objectContaining({
				ids: [],
				roles: ["role-only"],
				attributes: {},
			}),
		);
		expect(attrlist).not.toHaveProperty("style");
		expect(attrlist?.attributes).not.toHaveProperty("style");
		expect(attrlist?.attributes).not.toHaveProperty("language");
	});

	it("parses section shorthand id roles and named attributes as one attrlist", async () => {
		const path = writeFixture(
			"metadata-section-id-role-attributes.adoc",
			`= Probe

[#abc.section, kind=policy, status=active, owner=ops]
== 西红柿
`,
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const section = findNode(
			document.children,
			"section",
			"西红柿",
		) as SectionNode;
		const attrlist = section.metadata?.find(
			(metadata) => metadata.metadataKind === "attrlist",
		);

		expect(section).toEqual(
			expect.objectContaining({
				ids: ["abc"],
				title: "西红柿",
			}),
		);
		expect(attrlist).toEqual(
			expect.objectContaining({
				metadataKind: "attrlist",
				ids: ["abc"],
				roles: ["section"],
				attributes: {
					kind: "policy",
					status: "active",
					owner: "ops",
				},
			}),
		);
	});

	it("preserves only RDF12 for marker bare attrlist fields", async () => {
		const path = writeFixture(
			"metadata-rdf12-for-markers.adoc",
			`= Probe

[.banana, for]
----
source owner
----

[.banana, for=delivery]
----
selector
----

[.banana, forSelector=delivery]
----
explicit selector
----

[.banana, customFlag]
----
ordinary bare token
----
`,
		);

		const document = await parseAbundantTree({ sourcePath: path });
		const listings = collectNodes(
			document.children,
			"listing",
		) as ListingNode[];
		const attrlists = listings.map((listing) =>
			listing.metadata?.find(
				(metadata) => metadata.metadataKind === "attrlist",
			),
		);

		expect(listings[0]).not.toHaveProperty("language");
		// 无值的 for 是位置属性里的一个词，记作 marker，不是名为 for 的命名属性。
		expect(attrlists[0]).toEqual(
			expect.objectContaining({
				roles: ["banana"],
				attributes: {},
				markers: ["for"],
			}),
		);
		expect(attrlists[1]).toEqual(
			expect.objectContaining({
				roles: ["banana"],
				attributes: { for: "delivery" },
			}),
		);
		expect(attrlists[2]).toEqual(
			expect.objectContaining({
				roles: ["banana"],
				attributes: { forSelector: "delivery" },
			}),
		);
		expect(attrlists[3]).toEqual(
			expect.objectContaining({
				roles: ["banana"],
				attributes: {},
			}),
		);
	});
});

function findNode(
	nodes: unknown[],
	kind: string,
	title?: string,
): unknown | undefined {
	for (const node of nodes as Array<{
		kind?: string;
		title?: string;
		children?: unknown[];
	}>) {
		if (node.kind === kind && (title === undefined || node.title === title)) {
			return node;
		}
		const found = findNode(node.children ?? [], kind, title);
		if (found) {
			return found;
		}
	}
	return undefined;
}

function collectNodes(nodes: unknown[], kind: string): unknown[] {
	const result: unknown[] = [];
	for (const node of nodes as Array<{ kind?: string; children?: unknown[] }>) {
		if (node.kind === kind) {
			result.push(node);
		}
		result.push(...collectNodes(node.children ?? [], kind));
	}
	return result;
}
