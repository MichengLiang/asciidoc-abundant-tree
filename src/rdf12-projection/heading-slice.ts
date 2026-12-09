import type {
	AbundantDocument,
	LineSpan,
	MetadataNode,
	SectionNode,
	SourceLayer,
} from "../model";

export type HeadingSlice = {
	readonly span: LineSpan;
	readonly headingLine: number;
	readonly metadataSpan?: LineSpan;
	readonly contentSpan?: LineSpan;
	// 源文件切片原文；节点只知道标题行、没有切片时没有。
	readonly raw?: string;
};

// 标题切片由解析器算好，就是节与文档标题的 source（09 号书第 5 章、06 号书第 3 章），两种模式含义相同；投影只读它，
// 分出 metadata 与内容的行范围，不回头读源文，也不拼装 raw。节点只知道标题行、没有切片时（不是解析器交出的文档），
// 切片取节点的 span（没有时只含标题行）、没有 raw：标题与它的结构照常投影，raw 宁缺不造（09 号书第 6 章）。
export function resolveHeadingSlice(
	node: SectionNode,
): HeadingSlice | undefined {
	return sliceFromSource(
		node.source,
		node.line ?? node.titleSpan?.start.line,
		node.metadata,
		node.span,
	);
}

export function resolveDocumentTitleHeadingSlice(
	document: AbundantDocument,
): HeadingSlice | undefined {
	const source = document.title?.source;
	return sliceFromSource(
		source,
		source?.line,
		document.title?.metadata,
		undefined,
	);
}

function sliceFromSource(
	source: SourceLayer | undefined,
	headingLine: number | undefined,
	metadata: readonly MetadataNode[] | undefined,
	// 节点自己的 span：解析器交出的节，它就是切片的行范围。
	nodeSpan: LineSpan | undefined,
): HeadingSlice | undefined {
	if (headingLine === undefined) {
		return undefined;
	}
	const span = source?.span;
	const raw = source?.raw;
	if (!source || span === undefined || raw === undefined) {
		return {
			span: nodeSpan ?? { startLine: headingLine, endLine: headingLine },
			headingLine,
		};
	}
	const metadataSpan = metadataLineSpan(source, span, headingLine, metadata);
	const contentSpan = contentLineSpan(raw, span, headingLine);
	return {
		span,
		headingLine,
		raw,
		...(metadataSpan !== undefined ? { metadataSpan } : {}),
		...(contentSpan !== undefined ? { contentSpan } : {}),
	};
}

// metadata 结束行是最后一个 metadata 所在的行，不是标题的前一行：两者之间可以隔着空行。只算与标题同一个文件、落在
// 切片里的 metadata（book-entry 下 metadata 可能写在引入它的文件里，那时切片从标题行起）。
function metadataLineSpan(
	source: SourceLayer,
	span: LineSpan,
	headingLine: number,
	metadata: readonly MetadataNode[] | undefined,
): LineSpan | undefined {
	const lines = (metadata ?? [])
		.filter((item) => item.source?.relativePath === source.relativePath)
		.map((item) => item.source?.line)
		.filter(
			(line): line is number =>
				line !== undefined && line >= span.startLine && line < headingLine,
		);
	return lines.length === 0
		? undefined
		: { startLine: Math.min(...lines), endLine: Math.max(...lines) };
}

// 内容范围：切片里标题行之后的第一个到最后一个非空行。
function contentLineSpan(
	raw: string,
	span: LineSpan,
	headingLine: number,
): LineSpan | undefined {
	const contentLines = raw
		.split(/\r?\n/u)
		.slice(0, span.endLine - span.startLine + 1)
		.map((text, index) => ({ line: span.startLine + index, text }))
		.filter((line) => line.line > headingLine && line.text.trim().length > 0);
	const first = contentLines[0];
	const last = contentLines.at(-1);
	return first && last
		? { startLine: first.line, endLine: last.line }
		: undefined;
}
