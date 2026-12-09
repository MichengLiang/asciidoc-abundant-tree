import type { AsciidoctorBlock } from "./asciidoctor-adapter";
import {
	recoverSourceAwareSourceLayer,
	sourceAwareDocumentForLineTable,
} from "./book-entry/source-aware-coordinate";
import type { MetadataNode, SourceLayer, SourceSpan } from "./model";
import { definedObject } from "./object-utils";
import { type LineTable, lineText, spanForLineText } from "./source-lines";

export type MetadataSurface = {
	node: MetadataNode;
	line: number;
	ids: string[];
	title?: string;
	style?: string;
	language?: string;
};

const idAttrPattern = /^\[#([^,.\]]+)\]$/;
const idLongAttrPattern = /^\[id=([^,\]]+)\]$/;
const blockAnchorPattern = /^\[\[([^,\]]+)(?:,([^\]]+))?\]\]$/;
const titlePattern = /^\.(.+)$/;
const attrListPattern = /^\[([^\]]+)\]$/;

// 官方认下的 ID：块与节只有一个 ID，官方按行读 metadata，后写的盖掉先写的：上方两行 `[[a]]` 与 `[#c]`，只有 c 是，
// a 不是任何东西的 ID，网页上也没有它（09 号书第 8 章 Metadata Attachment）。
export function writtenId(
	idsByLine: readonly (readonly string[] | undefined)[],
): string | undefined {
	return idsByLine.flatMap((ids) => ids ?? []).at(-1);
}

// 一次解析里，官方对每一个 attrlist 的读法，按方括号里的文字查（09 号书第 8 章 Metadata Attachment）。官方的
// parseAttributes 是异步的，元数据扫描却在同步的源区间推导里，所以解析开始时先读好（readAttributeLists），随这次解析
// 往下传。不带 block、不做替换时，官方的结果只取决于这段文字，按文字查即可。
export type AttributeListReadings = ReadonlyMap<
	string,
	Readonly<Record<string, unknown>>
>;

export async function readAttributeLists(
	lineTable: LineTable,
	read: (text: string) => Promise<Record<string, unknown>>,
): Promise<AttributeListReadings> {
	const readings = new Map<string, Readonly<Record<string, unknown>>>();
	for (const text of attrListTexts(lineTable)) {
		readings.set(text, await read(text));
	}
	return readings;
}

// 引语里的块在去掉每一层 `> ` 以后才是官方读到的样子（source-lines.ts 的 quotedLineTable），各层都收。
function attrListTexts(lineTable: LineTable): Set<string> {
	const texts = new Set<string>();
	for (const line of lineTable.lines) {
		let text = line.text;
		for (;;) {
			const inner = attrListPattern.exec(text)?.[1];
			if (inner !== undefined) {
				texts.add(inner);
			}
			const unquoted =
				text.trimEnd() === ">"
					? ""
					: text.startsWith("> ")
						? text.slice(2)
						: text;
			if (unquoted === text) {
				break;
			}
			text = unquoted;
		}
	}
	return texts;
}

// 块的元数据是官方读这个块之前确认并读掉的那些行（出处补丁的 sourceRange.metadata；09 号书第 8 章 Metadata Attachment）：
// 锚点、属性列表、块标题，以及夹在中间的行注释、块注释与属性条目。哪些行算、越过空行的 `.标题` 是块标题还是上一段的末行，
// 都由官方读的时候定；后三种不是元数据节点，parseMetadataLine 不收。每一行的内容按源文读：属性值要作者写下的样子。
export function officialMetadata(
	lineTable: LineTable,
	owner: AsciidoctorBlock,
	attributeLists: AttributeListReadings,
): MetadataSurface[] {
	return (owner.sourceRange?.metadata ?? []).flatMap(({ origin }) => {
		if (!origin) {
			return [];
		}
		const surface = parseMetadataLine(
			lineTable,
			origin.line,
			lineText(lineTable, origin.line),
			attributeLists,
		);
		return surface ? [surface] : [];
	});
}

function parseMetadataLine(
	lineTable: LineTable,
	line: number,
	raw: string,
	attributeLists: AttributeListReadings,
): MetadataSurface | undefined {
	const sourceSpan = spanForLineText(lineTable, line, 1);
	const idAttr = idAttrPattern.exec(raw) ?? idLongAttrPattern.exec(raw);
	if (idAttr?.[1]) {
		const id = idAttr[1];
		return {
			node: {
				kind: "metadata",
				metadataKind: "id",
				raw,
				line,
				ids: [id],
				source: metadataSource(lineTable, line, raw, sourceSpan),
			},
			line,
			ids: [id],
		};
	}

	const blockAnchor = blockAnchorPattern.exec(raw);
	if (blockAnchor?.[1]) {
		const id = blockAnchor[1];
		return {
			node: {
				kind: "metadata",
				metadataKind: "anchor",
				raw,
				line,
				ids: [id],
				source: metadataSource(lineTable, line, raw, sourceSpan),
			},
			line,
			ids: [id],
		};
	}

	const title = titlePattern.exec(raw);
	if (title?.[1]) {
		return {
			node: {
				kind: "metadata",
				metadataKind: "title",
				raw,
				line,
				source: metadataSource(lineTable, line, raw, sourceSpan),
			},
			line,
			ids: [],
			title: title[1],
		};
	}

	const attrList = attrListPattern.exec(raw);
	if (attrList?.[1]) {
		const parsed = parseAttrList(attrList[1], attributeLists);
		return definedObject({
			node: {
				kind: "metadata",
				metadataKind: "attrlist",
				raw,
				line,
				ids: parsed.ids,
				roles: parsed.roles,
				attributes: parsed.attributes,
				...(parsed.markers ? { markers: parsed.markers } : {}),
				source: metadataSource(lineTable, line, raw, sourceSpan),
			},
			line,
			ids: parsed.ids,
			style: parsed.style,
			language: parsed.language,
		}) as MetadataSurface;
	}

	return undefined;
}

// source layer 是回源以后的坐标（10 号书第 7 章 Parser Integration）：book-entry 下 line 是展开 include 之后的逻辑行，
// 要经 line origin 回到作者写下它的文件与行。回不了源（生成的行）时不拿逻辑行冒充源坐标，只留 raw；逻辑行在节点的 line 上。
function metadataSource(
	lineTable: LineTable,
	line: number,
	raw: string,
	sourceSpan: SourceSpan,
): SourceLayer {
	const document = sourceAwareDocumentForLineTable(lineTable);
	if (document === undefined) {
		return { raw, line, sourceSpan };
	}
	const recovered = recoverSourceAwareSourceLayer(
		document,
		{ startLine: line, endLine: line },
		{ logicalSourceSpan: sourceSpan, diagnosticContext: "block metadata" },
	);
	return recovered.ok ? { ...recovered.sourceLayer, raw } : { raw };
}

function parseAttrList(
	raw: string,
	attributeLists: AttributeListReadings,
): {
	ids: string[];
	roles: string[];
	attributes: Record<string, string | number | boolean>;
	markers?: ("for" | "forSelector")[];
	style?: string;
	language?: string;
} {
	const official = attributeLists.get(raw);
	if (official === undefined) {
		throw new Error(
			`attrlist [${raw}] was not read by Asciidoctor before scanning; pass the readings from readAttributeLists for this source`,
		);
	}
	const ids: string[] = [];
	const roles: string[] = [];
	const attributes: Record<string, string | number | boolean> = {};
	const markers: ("for" | "forSelector")[] = [];

	// 位置属性的键是 "1"、"2"……，其余是官方认下的命名属性；名字不合官方属性名规则的整段（葱、姜=多）是位置属性。
	// 位置属性推出的 style、language 与 marker 另记，不并入 attributes：作者没有写下 style、language 这样的名字，
	// attributes 里的每一项都会成为标题的字段（09 号书第 8 章「Metadata Attachment」）。
	const positional = new Map<number, string>();
	for (const [key, value] of Object.entries(official)) {
		if (typeof value !== "string") {
			continue;
		}
		if (/^\d+$/u.test(key)) {
			positional.set(Number(key), value);
		} else {
			attributes[key] = value;
		}
	}

	// 作者写了命名的 style= 时官方同样把它当 style。
	let style =
		typeof attributes.style === "string" ? attributes.style : undefined;
	let language =
		typeof attributes.language === "string" ? attributes.language : undefined;
	const first = positional.get(1);
	if (first !== undefined) {
		const parsedFirst = parseStyleIdRoles(first);
		ids.push(...parsedFirst.ids);
		roles.push(...parsedFirst.roles);
		style = parsedFirst.style ?? style;
	}
	for (const [index, value] of positional) {
		if (index === 1) {
			continue;
		}
		if (value === "for" || value === "forSelector") {
			markers.push(value);
			continue;
		}
		if (
			index === 2 &&
			style !== undefined &&
			!value.includes("#") &&
			!value.includes(".")
		) {
			language = value;
		}
	}

	return definedObject({
		ids,
		roles,
		attributes,
		markers: markers.length > 0 ? markers : undefined,
		style,
		language,
	}) as {
		ids: string[];
		roles: string[];
		attributes: Record<string, string | number | boolean>;
		markers?: ("for" | "forSelector")[];
		style?: string;
		language?: string;
	};
}

function parseStyleIdRoles(part: string): {
	style?: string;
	ids: string[];
	roles: string[];
} {
	const ids = [...part.matchAll(/#([\p{L}\p{N}_-]+)/gu)]
		.map((match) => match[1])
		.filter((id): id is string => id !== undefined);
	const roles = [...part.matchAll(/\.([\p{L}\p{N}_-]+)/gu)]
		.map((match) => match[1])
		.filter((role): role is string => role !== undefined);
	const style = part.split(/[.#]/u)[0];

	return definedObject({
		style: style || undefined,
		ids,
		roles,
	}) as {
		style?: string;
		ids: string[];
		roles: string[];
	};
}
