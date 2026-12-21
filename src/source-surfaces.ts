import type { AsciidoctorBlock } from "./asciidoctor-adapter";
import type { SourceAwareLogicalDocument } from "./book-entry/line-origin-model";
import {
	recoverSourceAwareHeadingSpan,
	recoverSourceAwareSectionSourceLayer,
	recoverSourceAwareSourceLayer,
	recoverSourceAwareTitleSpan,
	sourceAwareDocumentForLineTable,
} from "./book-entry/source-aware-coordinate";
import { scanInlineOccurrencesInOfficialBlocks } from "./inline-occurrence-scanner";
import {
	type AttributeListReadings,
	officialMetadata,
} from "./metadata-parser";
import type {
	AnchorOccurrenceNode,
	HeadingInlineMetadataOccurrenceNode,
	LineSpan,
	SectionNode,
	SourceLayer,
	SourceSpan,
	TargetType,
	ToolDiagnostic,
} from "./model";
import { definedObject } from "./object-utils";
import { officialBlockPolicy } from "./official-block-policy";
import { documentTitleLine } from "./official-block-utils";
import type { OfficialBlockSurface } from "./official-block-walker";
import { walkOfficialBlocks } from "./official-block-walker";
import type { SourceIdentityApi } from "./source-identity";
import {
	headingLineSpan,
	resolveSourceInterval,
	type SourceInterval,
	titleTextSpan,
} from "./source-interval-resolver";
import {
	definedSourceSpan,
	finalAuthoredLine,
	type LineTable,
	sourceLines,
	sourceSpanFromLineSpan,
	spanForLineText,
} from "./source-lines";
import type { XrefProbeRegion } from "./xref-recognition";

export type HeadingSpans = Pick<SectionNode, "headingSpan" | "titleSpan">;

export type SourceSurfaces = {
	blockSurfaces: OfficialBlockSurface[];
	intervalByBlock: WeakMap<AsciidoctorBlock, SourceInterval>;
	projectableBlocks: WeakSet<AsciidoctorBlock>;
	sectionByBlock: WeakMap<AsciidoctorBlock, SectionNode>;
	sections: SectionNode[];
	// 标题文字里写了属性引用的 section：属性要按它在文中那个位置的取值展开，交给 adapter 在官方块树上回放。
	headlineExpansions: HeadlineExpansion[];
	// 文档标题的标题切片；没有标题行时没有。
	titleSource: SourceLayer | undefined;
	// 文档标题自己占的行与标题文字的位置，与节的同一种算法；没有标题行时是空的。
	titleSpans: HeadingSpans;
	// 收下 xref 的官方节点与文字区域，交给 xref-recognition 由官方认定。
	xrefRegions: XrefProbeRegion[];
	anchorOccurrences: AnchorOccurrenceNode[];
	headingInlineMetadataOccurrences: HeadingInlineMetadataOccurrenceNode[];
	// 键是逻辑行：出现处、块属于哪个 section 都在逻辑文档上判定（10 号书「结构关系在 Logical Document 上判定」）。
	sectionByLine: Map<number, SectionNode>;
	toolDiagnostics: ToolDiagnostic[];
};

export type HeadlineExpansion = {
	readonly owner: AsciidoctorBlock;
	readonly section: SectionNode;
};

type OriginHeadingBoundary = {
	readonly relativePath: string;
	readonly headingLine: number;
	readonly sliceStartLine: number;
};

type OriginHeadingBoundaryIndex = Map<string, readonly OriginHeadingBoundary[]>;

export function projectSourceSurfaces(options: {
	officialDocument: AsciidoctorBlock;
	lineTable: LineTable;
	attributeLists: AttributeListReadings;
	sourceIdentity: SourceIdentityApi;
	sourcePath?: string;
}): SourceSurfaces {
	const blockSurfaces = walkOfficialBlocks(options.officialDocument);
	const intervalByBlock = new WeakMap<AsciidoctorBlock, SourceInterval>();
	const projectableBlocks = new WeakSet<AsciidoctorBlock>();
	const toolDiagnostics: ToolDiagnostic[] = [];
	const mainSourcePath = options.sourcePath
		? options.sourceIdentity.normalize(
				options.sourceIdentity.resolve(options.sourcePath),
			)
		: undefined;
	const sourceAwareDocument = sourceAwareDocumentForLineTable(
		options.lineTable,
	);

	for (const surface of blockSurfaces) {
		const policy = officialBlockPolicy(surface.block);
		if (
			isExternalSourceSurface(surface, mainSourcePath, options.sourceIdentity)
		) {
			if (policy === "diagnostic") {
				toolDiagnostics.push(unknownContextDiagnostic(surface));
			}
			toolDiagnostics.push({
				level: "warning",
				code: "source-location.external-file",
				message: `Official block source location points outside the parsed source file: ${sourceLocationLabel(surface, options.sourceIdentity)}.`,
			});
			continue;
		}
		if (surface.sourceLine === undefined) {
			if (policy === "diagnostic") {
				toolDiagnostics.push(unknownContextDiagnostic(surface));
			}
			toolDiagnostics.push({
				level: "warning",
				code: "source-location.missing",
				message: `Official block source location is missing for context '${surface.context ?? "undefined"}' node '${surface.nodeName ?? "undefined"}'.`,
			});
			continue;
		}
		const interval = resolveSourceInterval(
			surface,
			options.lineTable,
			options.attributeLists,
		);
		if (!interval) {
			continue;
		}
		intervalByBlock.set(surface.block, interval);
		if (policy !== "diagnostic" && !hasDiagnosticPolicyAncestor(surface)) {
			projectableBlocks.add(surface.block);
		}
		toolDiagnostics.push(...interval.diagnostics);
		if (
			sourceAwareDocument &&
			["paragraph", "listing", "table"].includes(surface.context ?? "")
		) {
			const recovered = recoverSourceAwareSourceLayer(
				sourceAwareDocument,
				interval.span,
				{
					logicalSourceSpan: interval.sourceSpan,
					raw: "lines",
					diagnosticContext: `${surface.context} block`,
				},
			);
			if (!recovered.ok) {
				toolDiagnostics.push(recovered.diagnostic);
			}
		}
		if (policy === "diagnostic") {
			toolDiagnostics.push(unknownContextDiagnostic(surface, interval));
		}
	}

	const header = options.officialDocument.getHeader?.() ?? {};
	const titleLine = documentTitleLine(options.officialDocument);
	const {
		sections,
		sectionByBlock,
		headlineExpansions,
		titleSource,
		titleSpans,
	} = buildSectionSurfaces(
		blockSurfaces,
		intervalByBlock,
		options.lineTable,
		toolDiagnostics,
		sourceAwareDocument,
		titleLine === undefined ? undefined : headingLineSpan(header, titleLine),
		officialMetadata(options.lineTable, header, options.attributeLists).at(0)
			?.line,
	);
	const sectionByLine = mapSectionScope(
		blockSurfaces,
		sectionByBlock,
		intervalByBlock,
	);
	const { xrefRegions, anchorOccurrences, headingInlineMetadataOccurrences } =
		scanInlineOccurrencesInOfficialBlocks({
			lineTable: options.lineTable,
			attributeLists: options.attributeLists,
			blockSurfaces,
			intervalByBlock,
			sectionByLine,
			officialDocument: options.officialDocument,
			toolDiagnostics,
		});

	return {
		blockSurfaces,
		intervalByBlock,
		projectableBlocks,
		sectionByBlock,
		sections,
		headlineExpansions,
		titleSource,
		titleSpans,
		xrefRegions,
		anchorOccurrences,
		headingInlineMetadataOccurrences,
		sectionByLine,
		toolDiagnostics,
	};
}

function isExternalSourceSurface(
	surface: OfficialBlockSurface,
	mainSourcePath: string | undefined,
	sourceIdentity: SourceIdentityApi,
): boolean {
	if (!mainSourcePath) {
		return false;
	}
	const sourceFile = sourceFilePath(surface, sourceIdentity);
	return (
		sourceFile !== undefined &&
		sourceIdentity.normalize(sourceFile) !== mainSourcePath
	);
}

function sourceFilePath(
	surface: OfficialBlockSurface,
	sourceIdentity: SourceIdentityApi,
): string | undefined {
	const sourceFile = surface.sourcePath ?? surface.sourceFile;
	if (!sourceFile) {
		return undefined;
	}
	if (sourceIdentity.isAbsolute(sourceFile)) {
		return sourceFile;
	}
	if (surface.sourceDirectory) {
		return sourceIdentity.join(surface.sourceDirectory, sourceFile);
	}
	return undefined;
}

function sourceLocationLabel(
	surface: OfficialBlockSurface,
	sourceIdentity: SourceIdentityApi,
): string {
	return (
		surface.sourcePath ??
		surface.sourceFile ??
		(surface.sourceDirectory
			? sourceIdentity.join(
					surface.sourceDirectory,
					sourceIdentity.basename(surface.sourceFile ?? ""),
				)
			: "unknown source")
	);
}

function unknownContextDiagnostic(
	surface: OfficialBlockSurface,
	interval?: SourceInterval | undefined,
): ToolDiagnostic {
	return definedObject({
		level: "warning",
		code: "official-block-context.unknown",
		message: `Unknown official block context '${surface.context ?? "undefined"}' was skipped conservatively.`,
		source: interval?.sourceSpan,
	}) as ToolDiagnostic;
}

function buildSectionSurfaces(
	blockSurfaces: OfficialBlockSurface[],
	intervalByBlock: WeakMap<AsciidoctorBlock, SourceInterval>,
	lineTable: LineTable,
	toolDiagnostics: ToolDiagnostic[],
	sourceAwareDocument: SourceAwareLogicalDocument | undefined,
	titleHeadingSpan: LineSpan | undefined,
	// 文档标题前的 metadata（文档头读掉的）从哪一行起；标题切片从这里起，与节相同。
	titleMetadataStartLine: number | undefined,
): {
	sections: SectionNode[];
	sectionByBlock: WeakMap<AsciidoctorBlock, SectionNode>;
	headlineExpansions: HeadlineExpansion[];
	titleSource: SourceLayer | undefined;
	titleSpans: HeadingSpans;
} {
	const sections: SectionNode[] = [];
	const headlineExpansions: HeadlineExpansion[] = [];
	const sectionByBlock = new WeakMap<AsciidoctorBlock, SectionNode>();
	// 节与文档标题的 source 都是标题切片（06 号书第 3 章；09 号书第 5 章）：从 metadata 起，到同一个源文件里下一个
	// 标题切片的起点之前，没有下一个时到文件最后一行。两种模式含义相同：book-entry 下一节可能跨几个文件，只有切片在
	// 各自的文件里连续；整节的范围由节点树的父子关系表达。
	const originOf = originOfLines(sourceAwareDocument);
	const boundaries = buildOriginHeadingBoundaryIndex(
		blockSurfaces,
		intervalByBlock,
		originOf,
	);
	const sliceOf = (
		headingLine: number,
		metadataStartLine: number,
		titleSpan: SourceSpan | undefined,
	) => {
		const boundary = headingSliceBoundary(
			originOf,
			headingLine,
			metadataStartLine,
		);
		const next = boundary
			? nextSliceStartAfter(
					boundaries,
					boundary.relativePath,
					boundary.sliceStartLine,
				)
			: undefined;
		if (!sourceAwareDocument) {
			return {
				ok: true as const,
				sourceLayer: singleFileHeadingSlice(
					lineTable,
					headingLine,
					metadataStartLine,
					next,
				),
			};
		}
		return recoverSourceAwareSectionSourceLayer(
			sourceAwareDocument,
			headingLine,
			metadataStartLine,
			titleSpan,
			next,
		);
	};

	const authoredSpans = (spans: HeadingSpans): HeadingSpans =>
		sourceAwareDocument
			? (definedObject({
					headingSpan:
						spans.headingSpan &&
						recoverSourceAwareHeadingSpan(
							sourceAwareDocument,
							spans.headingSpan,
						),
					titleSpan: recoverSourceAwareTitleSpan(
						sourceAwareDocument,
						spans.titleSpan,
					),
				}) as HeadingSpans)
			: spans;

	for (const surface of blockSurfaces) {
		if (surface.context !== "section") {
			continue;
		}
		if (hasDiagnosticPolicyAncestor(surface)) {
			continue;
		}
		const interval = intervalByBlock.get(surface.block);
		if (!interval) {
			continue;
		}
		const sourceLine = surface.sourceLine;
		if (sourceLine === undefined) {
			continue;
		}
		const slice = sliceOf(
			sourceLine,
			interval.span.startLine,
			interval.titleSpan,
		);
		if (!slice.ok) {
			toolDiagnostics.push(slice.diagnostic);
		}
		const sourceLayer = slice.ok
			? slice.sourceLayer
			: definedObject({
					line: surface.sourceLine,
					span: interval.span,
					sourceSpan: interval.sourceSpan,
					raw: `${sourceLines(
						lineTable,
						interval.span.startLine,
						interval.span.endLine,
					).join("\n")}\n`,
				});
		const sectionLine = sourceLayer.line ?? sourceLine;
		const sectionSpan = sourceLayer.span ?? interval.span;
		const { headingSpan, titleSpan } = slice.ok
			? authoredSpans(interval)
			: interval;
		const metadata = interval.metadata;
		const ids = metadata.flatMap((entry) => entry.ids);
		const officialId = surface.id;
		const idOrigin = !officialId
			? "unknown"
			: surface.block.idGenerated
				? "asciidoctor-generated"
				: "source";
		const section = definedObject({
			kind: "section",
			level: surface.level ?? 1,
			ids: ids.length > 0 ? ids : officialId ? [officialId] : [],
			// headline 是作者写下的标题文字（06 号书第 2 章 Headline），转换后的标题留在官方层（asciidoctor.reftext）。
			title: surface.block.rawTitle ?? surface.title ?? "",
			line: sectionLine,
			span: sectionSpan,
			headingSpan,
			titleSpan,
			idOrigin,
			metadata: metadata.map((entry) => entry.node),
			source: sourceLayer,
			asciidoctor: definedObject({
				context: surface.context,
				nodeName: surface.nodeName,
				resolvedId: officialId,
				resolvedType: "section" as TargetType,
				reftext: surface.title,
			}),
			children: [],
		}) as SectionNode;
		sections.push(section);
		sectionByBlock.set(surface.block, section);
		if (section.title.includes("{")) {
			headlineExpansions.push({ owner: surface.block, section });
		}
	}

	const title =
		titleHeadingSpan === undefined
			? undefined
			: sliceOf(
					titleHeadingSpan.startLine,
					titleMetadataStartLine ?? titleHeadingSpan.startLine,
					spanForLineText(lineTable, titleHeadingSpan.startLine, 1),
				);
	if (title && !title.ok) {
		toolDiagnostics.push(title.diagnostic);
	}
	return {
		sections,
		sectionByBlock,
		headlineExpansions,
		titleSource: title?.ok ? title.sourceLayer : undefined,
		titleSpans:
			title?.ok && titleHeadingSpan
				? authoredSpans(
						definedObject({
							headingSpan: titleHeadingSpan,
							titleSpan: titleTextSpan(lineTable, titleHeadingSpan),
						}) as HeadingSpans,
					)
				: {},
	};
}

// 逻辑行在源文里的出处：book-entry 经 line origin 回源；单文件的逻辑行就是源行，整份是一个文件。
type OriginOf = (
	logicalLine: number,
) => { readonly relativePath: string; readonly sourceLine: number } | undefined;

function originOfLines(
	sourceAwareDocument: SourceAwareLogicalDocument | undefined,
): OriginOf {
	return sourceAwareDocument
		? (line) => sourceAwareOriginForLine(sourceAwareDocument, line)
		: (line) => ({ relativePath: "", sourceLine: line });
}

// 标题切片的起点（06 号书第 3 章）：metadata 与标题在同一个文件里时从 metadata 起，否则从标题行起。
function headingSliceBoundary(
	originOf: OriginOf,
	logicalHeadingLine: number,
	logicalMetadataStartLine: number,
): OriginHeadingBoundary | undefined {
	const headingOrigin = originOf(logicalHeadingLine);
	if (!headingOrigin) {
		return undefined;
	}
	const metadataOrigin = originOf(logicalMetadataStartLine) ?? headingOrigin;
	return {
		relativePath: headingOrigin.relativePath,
		headingLine: headingOrigin.sourceLine,
		sliceStartLine:
			metadataOrigin.relativePath === headingOrigin.relativePath
				? metadataOrigin.sourceLine
				: headingOrigin.sourceLine,
	};
}

function buildOriginHeadingBoundaryIndex(
	blockSurfaces: readonly OfficialBlockSurface[],
	intervalByBlock: WeakMap<AsciidoctorBlock, SourceInterval>,
	originOf: OriginOf,
): OriginHeadingBoundaryIndex {
	const grouped = new Map<string, OriginHeadingBoundary[]>();
	for (const surface of blockSurfaces) {
		if (surface.context !== "section" || hasDiagnosticPolicyAncestor(surface)) {
			continue;
		}
		const interval = intervalByBlock.get(surface.block);
		const boundary =
			surface.sourceLine === undefined || !interval
				? undefined
				: headingSliceBoundary(
						originOf,
						surface.sourceLine,
						interval.span.startLine,
					);
		if (!boundary) {
			continue;
		}
		const bucket = grouped.get(boundary.relativePath) ?? [];
		bucket.push(boundary);
		grouped.set(boundary.relativePath, bucket);
	}
	return new Map(
		[...grouped.entries()].map(([relativePath, boundaries]) => [
			relativePath,
			boundaries.toSorted(
				(left, right) =>
					left.sliceStartLine - right.sliceStartLine ||
					left.headingLine - right.headingLine,
			),
		]),
	);
}

// 同一个文件里，起点在 line 之后的第一个标题切片的起点。
function nextSliceStartAfter(
	index: OriginHeadingBoundaryIndex,
	relativePath: string,
	line: number,
): number | undefined {
	return index
		.get(relativePath)
		?.find((candidate) => candidate.sliceStartLine > line)?.sliceStartLine;
}

// 单文件的标题切片：逻辑行就是源行。
function singleFileHeadingSlice(
	lineTable: LineTable,
	headingLine: number,
	startLine: number,
	nextSliceStart: number | undefined,
): SourceLayer {
	const endLine = Math.max(
		startLine,
		nextSliceStart !== undefined
			? nextSliceStart - 1
			: finalAuthoredLine(lineTable),
	);
	const span = { startLine, endLine };
	return {
		line: headingLine,
		span,
		...definedSourceSpan(sourceSpanFromLineSpan(lineTable, span)),
		raw: `${sourceLines(lineTable, startLine, endLine).join("\n")}\n`,
	};
}

function sourceAwareOriginForLine(
	document: SourceAwareLogicalDocument,
	logicalLine: number,
):
	| {
			readonly relativePath: string;
			readonly sourceLine: number;
	  }
	| undefined {
	const record = document.lines[logicalLine - 1];
	if (!record || !("origin" in record)) {
		return undefined;
	}
	return record.origin;
}

function hasDiagnosticPolicyAncestor(surface: OfficialBlockSurface): boolean {
	let current = surface.parent;
	while (current) {
		if (officialBlockPolicy(current.block) === "diagnostic") {
			return true;
		}
		current = current.parent;
	}
	return false;
}

function mapSectionScope(
	blockSurfaces: readonly OfficialBlockSurface[],
	sectionByBlock: WeakMap<AsciidoctorBlock, SectionNode>,
	intervalByBlock: WeakMap<AsciidoctorBlock, SourceInterval>,
): Map<number, SectionNode> {
	// section 的逻辑区间从标题到整棵子树结束；先序铺开，内层覆盖外层，每行得到最内层的 section。
	// 逻辑区间不受 include 影响：被引入文件没有自己的标题时，它的行仍落在引入它的 section 里。
	const result = new Map<number, SectionNode>();
	for (const surface of blockSurfaces) {
		const section = sectionByBlock.get(surface.block);
		const span = intervalByBlock.get(surface.block)?.span;
		if (!section || !span) {
			continue;
		}
		for (let line = span.startLine; line <= span.endLine; line += 1) {
			result.set(line, section);
		}
	}
	return result;
}
