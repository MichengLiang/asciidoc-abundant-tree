import { type AbstractBlock, Cursor } from "@asciidoctor/core";
import type { AsciidoctorBlock, LiteralLoad } from "./asciidoctor-adapter";
import { includeDirectivePattern } from "./book-entry/reader-directive-patterns";
import type { AttributeListReadings } from "./metadata-parser";
import { officialMetadata, writtenId } from "./metadata-parser";
import {
	type AbundantDocument,
	type AbundantNode,
	type AsciidoctorLayer,
	type DirectiveNode,
	type IncludeAttributes,
	literalDirectiveNames,
	type MetadataNode,
	type SectionNode,
	type SourceLayer,
	type TitleNode,
} from "./model";
import { definedObject } from "./object-utils";
import {
	asciidocCellDocuments,
	childBlocksOf,
	documentTitleLine,
} from "./official-block-utils";
import { walkOfficialBlocks } from "./official-block-walker";
import {
	type LineTable,
	lineText,
	sourceSpanForRange,
	spanForLineText,
} from "./source-lines";
import { addressOf } from "./xref-recognition";

// literal mode 的收尾（09 号书第 13 章「交出什么」）：交出的字只取自补丁记下的 metadata 原行、官方的原始标题与源文本。
// 结构仍是官方读出的；官方求过值的字（替换过的标题与属性值、生成的 ID、xref 的 refid 与 href）不交出。
export function finishLiteralReading(
	document: AbundantDocument,
	input: {
		readonly officialDocument: AsciidoctorBlock;
		readonly lineTable: LineTable;
		readonly attributeLists: AttributeListReadings;
		readonly literal: LiteralLoad;
		readonly titleSource: SourceLayer | undefined;
		readonly directives: LiteralDirectives;
	},
): AbundantDocument {
	const readMetadata = (node: MetadataNode) =>
		literalMetadata(node, input.attributeLists);
	forEachNode(document.children, (node) => {
		if (node.kind === "metadata") {
			readMetadata(node);
		}
		if ("metadata" in node && Array.isArray(node.metadata)) {
			node.metadata.forEach(readMetadata);
		}
	});

	const title = literalTitle(input, readMetadata);
	const renamed = new Map<string, string | undefined>();
	forEachNode(document.children, (node) => {
		if (node.kind === "section") {
			literalSection(node, input.lineTable, document, renamed);
		}
		if (node.kind === "discreteHeading") {
			node.ids = headingIds(
				node.metadata,
				lineText(input.lineTable, node.line),
			);
		}
	});

	const written = writtenIds(input, document);
	const targets = document.targets.filter(
		(target) =>
			target.idOrigin !== "asciidoctor-generated" && written.has(target.id),
	);
	for (const xref of document.xrefOccurrences) {
		delete xref.selector;
		delete xref.document;
		Object.assign(
			xref,
			addressOf(xref.target, {
				path: xref.asciidoctor?.path,
				refid: xref.asciidoctor?.refid,
			}),
		);
	}

	const literalDocument: AbundantDocument = {
		...document,
		...(title ? { title } : {}),
		targets,
		toolDiagnostics: [
			...document.toolDiagnostics,
			...input.literal.logMessages().map(
				(message) =>
					definedObject({
						level: logLevel(message.severity),
						code: "asciidoctor.log",
						message: message.text,
						source:
							message.line === undefined
								? undefined
								: spanForLineText(input.lineTable, message.line, 1),
					}) as AbundantDocument["toolDiagnostics"][number],
			),
		],
		directives: input.directives.nodes,
	};
	if (!title) {
		delete literalDocument.title;
	}
	const relabel = (node: { containingSectionId?: string }) => {
		const id = node.containingSectionId;
		if (id === undefined || !renamed.has(id)) {
			return;
		}
		const next = renamed.get(id);
		if (next === undefined) {
			delete node.containingSectionId;
		} else {
			node.containingSectionId = next;
		}
	};
	for (const node of [
		...literalDocument.targets,
		...literalDocument.xrefOccurrences,
		...literalDocument.anchorOccurrences,
		...literalDocument.headingInlineMetadataOccurrences,
	]) {
		relabel(node);
		reduceLayer(node);
	}
	if (literalDocument.title) {
		reduceLayer(literalDocument.title);
	}
	forEachNode(literalDocument.children, reduceLayer);
	return literalDocument;
}

// literal mode 拿走了条件指令行，官方的游标因此会多出行号，两处各管一段：出处补丁在预处理读取器退回行时把行号对回
// 栈顶那一行的出处（节、日志与顶层的块靠它）；复合块、表格的内容交给新建的子读取器，它从块的起点逐行累加，不知道
// 其间拿走过指令行（实测：`====` 里 `ifdef::y[]` 下面的段落报在 `ifdef` 那一行）。块读进的第一行由出处补丁按行记下
// （sourceRange.start），是源文里的行号：这里有它的块，坐标都取它。在官方坐标的补正（completeOfficialSourceLocations）
// 之后做：sourceRange 本来就是源行，不经那几处换算。
export function alignLiteralSourceLocations(
	officialDocument: AsciidoctorBlock,
): void {
	const visit = (block: AsciidoctorBlock) => {
		const line = block.sourceRange?.start?.line;
		const location = block.getSourceLocation?.();
		if (line !== undefined && location && location.getLineNumber?.() !== line) {
			(block as unknown as AbstractBlock).sourceLocation = new Cursor(
				location.getFile?.(),
				location.getDirectory?.(),
				location.getPath?.(),
				line,
			) as unknown as AbstractBlock["sourceLocation"];
		}
		for (const child of childBlocksOf(block)) visit(child);
		for (const cell of asciidocCellDocuments(block)) {
			for (const child of childBlocksOf(cell)) visit(child);
		}
	};
	for (const block of childBlocksOf(officialDocument)) visit(block);
}

// 官方层只留结构事实：context 与 nodeName；两样都没有时不留这一层。
function structuralLayer(
	layer: AsciidoctorLayer | undefined,
): AsciidoctorLayer | undefined {
	const kept = definedObject({
		context: layer?.context,
		nodeName: layer?.nodeName,
	}) as AsciidoctorLayer;
	return Object.keys(kept).length > 0 ? kept : undefined;
}

function reduceLayer(node: { asciidoctor?: AsciidoctorLayer }): void {
	const layer = structuralLayer(node.asciidoctor);
	if (layer) node.asciidoctor = layer;
	else delete node.asciidoctor;
}

// 文档标题：官方读文档头时留下的原始标题；没有标题行时（标题来自 doctitle 属性或第一节）不交标题。
function literalTitle(
	input: {
		readonly officialDocument: AsciidoctorBlock;
		readonly lineTable: LineTable;
		readonly attributeLists: AttributeListReadings;
		readonly titleSource: SourceLayer | undefined;
	},
	readMetadata: (node: MetadataNode) => void,
): TitleNode | undefined {
	const line = documentTitleLine(input.officialDocument);
	const header = input.officialDocument.getHeader?.();
	const raw = header?.rawTitle;
	if (line === undefined || !header || raw === undefined || raw === null) {
		return undefined;
	}
	const metadata = officialMetadata(
		input.lineTable,
		header,
		input.attributeLists,
	).map((surface) => surface.node);
	metadata.forEach(readMetadata);
	// 文档标题末尾的 [[id]] 官方总是摘下；metadata 里写了 ID 时文档的 ID 取后者，末尾的那个就不是任何东西的 ID
	// （parser.js parseDocumentHeader）。
	const written = metadataId(metadata);
	const anchor = sectionAnchorId(lineText(input.lineTable, line));
	const ids =
		written !== undefined ? [written] : anchor !== undefined ? [anchor] : [];
	return definedObject({
		kind: "title",
		text: stripSectionAnchor(raw),
		line,
		ids,
		metadata: metadata.length > 0 ? metadata : undefined,
		source: input.titleSource,
		asciidoctor: definedObject({
			context: input.officialDocument.getContext?.(),
			nodeName: input.officialDocument.getNodeName?.(),
		}) as AsciidoctorLayer,
	}) as TitleNode;
}

// 节标题末尾、前面隔着空格的 [[id]]，照 Asciidoctor.js 4.4.0 的 InlineSectionAnchorRx（rx.js 283 行）。官方只在节的
// metadata 里没有 ID 时把它从标题摘下当作节的 ID（parser.js parseSectionTitle）；作者两样都写时，它留在标题里。
const sectionAnchorPattern =
	/ (\\)?\[\[([\p{Alphabetic}_:][\p{Alphabetic}\p{N}\p{Pc}\-:.]*)(?:, *(.+?))?\]\]$/u;

// 官方在标题组上认末尾的锚点，不在整行上认：对称写法 `== 甲 [[b]] ==` 的标题组是 `甲 [[b]]`（ExtAtxSectionTitleRx，
// rx.js 268 行；markdown 的 `#` 写法默认开着）。两行式标题的第一行就是标题组。
const atxTitlePattern = /^(=={0,5}|##{0,5})[ \t]+(.+?)(?:[ \t]+\1)?$/u;

export function stripSectionAnchor(title: string): string {
	const match = sectionAnchorPattern.exec(title);
	return match && !match[1] ? title.slice(0, match.index) : title;
}

function sectionAnchorId(line: string): string | undefined {
	const trimmed = line.trimEnd();
	const title = atxTitlePattern.exec(trimmed)?.[2] ?? trimmed;
	const match = sectionAnchorPattern.exec(title);
	return match && !match[1] ? match[2] : undefined;
}

// 节的 ID 是 Asciidoctor 认下的、作者写下的 ID（09 号书第 13 章）：metadata 里最后写下的那个 ID（官方读 metadata 时
// 后写的 id 盖掉先写的，[[a]] 再 [#c] 只有 c 是），加上标题末尾的 [[id]]（metadata 里没有 ID 时官方把它摘下作节的 ID，
// 有 ID 时它留在标题里成为行内锚点，两样都是）。官方生成的 ID 不是写下的字，不交出，idOrigin 照旧标着。
export function headingIds(
	metadata: readonly MetadataNode[] | undefined,
	titleLine: string | undefined,
): string[] {
	const written = metadataId(metadata);
	const anchor =
		titleLine === undefined ? undefined : sectionAnchorId(titleLine);
	return [
		...new Set([
			...(written === undefined ? [] : [written]),
			...(anchor === undefined ? [] : [anchor]),
		]),
	];
}

// 官方认下的 metadata ID：按行读，后写的盖掉先写的。
function metadataId(
	metadata: readonly MetadataNode[] | undefined,
): string | undefined {
	return writtenId((metadata ?? []).map((node) => node.ids));
}

function literalSection(
	section: SectionNode,
	lineTable: LineTable,
	document: AbundantDocument,
	renamed: Map<string, string | undefined>,
): void {
	const before = section.ids[0];
	const officialId = section.asciidoctor?.resolvedId;
	section.ids = headingIds(
		section.metadata,
		section.line === undefined ? undefined : lineText(lineTable, section.line),
	);
	section.title = stripSectionAnchor(section.title);
	if (before !== undefined) {
		renamed.set(before, section.ids[0]);
	}
	const target = document.targets.find(
		(candidate) =>
			candidate.targetType === "section" && candidate.id === officialId,
	);
	if (target) {
		target.title = section.title;
	}
}

// 补丁记下的指令，在投影之前拆一次：投影器据它把名为 include 的块宏读成的块建成 include 节点，收尾交出全部。
export type LiteralDirectives = {
	// 按行号排。
	readonly nodes: DirectiveNode[];
	// include 指令按行号，带方括号里的原文。
	readonly includes: ReadonlyMap<
		number,
		{ readonly node: DirectiveNode; readonly attrlist: string }
	>;
};

// include 方括号里的原文交给官方的 parseAttributes，不开替换（与块的 attrlist 同一个做法，09 号书第 8 章）；同一段
// 原文只读一次。指令的原文是补丁记下的那一截：单行的条件指令里，include 是方括号里的文字，坐标落在行中间。
export async function readLiteralDirectives(
	literal: LiteralLoad,
	lineTable: LineTable,
	read: (text: string) => Promise<Record<string, unknown>>,
): Promise<LiteralDirectives> {
	const readings = new Map<string, IncludeAttributes>([["", {}]]);
	const nodes: DirectiveNode[] = [];
	const includes = new Map<
		number,
		{ readonly node: DirectiveNode; readonly attrlist: string }
	>();
	for (const directive of literal.directives) {
		const name = literalDirectiveNames.find(
			(known) => known === directive.kind,
		);
		if (name === undefined) {
			continue;
		}
		const index = Math.max(
			lineText(lineTable, directive.line).indexOf(directive.text),
			0,
		);
		const node: DirectiveNode = {
			kind: "directive",
			name,
			line: directive.line,
			raw: directive.text,
			sourceSpan: sourceSpanForRange(
				lineTable,
				directive.line,
				index,
				directive.text,
			),
		};
		const groups =
			name === "include"
				? includeDirectivePattern.exec(directive.text)?.groups
				: undefined;
		if (groups) {
			const attrlist = groups.attrlist ?? "";
			let attributes = readings.get(attrlist);
			if (attributes === undefined) {
				attributes = {};
				for (const [key, value] of Object.entries(await read(attrlist))) {
					if (typeof value === "string" || value === null) {
						attributes[key] = value;
					}
				}
				readings.set(attrlist, attributes);
			}
			node.target = groups.target ?? "";
			node.attributes = { ...attributes };
			includes.set(directive.line, { node, attrlist });
		}
		nodes.push(node);
	}
	nodes.sort((left, right) => left.line - right.line);
	return { nodes, includes };
}

// 作者写下的 ID：官方读掉的每一行 metadata 里的、节标题末尾的与行内锚点的。目标只留 ID 是其中之一的：
// 属性替换过的、官方生成的 ID 不是写下的字。
function writtenIds(
	input: {
		readonly officialDocument: AsciidoctorBlock;
		readonly lineTable: LineTable;
		readonly attributeLists: AttributeListReadings;
	},
	document: AbundantDocument,
): Set<string> {
	const ids = new Set<string>();
	for (const surface of walkOfficialBlocks(input.officialDocument)) {
		for (const { node } of officialMetadata(
			input.lineTable,
			surface.block,
			input.attributeLists,
		)) {
			literalMetadata(node, input.attributeLists);
			for (const id of node.ids ?? []) ids.add(id);
		}
	}
	forEachNode(document.children, (node) => {
		if (node.kind === "section" || node.kind === "discreteHeading") {
			for (const id of node.ids) ids.add(id);
		}
	});
	for (const anchor of document.anchorOccurrences) {
		for (const id of anchor.ids) ids.add(id);
	}
	return ids;
}

// attrlist 照官方拆：命名属性取官方的 parseAttributes（不替换），第一个位置属性照官方的简写读法拆出 style、id、role
// 与 option（parser.js parseStyleAttribute）。`%名字` 与 options=、opts= 里的名字是 options；官方把后者读成
// `名字-option`，那不是作者写下的名字，不留在 attributes 里。
function literalMetadata(
	node: MetadataNode,
	attributeLists: AttributeListReadings,
): void {
	if (node.metadataKind !== "attrlist" && node.metadataKind !== "id") {
		return;
	}
	const inner = /^\[([^\]]+)\]$/u.exec(node.raw)?.[1];
	const official = inner === undefined ? undefined : attributeLists.get(inner);
	if (official === undefined) {
		return;
	}
	const ids: string[] = [];
	const roles: string[] = [];
	const options: string[] = [];
	const attributes: Record<string, string | number | boolean> = {};
	let style: string | undefined;
	for (const [key, value] of Object.entries(official)) {
		if (typeof value !== "string" || /^\d+$/u.test(key)) {
			continue;
		}
		if (key.endsWith("-option")) {
			options.push(key.slice(0, -"-option".length));
			continue;
		}
		attributes[key] = value;
	}
	if (typeof attributes.id === "string") ids.push(attributes.id);
	if (typeof attributes.role === "string") {
		roles.push(...attributes.role.split(" ").filter(Boolean));
	}
	if (typeof attributes.style === "string") style = attributes.style;
	const first = official["1"];
	if (typeof first === "string") {
		const shorthand = parseStyleShorthand(first);
		style = shorthand.style ?? style;
		// 官方先拆命名属性、再拆简写，简写的 #id 盖掉 id=。
		if (shorthand.ids.length > 0) ids.splice(0, ids.length);
		ids.unshift(...shorthand.ids);
		// 简写的 role 接在 role= 后面（官方的 role 是 `role= 的值 简写的值`）；简写的 option 是另设的 `名字-option` 键，
		// 排在命名的后面，已有的不挪位置（parser.js parseStyleAttribute）。
		roles.push(...shorthand.roles);
		options.push(
			...shorthand.options.filter((option) => !options.includes(option)),
		);
	}
	node.ids = ids;
	node.roles = roles;
	node.attributes = attributes;
	if (style === undefined) delete node.style;
	else node.style = style;
	if (options.length === 0) delete node.options;
	else node.options = options;
}

// 照 Asciidoctor.js 4.4.0 Parser.parseStyleAttribute（parser.js）：带空格的不拆；按 . # % 切出 role、id、option，
// 第一段是 style；空的一段官方只报 warning、不收。Parser 不在公开导出里，所以照抄这几行。
function parseStyleShorthand(raw: string): {
	style?: string;
	ids: string[];
	roles: string[];
	options: string[];
} {
	const parsed = {
		ids: [] as string[],
		roles: [] as string[],
		options: [] as string[],
	};
	if (raw.includes(" ")) {
		return { style: raw, ...parsed };
	}
	let name: "style" | "role" | "id" | "option" = "style";
	let accum = "";
	let style: string | undefined;
	let marked = false;
	const flush = () => {
		if (name === "style") {
			if (accum !== "") style = accum;
		} else if (accum !== "") {
			if (name === "id") parsed.ids.splice(0, parsed.ids.length, accum);
			else if (name === "role") parsed.roles.push(accum);
			else parsed.options.push(accum);
		}
	};
	for (const character of raw) {
		const next =
			character === "."
				? "role"
				: character === "#"
					? "id"
					: character === "%"
						? "option"
						: undefined;
		if (next === undefined) {
			accum += character;
			continue;
		}
		flush();
		accum = "";
		name = next;
		marked = true;
	}
	if (!marked) {
		return { style: raw, ...parsed };
	}
	flush();
	return definedObject({ style, ...parsed }) as {
		style?: string;
		ids: string[];
		roles: string[];
		options: string[];
	};
}

function logLevel(severity: string): "info" | "warning" | "error" {
	if (severity === "ERROR" || severity === "FATAL") return "error";
	if (severity === "WARN" || severity === "WARNING") return "warning";
	return "info";
}

function forEachNode(
	nodes: readonly AbundantNode[] | undefined,
	visit: (node: AbundantNode) => void,
): void {
	for (const node of nodes ?? []) {
		visit(node);
		forEachNode(node.children, visit);
		if (node.kind === "descriptionList") {
			forEachNode(node.items, visit);
		}
		if (node.kind === "descriptionListItem") {
			forEachNode(node.terms, visit);
			if (node.description) forEachNode([node.description], visit);
		}
	}
}
