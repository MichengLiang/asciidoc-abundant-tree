import type {
	AsciidoctorAdapter,
	AsciidoctorBlock,
	InlineLiteralSpan,
} from "./asciidoctor-adapter";
import { sourceAwareDocumentForLineTable } from "./book-entry/source-aware-coordinate";
import {
	compareSourceSpans,
	dedupeOccurrences,
	recoverSourceAwareInlineOrigins,
} from "./inline-occurrence-scanner";
import type {
	InlineLiteralOccurrenceNode,
	InlineLiteralSyntax,
	SectionNode,
	SourcePosition,
	ToolDiagnostic,
} from "./model";
import { definedObject } from "./object-utils";
import type { LineTable } from "./source-lines";
import {
	positionAt,
	regionText,
	type XrefProbeRegion,
} from "./xref-recognition";

// 行内字面量由官方认定（09 号书第 8 章 Inline Literal Occurrence）：扫描器照官方的正则提出候选与起止，收下 xref 的同一批
// 文字交给官方探测，两头的哨兵都贴着官方认下的那一处，才收。候选的正则照抄 Asciidoctor.js 4.4.0：只用来提出候选，认不认
// 不看它们。
// 反引号写不进模板字符串，照官方（constants.js 的 BT）另取一个名字。
const BT = "\x60";
const WORD = String.raw`\p{Alphabetic}\p{N}\p{Pc}`;
const ATTRIBUTE_LIST = String.raw`\[([^\[\]]+)\]`;
const ALL = String.raw`[\s\S]`;
// InlinePassMacroRx（rx.js 728 行）：+++、++、$$ 与 pass:[]。官方的这一条不带 u 标志。
const passMacroPattern = new RegExp(
	String.raw`(?:(?:(\\?)${ATTRIBUTE_LIST})?(\\{0,2})(\+\+\+?|\$\$)(${ALL}*?)\4|(\\?)pass:([a-z]+(?:,[a-z-]+)*)?\[(|${ALL}*?[^\\])\])`,
	"g",
);
// InlineStemMacroRx（rx.js 614 行）：公式宏紧接着透传抽走。它是公式，不是行内字面量，只遮去，不提出候选。
const stemMacroPattern =
	/\\?(stem|(?:latex|ascii)math):([a-z]+(?:,[a-z-]+)*)?\[([\s\S]*?[^\\])\]/g;
// InlinePassRx[false]（rx.js 668 行）：约束的 +…+。第 7 组是分隔符，反引号那一支是 [x-] 的旧写法。
const passInlinePattern = new RegExp(
	String.raw`((?:^|[^${WORD};:\\])(?=(\[)|\+)|\\(?=\[)|(?=\\\+))(?:\2(x-|[^\[\]]+ x-)\]|(?:${ATTRIBUTE_LIST})?(?=(\\)?\+))(\5?(\+|${BT})(\S|\S${ALL}*?\S)\7)(?![${WORD}])`,
	"gmu",
);
// QUOTE_SUBS（constants.js 477 行起）里排在等宽之前、写法里带反引号的两种引号，与等宽的两条。
const doubleQuotedPattern = new RegExp(
	String.raw`(^|[^${WORD};:}])(?:${ATTRIBUTE_LIST})?"${BT}(\S|\S${ALL}*?\S)${BT}"(?![${WORD}])`,
	"gmu",
);
const singleQuotedPattern = new RegExp(
	String.raw`(^|[^${WORD};:${BT}}])(?:${ATTRIBUTE_LIST})?'${BT}(\S|\S${ALL}*?\S)${BT}'(?![${WORD}])`,
	"gmu",
);
const unconstrainedMonospacePattern = new RegExp(
	String.raw`\\?(?:${ATTRIBUTE_LIST})?${BT}${BT}(${ALL}+?)${BT}${BT}`,
	"gu",
);
const constrainedMonospacePattern = new RegExp(
	String.raw`(^|[^${WORD};:"'${BT}}])(?:${ATTRIBUTE_LIST})?${BT}(\S|\S${ALL}*?\S)${BT}(?![${WORD}"'${BT}])`,
	"gmu",
);

type Candidate = InlineLiteralSpan & {
	readonly end: number;
	readonly contentStart: number;
	readonly syntax: InlineLiteralSyntax;
};

type Located = InlineLiteralOccurrenceNode & {
	// 去掉包装的那一截在 raw 里的起止（UTF-16 下标）：回源以后由 raw 的起点推出它的坐标。
	contentRange: readonly [number, number];
};

export async function recognizeInlineLiteralOccurrences(input: {
	readonly adapter: Pick<AsciidoctorAdapter, "probeInlineLiterals">;
	readonly officialDocument: AsciidoctorBlock;
	readonly lineTable: LineTable;
	readonly regions: readonly XrefProbeRegion[];
	readonly sectionByLine: Map<number, SectionNode>;
	readonly toolDiagnostics: ToolDiagnostic[];
}): Promise<InlineLiteralOccurrenceNode[]> {
	const probes = input.regions
		.map((region) => {
			const text = regionText(region);
			const passthrough = passthroughCandidates(text);
			return {
				region,
				text,
				passthrough,
				monospace: monospaceCandidates(passthrough.masked),
			};
		})
		.filter(
			(probe) =>
				probe.monospace.length > 0 ||
				probe.passthrough.candidates.length > 0 ||
				probe.text.includes("`"),
		);
	const results =
		probes.length === 0
			? []
			: await input.adapter.probeInlineLiterals(
					input.officialDocument,
					probes.map((probe) => ({
						owner: probe.region.owner,
						title: probe.region.title,
						text: probe.text,
						monospace: probe.monospace,
						passthrough: probe.passthrough.candidates,
					})),
				);

	const located: Located[] = [];
	for (const [index, probe] of probes.entries()) {
		const result = results[index];
		if (!result) {
			continue;
		}
		const recognized = [
			...probe.monospace.filter((_, at) => result.monospace[at]),
			...probe.passthrough.candidates.filter((_, at) => result.passthrough[at]),
		];
		located.push(
			...recognized.map((candidate) =>
				occurrence(probe.region, probe.text, candidate, input.sectionByLine),
			),
		);
		if (result.monospaceWithoutSource > 0) {
			input.toolDiagnostics.push(withoutSourceDiagnostic(probe.region));
		}
	}
	return finish(located, input.lineTable, input.toolDiagnostics);
}

// 透传的候选，照官方抽走透传的先后：先是透传宏，遮去它认下的那几段，再是约束的 +…+，最后遮去公式宏（substitutors.js 1582
// 行起）。
// 交回候选，连同遮去全部透传以后的文字：官方找等宽时，透传已换成占位符。转义的写法官方不当透传，不提出。
function passthroughCandidates(text: string): {
	readonly candidates: Candidate[];
	readonly masked: string;
} {
	const candidates: Candidate[] = [];
	let masked = text;
	for (const match of text.matchAll(passMacroPattern)) {
		const [whole, escapedList, list, escapes, boundary, , escapedMacro, subs] =
			match;
		// 属性列表前写了反斜杠：官方把它留作文字，透传从分隔符起（substitutors.js 1604 行）。
		const start =
			escapedList === "\\" ? match.index + 1 + `[${list}]`.length : match.index;
		const end = match.index + whole.length;
		if (boundary !== undefined ? escapes !== "" : escapedMacro === "\\") {
			continue;
		}
		const contentStart =
			boundary !== undefined
				? end - boundary.length - (match[5] ?? "").length
				: start + `pass:${subs ?? ""}[`.length;
		candidates.push({
			start,
			end,
			contentStart,
			contentEnd: boundary !== undefined ? end - boundary.length : end - 1,
			syntax: (boundary as "++" | "+++" | "$$" | undefined) ?? "pass:",
		});
		masked = placeholder(masked, start, end);
	}
	const afterMacros = masked;
	for (const match of afterMacros.matchAll(passInlinePattern)) {
		const [whole, preceding = "", , , , escaped, , mark, content = ""] = match;
		if (preceding === "\\" || escaped === "\\" || mark !== "+") {
			continue;
		}
		const start = match.index + preceding.length;
		const end = match.index + whole.length;
		candidates.push({
			start,
			end,
			contentStart: end - 1 - content.length,
			contentEnd: end - 1,
			syntax: "+",
		});
		masked = placeholder(masked, start, end);
	}
	for (const match of masked.matchAll(stemMacroPattern)) {
		if (!match[0].startsWith("\\")) {
			masked = placeholder(masked, match.index, match.index + match[0].length);
		}
	}
	return { candidates, masked };
}

// 等宽的候选，照官方 subQuotes 的先后：透传已换成占位符，< > & 已换成实体（紧挨在后面的成了 ;），"`…`" 与 '`…`' 的
// 记号已换成弯引号的实体，再找不约束的 ``…``，最后是约束的 `…`（它的前面若是不约束等宽的收尾，已是 </code>）。
function monospaceCandidates(passMasked: string): Candidate[] {
	let masked = passMasked.replace(/[<>&]/gu, ";");
	for (const pattern of [doubleQuotedPattern, singleQuotedPattern]) {
		for (const match of masked.matchAll(pattern)) {
			const [whole, preceding = "", , content = ""] = match;
			const start = match.index + preceding.length;
			const end = match.index + whole.length;
			const contentStart = end - 2 - content.length;
			masked = fill(masked, start, contentStart, "&", ";");
			masked = fill(masked, end - 2, end, "&", ";");
		}
	}
	// 不约束的换成 <code>…</code> 以后才找约束的：遮去它的记号，里面的反引号不再与它的记号拼出交叠的候选，交叠的候选的
	// 哨兵会插进别的候选里。
	const candidates: Candidate[] = [];
	for (const match of masked.matchAll(unconstrainedMonospacePattern)) {
		const [whole, , content = ""] = match;
		if (whole.startsWith("\\")) {
			continue;
		}
		const start = match.index;
		const end = start + whole.length;
		const contentStart = end - 2 - content.length;
		candidates.push({
			start,
			end,
			contentStart,
			contentEnd: end - 2,
			syntax: "``",
		});
		masked = fill(masked, start, contentStart, "<", ">");
		masked = fill(masked, end - 2, end, "<", ">");
	}
	for (const match of masked.matchAll(constrainedMonospacePattern)) {
		const [whole, preceding = "", attributes, content = ""] = match;
		const end = match.index + whole.length;
		// 转义的写法官方不当等宽；转义的是属性列表时（\[role]`文字`），属性列表留作文字，反引号那一段仍是等宽
		// （substitutors.js 2109-2115 行）。
		if (preceding === "\\" && attributes === undefined) {
			continue;
		}
		const start =
			preceding === "\\"
				? match.index + 1 + `[${attributes}]`.length
				: match.index + preceding.length;
		candidates.push({
			start,
			end,
			contentStart: end - 1 - content.length,
			contentEnd: end - 1,
			syntax: "`",
		});
	}
	return candidates;
}

// 官方的占位符是 \u0096 编号 \u0097；这里换成等长的一段，首尾同官方，偏移不变。
function placeholder(text: string, start: number, end: number): string {
	return fill(text, start, end, "\u0096", "\u0097");
}

// 把 [start, end) 换成等长的一段：末一个字是 last，其余是 body。只有首尾两个字影响官方正则的边界判断。
function fill(
	text: string,
	start: number,
	end: number,
	body: string,
	last: string,
): string {
	if (end <= start) {
		return text;
	}
	return (
		text.slice(0, start) + body.repeat(end - start - 1) + last + text.slice(end)
	);
}

function occurrence(
	region: XrefProbeRegion,
	text: string,
	candidate: Candidate,
	sectionByLine: Map<number, SectionNode>,
): Located {
	const raw = text.slice(candidate.start, candidate.end);
	const sourceSpan = {
		start: positionAt(region, candidate.start),
		end: positionAt(region, candidate.end),
	};
	// 所属 section 要趁坐标还在逻辑文档上时判定，与 xref、锚点相同（inline-occurrence-scanner）。
	const containingSectionId = sectionByLine.get(sourceSpan.start.line)?.ids[0];
	return definedObject({
		kind: "inlineLiteral",
		syntax: candidate.syntax,
		raw,
		sourceSpan,
		content: {
			raw: text.slice(candidate.contentStart, candidate.contentEnd),
		},
		containingSectionId,
		source: { raw, line: sourceSpan.start.line, sourceSpan },
		contentRange: [
			candidate.contentStart - candidate.start,
			candidate.contentEnd - candidate.start,
		],
	}) as Located;
}

// 收尾与 xref、锚点相同：去重在回源之前（同一段文字可能在两个区域里，例如描述列表的术语与描述共用一行），book-entry
// 下回源，再按位置排。content 的坐标最后由 raw 的起点推出，它与 raw 在同一个文件里。
function finish(
	located: Located[],
	lineTable: LineTable,
	toolDiagnostics: ToolDiagnostic[],
): InlineLiteralOccurrenceNode[] {
	const unique = dedupeOccurrences(located);
	const sourceAwareDocument = sourceAwareDocumentForLineTable(lineTable);
	const recovered = sourceAwareDocument
		? recoverSourceAwareInlineOrigins(
				unique,
				sourceAwareDocument,
				toolDiagnostics,
			)
		: unique;
	return recovered.sort(compareSourceSpans).map(({ contentRange, ...node }) => {
		const start = node.sourceSpan?.start;
		if (!start) {
			return node;
		}
		const [from, to] = contentRange;
		return {
			...node,
			content: {
				raw: node.content.raw,
				sourceSpan: {
					start: advance(start, node.raw.slice(0, from)),
					end: advance(start, node.raw.slice(0, to)),
				},
			},
		};
	});
}

function advance(position: SourcePosition, text: string): SourcePosition {
	let { line, column } = position;
	for (const character of text) {
		if (character === "\n") {
			line += 1;
			column = 1;
		} else {
			column += 1;
		}
	}
	return { line, column };
}

function withoutSourceDiagnostic(region: XrefProbeRegion): ToolDiagnostic {
	const first = region.segments[0];
	const last = region.segments.at(-1);
	return definedObject({
		level: "warning",
		code: "inline-literal.without-source",
		message:
			"Asciidoctor recognized monospace text whose start and end do not match a candidate written in the source; it is not collected as an occurrence.",
		source:
			first && last
				? {
						start: { line: first.line.number, column: 1 },
						end: {
							line: last.line.number,
							column: [...last.line.text].length + 1,
						},
					}
				: undefined,
	}) as ToolDiagnostic;
}
