import { recognizeAnchorOccurrences } from "./anchor-recognition";
import type {
	AsciidoctorAdapter,
	AsciidoctorBlock,
	LiteralLoad,
} from "./asciidoctor-adapter";
import { addAnchorTargets, completeXrefTargetTypes } from "./binding-merge";
import { attachHeadingDescriptionMetadata } from "./heading-description-metadata";
import {
	alignLiteralSourceLocations,
	finishLiteralReading,
	readIncludeAttributes,
} from "./literal-reading";
import { readAttributeLists } from "./metadata-parser";
import type { AbundantDocument, AsciidoctorLayer, ParserInfo } from "./model";
import { definedObject } from "./object-utils";
import { documentTitleLine } from "./official-block-utils";
import { projectOfficialDocument } from "./official-projector";
import { completeOfficialSourceLocations } from "./official-source-location";
import type { SourceIdentityApi } from "./source-identity";
import type { LineTable } from "./source-lines";
import {
	type HeadlineExpansion,
	projectSourceSurfaces,
} from "./source-surfaces";
import { recognizeXrefOccurrences } from "./xref-recognition";

export type ParserCoreInput = {
	readonly officialDocument: AsciidoctorBlock;
	readonly adapter: AsciidoctorAdapter;
	readonly lineTable: LineTable;
	readonly sourcePath: string;
	readonly sourceText: string;
	readonly sourceFiles?: AbundantDocument["sourceFiles"];
	readonly mode: AbundantDocument["mode"];
	readonly sourceIdentity: SourceIdentityApi;
	readonly sourceSurfacePath?: string;
	// literal mode（09 号书第 13 章）：照字面读出的官方文档与补丁的记录。
	readonly literal?: LiteralLoad;
};

export async function parseAsciidoctorDocument(
	input: ParserCoreInput,
): Promise<AbundantDocument> {
	completeOfficialSourceLocations(input.officialDocument, input.lineTable);
	if (input.literal) {
		alignLiteralSourceLocations(input.officialDocument);
	}
	// 元数据扫描是同步的，官方读 attrlist 是异步的：先让官方把这份源里每一个 attrlist 读一遍，随这次解析往下传。
	const attributeLists = await readAttributeLists(input.lineTable, (text) =>
		input.adapter.readAttributeList(input.officialDocument, text),
	);
	const sourceSurfaces = projectSourceSurfaces({
		officialDocument: input.officialDocument,
		lineTable: input.lineTable,
		attributeLists,
		sourceIdentity: input.sourceIdentity,
		...(input.sourceSurfacePath ? { sourcePath: input.sourceSurfacePath } : {}),
	});
	// xref 在投影之前定下：投影器按源范围把它们挂到段落、描述与表格下面。
	const xrefOccurrences = await recognizeXrefOccurrences({
		adapter: input.adapter,
		officialDocument: input.officialDocument,
		lineTable: input.lineTable,
		regions: sourceSurfaces.xrefRegions,
		sectionByLine: sourceSurfaces.sectionByLine,
		toolDiagnostics: sourceSurfaces.toolDiagnostics,
	});
	const anchorOccurrences = await recognizeAnchorOccurrences({
		adapter: input.adapter,
		officialDocument: input.officialDocument,
		lineTable: input.lineTable,
		regions: sourceSurfaces.xrefRegions,
		anchors: sourceSurfaces.anchorOccurrences,
		toolDiagnostics: sourceSurfaces.toolDiagnostics,
	});
	// literal mode 的标题照写下的字，不展开属性引用。
	if (!input.literal) {
		await expandHeadlineAttributes(input, sourceSurfaces.headlineExpansions);
	}
	const titleSource = sourceSurfaces.titleSource;
	const titleText = input.literal ? "" : await documentTitleText(input);
	const officialProjection = projectOfficialDocument({
		officialDocument: input.officialDocument,
		lineTable: input.lineTable,
		sections: sourceSurfaces.sections,
		sectionByLine: sourceSurfaces.sectionByLine,
		xrefOccurrences,
		anchorOccurrences,
		headingInlineMetadataOccurrences:
			sourceSurfaces.headingInlineMetadataOccurrences,
		intervalByBlock: sourceSurfaces.intervalByBlock,
		projectableBlocks: sourceSurfaces.projectableBlocks,
		sectionByBlock: sourceSurfaces.sectionByBlock,
		literal: input.literal
			? {
					includeBlocks: input.literal.includeBlocks,
					includeLines: new Set(
						input.literal.directives
							.filter((directive) => directive.kind === "include")
							.map((directive) => directive.line),
					),
				}
			: undefined,
	});

	addAnchorTargets(officialProjection.targets, anchorOccurrences);
	completeXrefTargetTypes(xrefOccurrences, officialProjection.targets);

	const document: AbundantDocument = {
		kind: "document",
		sourcePath: input.sourcePath,
		sourceText: input.sourceText,
		...(input.sourceFiles !== undefined
			? { sourceFiles: input.sourceFiles }
			: {}),
		mode: input.mode,
		parser: parserInfo(input.adapter),
		title: {
			kind: "title",
			text: titleText,
			...(titleSource ? { source: titleSource } : {}),
			asciidoctor: definedObject({
				context: input.officialDocument.getContext?.(),
				nodeName: input.officialDocument.getNodeName?.(),
				reftext: input.officialDocument.getDocumentTitle?.() ?? undefined,
			}) as AsciidoctorLayer,
		},
		children: officialProjection.children,
		targets: officialProjection.targets,
		xrefOccurrences,
		anchorOccurrences,
		headingInlineMetadataOccurrences:
			sourceSurfaces.headingInlineMetadataOccurrences,
		toolDiagnostics: sourceSurfaces.toolDiagnostics,
	};
	// literal mode 不把标题下的描述列表摘成字段：那是读者的约定，由读者照它自己的规则读。
	if (input.literal) {
		return finishLiteralReading(document, {
			officialDocument: input.officialDocument,
			lineTable: input.lineTable,
			attributeLists,
			literal: input.literal,
			titleSource,
			includeAttributes: await readIncludeAttributes(input.literal, (text) =>
				input.adapter.readAttributeList(input.officialDocument, text),
			),
		});
	}
	return attachHeadingDescriptionMetadata(document);
}

async function expandHeadlineAttributes(
	input: ParserCoreInput,
	expansions: readonly HeadlineExpansion[],
): Promise<void> {
	if (expansions.length === 0) {
		return;
	}
	const expanded = await input.adapter.expandAttributes(
		input.officialDocument,
		expansions.map(({ owner, section }) => ({ owner, text: section.title })),
	);
	for (const [index, { section }] of expansions.entries()) {
		section.title = expanded[index] ?? section.title;
	}
}

// 文档标题同样取作者写下的文字（06 号书第 2 章 Headline）：官方读文档头时留下的未经替换的标题，再展开属性引用。
// 没有标题行时（标题来自 doctitle 属性等），照官方给的标题。
async function documentTitleText(input: ParserCoreInput): Promise<string> {
	const official = input.officialDocument.getDocumentTitle?.() ?? "";
	const written = documentTitleLine(input.officialDocument)
		? input.officialDocument.getHeader?.()?.rawTitle
		: undefined;
	if (!written || official === "") {
		return official;
	}
	if (!written.includes("{")) {
		return written;
	}
	const [expanded] = await input.adapter.expandAttributes(
		input.officialDocument,
		[{ owner: input.officialDocument, text: written }],
	);
	return expanded ?? written;
}

function parserInfo(adapter: AsciidoctorAdapter): ParserInfo {
	return {
		name: "@asciidoctor/core",
		version: adapter.parserVersion,
	};
}
