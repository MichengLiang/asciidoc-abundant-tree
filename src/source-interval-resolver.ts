import {
	type AsciidoctorBlock,
	isLiteralIncludeBlock,
} from "./asciidoctor-adapter";
import {
	type AttributeListReadings,
	type MetadataSurface,
	officialMetadata,
} from "./metadata-parser";
import type { LineSpan, SourceSpan, ToolDiagnostic } from "./model";
import { descriptionListItemsFromBlock } from "./official-block-utils";
import type { OfficialBlockSurface } from "./official-block-walker";
import {
	type DescriptionText,
	descriptionText,
	listItemTextEndLine,
} from "./official-paragraph";
import {
	borrowsChildSourceLocation,
	isMarkdownQuote,
	markdownQuoteDepth,
	takesParentSourceLocation,
} from "./official-source-location";
import type { LineTable } from "./source-lines";
import {
	isLineComment,
	lineText,
	quotedLineTable,
	sourceSpanFromLineSpan,
	spanForLineText,
} from "./source-lines";

export type SourceInterval = {
	blockStartLine: number;
	metadata: MetadataSurface[];
	metadataSpan?: LineSpan;
	contentSpan?: LineSpan;
	// 带列的内容范围：描述的文字从分隔符之后或文字的第一个字符起（09 号书「描述的文字」）。
	contentSourceSpan?: SourceSpan;
	// 范围里官方读掉、不是文字的行：描述的术语行与并进的段落之间的 metadata。扫描跳过它们。
	discardedSpan?: LineSpan;
	span: LineSpan;
	sourceSpan?: SourceSpan;
	headingSpan?: LineSpan;
	titleSpan?: SourceSpan;
	diagnostics: ToolDiagnostic[];
	// 内容里的行注释（行首 `//`、不是 `///`）是文字。官方按段落读文字时跳过它们（parser.js 1064、1517 行）；
	// 按分隔符读进的内容不跳过（1523 行），分隔的 verse 块里的 `//` 行是内容；描述的续行按普通方式读、又是缩进的
	// 段落时也不跳过（1039-1044 行）。复合块的内容再读成块，替换列表是空的，扫描器只扫它的子块，用不到这个标记。
	// 09 号书「Inline 扫描边界」与「描述的文字」。
	readsLineComments?: true;
};

export function resolveSourceInterval(
	surface: OfficialBlockSurface,
	sourceTable: LineTable,
	attributeLists: AttributeListReadings,
): SourceInterval | undefined {
	if (surface.sourceLine === undefined) {
		return undefined;
	}

	// 结构按官方读到的行判断：套在 markdown 引语里的块，官方读到的是去掉前缀的行（09 号书「段落写法的引语」）。
	// span、列号与诊断位置取源行；递归解析别的块时传源行表，它们各按自己的深度取视图。引语里的块属性行
	// 也按视图读，记下的是官方读到的那一行。
	const lineTable = quotedLineTable(
		sourceTable,
		markdownQuoteDepth(surface.block),
	);
	const blockStartLine = surface.sourceLine;
	const metadata = metadataForSurface(surface, lineTable, attributeLists);
	const startLine = metadata.at(0)?.line ?? blockStartLine;
	const diagnostics: ToolDiagnostic[] = [];
	const delimitedContext =
		isDelimitedContext(surface.context) &&
		!isLiteralIncludeBlock(surface.block);
	const description = isDescription(surface)
		? descriptionTextOf(surface, lineTable)
		: undefined;
	// 合成的容器借的是第一个子块的锚点行，那一行可能是列表项或分隔符：它没有自己的分隔符，也不必核对第一行源文。
	const synthesized = borrowsChildSourceLocation(surface.block);
	const delimited = delimitedContext
		? resolveDelimitedBlockSpan(lineTable, blockStartLine, surface)
		: undefined;
	const undelimited =
		delimitedContext && delimited === undefined && !synthesized
			? resolveUndelimitedBlockSpan(lineTable, blockStartLine, surface)
			: undefined;
	const sourceContentSpan = sourceContentSpanForContext(
		surface,
		blockStartLine,
	);
	const nextSiblingStart = nextSiblingStartLine(
		surface,
		lineTable,
		attributeLists,
	);
	// 结束行取官方读进的最后一行内容行（出处补丁）。列表项、节与官方合成的块没有它：列表项与节到下一个兄弟块之前，
	// 合成的容器装着部标题之后、第一节之前的全部内容；不能向子块要——没有结束线索的子块（如列表项）会反过来向父块要，
	// 互相递归。
	const endLine =
		surface.sourceEndLine ??
		(nextSiblingStart !== undefined ? nextSiblingStart - 1 : undefined) ??
		parentEndLine(surface, sourceTable, attributeLists) ??
		lineTable.lines.length;
	const span = normalizeLineSpan({
		startLine,
		endLine: Math.max(startLine, endLine),
	});
	const metadataSpan =
		metadata.length > 0
			? { startLine, endLine: blockStartLine - 1 }
			: undefined;

	if (
		delimitedContext &&
		delimited === undefined &&
		undelimited === undefined &&
		!synthesized &&
		blockStartLine <= lineTable.lines.length
	) {
		diagnostics.push({
			level: "warning",
			code: "source-interval.delimiter-not-found",
			message: `Could not locate ${surface.context} block delimiter from official source line ${blockStartLine}.`,
			source: spanForLineText(sourceTable, blockStartLine, 1),
		});
	}

	const contentSpan =
		delimited?.contentSpan ??
		undelimited?.contentSpan ??
		sourceContentSpan ??
		description?.span ??
		contentSpanForContext(surface, span);
	const sourceSpan = sourceSpanFromLineSpan(sourceTable, span);
	const headingSpan =
		surface.context === "section"
			? headingLineSpan(surface.block, blockStartLine)
			: undefined;
	const titleSpan = headingSpan && titleTextSpan(sourceTable, headingSpan);
	const contentSourceSpan = description
		? descriptionSourceSpan(description, sourceTable, lineTable)
		: undefined;
	const readsLineComments =
		delimited !== undefined || description?.readsLineComments === true;
	return {
		blockStartLine,
		metadata,
		span,
		diagnostics,
		...(metadataSpan ? { metadataSpan } : {}),
		...(contentSpan ? { contentSpan } : {}),
		...(contentSourceSpan ? { contentSourceSpan } : {}),
		...(description?.discardedSpan
			? { discardedSpan: description.discardedSpan }
			: {}),
		...(sourceSpan ? { sourceSpan } : {}),
		...(headingSpan ? { headingSpan } : {}),
		...(titleSpan ? { titleSpan } : {}),
		...(readsLineComments ? { readsLineComments: true as const } : {}),
	};
}

// 描述是描述列表条目里跟在术语后面的那个 list_item（术语与描述在官方 AST 里都是 list_item）。
function isDescription(surface: OfficialBlockSurface): boolean {
	const list = surface.parent;
	return (
		list?.context === "dlist" &&
		descriptionListItemsFromBlock(list.block).some(
			(item) => item.description === surface.block,
		)
	);
}

// childBlocksOf 把条目排成术语在前、描述在后，描述前面的兄弟就是它所属的最后一个术语。
// 紧挨着的那一行上有描述的子块，那一块就不是并进文字的段落（09 号书「描述的文字」）。
function descriptionTextOf(
	surface: OfficialBlockSurface,
	lineTable: LineTable,
): DescriptionText | undefined {
	const termLine =
		surface.parent?.children[surface.indexInParent - 1]?.sourceLine;
	if (termLine === undefined) {
		return undefined;
	}
	return descriptionText(lineTable, termLine, surface.block);
}

// 列号在官方读到的行上算出；markdown 引语里那一行去掉了前缀，加回前缀的长度才是源文的列。
function descriptionSourceSpan(
	description: DescriptionText,
	sourceTable: LineTable,
	lineTable: LineTable,
): SourceSpan {
	const { startLine, endLine } = description.span;
	const prefix =
		[...lineText(sourceTable, startLine)].length -
		[...lineText(lineTable, startLine)].length;
	return {
		start: { line: startLine, column: prefix + description.startColumn },
		end: {
			line: endLine,
			column: [...lineText(sourceTable, endLine)].length + 1,
		},
	};
}

function nextSiblingStartLine(
	surface: OfficialBlockSurface,
	lineTable: LineTable,
	attributeLists: AttributeListReadings,
): number | undefined {
	const siblings = surface.parent?.children ?? surface.siblings;
	const next = siblings?.[surface.indexInParent + 1];
	if (!next) {
		return undefined;
	}
	if (next.sourceLine === undefined) {
		return undefined;
	}
	const metadata = officialMetadata(lineTable, next.block, attributeLists);
	return metadata.at(0)?.line ?? next.sourceLine;
}

function metadataForSurface(
	surface: OfficialBlockSurface,
	lineTable: LineTable,
	attributeLists: AttributeListReadings,
): MetadataSurface[] {
	if (surface.context === "list_item") {
		return [];
	}
	if (takesParentSourceLocation(surface.block)) {
		return [];
	}
	return officialMetadata(lineTable, surface.block, attributeLists);
}

function parentEndLine(
	surface: OfficialBlockSurface,
	lineTable: LineTable,
	attributeLists: AttributeListReadings,
): number | undefined {
	const parent = surface.parent;
	if (!parent) {
		return lineTable.lines.length;
	}
	return resolveSourceInterval(parent, lineTable, attributeLists)?.span.endLine;
}

function resolveDelimitedBlockSpan(
	lineTable: LineTable,
	startLine: number,
	surface: OfficialBlockSurface,
): { span: LineSpan; contentSpan: LineSpan } | undefined {
	// 是不是分隔块、闭合分隔符是什么，取官方在锚点行上的认定（出处补丁的 sourceRange.terminator）。
	const terminator = surface.block.sourceRange?.terminator;
	const endLine = surface.sourceEndLine;
	if (!terminator || endLine === undefined) {
		return undefined;
	}
	// 结束行是官方读进的最后一行：闭合分隔符；没有闭合时官方读到文件末尾，最后一行是内容。
	const closed =
		endLine > startLine &&
		lineText(lineTable, endLine).trimEnd() === terminator;
	return {
		span: { startLine, endLine },
		contentSpan: {
			startLine: startLine + 1,
			endLine: Math.max(startLine + 1, closed ? endLine - 1 : endLine),
		},
	};
}

// 隐身段落、段落写法的引语与官方合成的开放块都不写分隔符（09 号书「隐身段落」「段落写法的引语」「官方合成的块」），
// 锚点行就是块的第一行源文。锚点行对不上第一行源文时不在这里认领：那是坐标漂移，交给 delimiter-not-found 报出来。
function resolveUndelimitedBlockSpan(
	lineTable: LineTable,
	startLine: number,
	surface: OfficialBlockSurface,
): { span: LineSpan; contentSpan: LineSpan } | undefined {
	const endLine = surface.sourceEndLine;
	if (endLine === undefined) {
		return undefined;
	}
	const anchorText = lineText(lineTable, startLine);
	// markdown 引语是按这一行认出来的，子块坐标也从这一行换算，锚点与官方块必然对得上，不再与子块的第一行比。
	if (isMarkdownQuote(surface.block)) {
		return markdownQuoteSpan(lineTable, startLine, endLine);
	}
	// 只比可见字符：官方会展开 verbatim 块里的 tab，indent 会改行首。
	const firstLine = firstSourceLine(surface);
	if (firstLine === undefined) {
		return undefined;
	}
	const official = withoutWhitespace(firstLine);
	if (withoutWhitespace(anchorText) === official) {
		const span = { startLine, endLine };
		return { span, contentSpan: span };
	}
	if (isAirQuote(surface, anchorText, official)) {
		// 出处行是官方读进段落的最后一行，取走以后不在内容里。
		const credit =
			endLine > startLine && /^-- /u.test(lineText(lineTable, endLine));
		return {
			span: { startLine, endLine },
			contentSpan: { startLine, endLine: credit ? endLine - 1 : endLine },
		};
	}
	return undefined;
}

// 空气引号（parser.js 1136-1164 行）：官方去掉首行开头与内容末行结尾的 `"`，所以官方的第一行是锚点行去掉开头的引号；
// 内容只有一行时，这一行也是末行，结尾的引号一并去掉。文字恰好以 `"` 开头的 [quote] 隐身段落，官方的第一行与锚点行
// 整行相同，已在上面认作隐身段落。
function isAirQuote(
	surface: OfficialBlockSurface,
	anchorText: string,
	officialFirstLine: string,
): boolean {
	if (
		surface.context !== "quote" ||
		surface.block.getContentModel?.() !== "simple" ||
		!anchorText.startsWith('"')
	) {
		return false;
	}
	const opened = anchorText.slice(1).trimEnd();
	const unquoted =
		surface.block.getSourceLines?.().length === 1 && opened.endsWith('"')
			? opened.slice(0, -1)
			: opened;
	return withoutWhitespace(unquoted) === officialFirstLine;
}

// markdown 引语（parser.js 1100-1135 行）是官方先读成一个段落、再认出来的，范围就是这个段落。段落最后一行去掉前缀后以
// `-- ` 开头时是出处，被取走；末尾只有 `>` 的行去掉前缀后是空行。这些行属于引语，不进内容区间。
function markdownQuoteSpan(
	lineTable: LineTable,
	startLine: number,
	endLine: number,
): { span: LineSpan; contentSpan: LineSpan } {
	let contentEnd =
		endLine > startLine &&
		/^(?:> )?-- /u.test(lineText(lineTable, endLine).trimEnd())
			? endLine - 1
			: endLine;
	while (contentEnd > startLine && isEmptyQuotedLine(lineTable, contentEnd)) {
		contentEnd -= 1;
	}
	return {
		span: { startLine, endLine },
		contentSpan: { startLine, endLine: contentEnd },
	};
}

// 只有 `>` 的行与官方跳过的行注释：去掉前缀以后不是内容。
function isEmptyQuotedLine(lineTable: LineTable, line: number): boolean {
	const text = lineText(lineTable, line).trimEnd();
	return text === ">" || isLineComment(text);
}

function withoutWhitespace(text: string): string {
	return text.replace(/\s+/gu, "");
}

// 官方把 [partintro] 段落的文本行交给了子段落，合成的开放块自己也没有文本行：第一行源文在第一个子块里。
function firstSourceLine(surface: OfficialBlockSurface): string | undefined {
	const own = surface.block.getSourceLines?.()[0];
	if (own !== undefined) {
		return own;
	}
	const firstChild = surface.children[0];
	return firstChild ? firstSourceLine(firstChild) : undefined;
}

function contentSpanForContext(
	surface: OfficialBlockSurface,
	span: LineSpan,
): LineSpan | undefined {
	if (surface.context === "paragraph") {
		return {
			startLine: surface.sourceLine ?? span.startLine,
			endLine: span.endLine,
		};
	}
	if (surface.context === "list_item") {
		// 条目的文字是标记行加紧挨着的续行：官方把续行读成段落，再并进条目的文字（parser.js 1979-2005 行，foldFirst），
		// 并进以后它不再是子块，没有坐标，只能照官方的读法从标记行往下数（09 号书「Inline 扫描边界」）。
		// 描述列表的术语与描述也是 list_item，读法不同：术语只占术语行；描述的文字在上面另算（descriptionText），
		// 走到这里的是没有文字的描述，只给官方坐标那一行。
		const line = surface.sourceLine ?? span.startLine;
		return {
			startLine: line,
			endLine:
				surface.parent?.context === "dlist"
					? line
					: listItemTextEndLine(surface.block, line),
		};
	}
	return undefined;
}

function sourceContentSpanForContext(
	surface: OfficialBlockSurface,
	startLine: number,
): LineSpan | undefined {
	if (surface.context !== "paragraph" && surface.context !== "admonition") {
		return undefined;
	}
	const endLine = surface.sourceEndLine;
	return endLine === undefined ? undefined : { startLine, endLine };
}

// 标题自己占的行（09 号书第 5 章）：读到哪一行由官方说（出处补丁的 sourceRange.headingEnd）。owner 是节或文档头。
export function headingLineSpan(
	owner: AsciidoctorBlock,
	headingLine: number,
): LineSpan {
	return {
		startLine: headingLine,
		endLine: owner.sourceRange?.headingEnd?.line ?? headingLine,
	};
}

// 标题文字到标题第一行的末尾。占两行的，第一行全是文字；占一行的，文字在记号与空白之后。
export function titleTextSpan(
	lineTable: LineTable,
	headingSpan: LineSpan,
): SourceSpan | undefined {
	const { startLine, endLine } = headingSpan;
	const marker =
		endLine > startLine
			? ""
			: /^[=#]+\s+/u.exec(lineText(lineTable, startLine))?.[0];
	// 占一行却没有记号：官方的坐标没有落在标题上，不猜文字在哪里。
	return marker === undefined
		? undefined
		: spanForLineText(lineTable, startLine, marker.length + 1);
}

function isDelimitedContext(context: string | undefined): boolean {
	return [
		"example",
		"listing",
		"literal",
		"open",
		"pass",
		"quote",
		"sidebar",
		"stem",
		"table",
		"verse",
	].includes(context ?? "");
}

function normalizeLineSpan(span: LineSpan): LineSpan {
	return {
		startLine: span.startLine,
		endLine: Math.min(span.endLine, Number.MAX_SAFE_INTEGER),
	};
}
