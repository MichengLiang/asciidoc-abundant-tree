import type { BookEntryDiagnostic } from "./diagnostics";
import type { IncludeAttributeSurface } from "./include-attribute-model";

export type IncludeLineSelector = Extract<
	IncludeAttributeSurface,
	{ kind: "tag" | "tags" | "lines" }
>;

export type IncludeSelectionMapping =
	| {
			readonly ok: true;
			readonly lines: readonly number[];
	  }
	| SelectionMismatchDiagnostic;

export type SelectionMismatchDiagnostic = {
	readonly ok: false;
	readonly diagnostic: BookEntryDiagnostic;
};

// 选取的行集必须与官方 Reader 为这次 include 推入的行逐行一致，否则坐标只能降级（10 号书「选取引入」）。
// 所以这里逐句移植 aat 实际运行的 Asciidoctor.js 4.4.0（packages/core/src/reader.js：选取的解析在
// preprocessIncludeDirective 1474-1512 行，#filterLinesByLinenos 1718 行，#filterLinesByTags 1753 行，
// #splitDelimitedValue 1948 行），连它与 Ruby 2.0.26 不同的地方一并照搬：行号用 parseInt 读，`1_0` 是 1 而不是
// Ruby 的 10。上游把这种写法视为未定义行为，不改（asciidoctor/asciidoctor.js#1898）。
export function mapIncludeSelection(
	sourceText: string,
	selector: IncludeLineSelector,
): IncludeSelectionMapping {
	const fileLines = includeLines(sourceText);
	const selected =
		selector.kind === "lines"
			? selectByLinenos(fileLines, selector.expression)
			: selectByTags(fileLines, selector);
	if (selected.length === 0) {
		return {
			ok: false,
			diagnostic: {
				level: "warning",
				code: "origin-map.selection-mismatch",
				message: `Include selector '${selector.kind}' did not match any source lines.`,
			},
		};
	}
	return { ok: true, lines: selected };
}

// 官方 splitIncludeLines（reader.js 73 行）：以换行结尾的文件，最后的换行结束最后一行，不另起一个空行。
function includeLines(sourceText: string): string[] {
	const lines = sourceText.split("\n");
	if (lines.at(-1) === "") lines.pop();
	return lines;
}

// 不过滤时官方走整份引入：推入整段内容，去掉末尾一个换行再切行（reader.js 747 行），与 includeLines 切出的行相同。
function wholeFile(fileLines: readonly string[]): number[] {
	return Array.from({ length: fileLines.length }, (_, index) => index + 1);
}

// 官方 toInt（helpers.js 384 行）：照 Ruby 的 to_i，读不出数字时是 0。行号 0 不对应任何行，挡在 remaining 的最前面，
// 所以 `lines=x..3`、`lines=1;;3` 一行也选不中。
function toInt(value: string): number {
	const parsed = Number.parseInt(value, 10);
	return Number.isNaN(parsed) ? 0 : parsed;
}

function selectByLinenos(
	fileLines: readonly string[],
	expression: string,
): number[] {
	let wanted: number[] = [];
	for (const ld of splitDelimitedValue(expression)) {
		if (ld.includes("..")) {
			const sep = ld.indexOf("..");
			const from = toInt(ld.slice(0, sep));
			const toStr = ld.slice(sep + 2);
			const to = toInt(toStr);
			if (toStr === "" || to < 0) {
				wanted.push(from, Number.POSITIVE_INFINITY);
			} else {
				for (let i = from; i <= to; i++) wanted.push(i);
			}
		} else {
			wanted.push(toInt(ld));
		}
	}
	if (wanted.length === 0) {
		// 一个行号也没展开出来（如倒序的 3..1、空的 lines=）时官方不过滤，按整份引入。
		return wholeFile(fileLines);
	}
	wanted = [...new Set(wanted)].sort((a, b) => a - b);
	const remaining = [...wanted];
	const selected: number[] = [];
	let selectRemaining = false;
	for (let index = 0; index < fileLines.length; index++) {
		const lineno = index + 1;
		if (remaining[0] === Number.POSITIVE_INFINITY) {
			selectRemaining = true;
		}
		if (selectRemaining) {
			selected.push(lineno);
		} else if (remaining[0] === lineno) {
			selected.push(lineno);
			remaining.shift();
			if (remaining.length === 0) break;
		}
	}
	return selected;
}

// 官方用普通对象作选择表：形如整数的键排在最前，“第一个键是不是 *”“第一个值是不是 false”都按这个顺序判断。
type TagSelection = Record<string, boolean>;

function tagSelection(
	selector: Extract<IncludeLineSelector, { kind: "tag" | "tags" }>,
): TagSelection | undefined {
	if (selector.kind === "tag") {
		const tag = selector.name;
		if (!tag || tag === "!") return undefined;
		return tag.startsWith("!") ? { [tag.slice(1)]: false } : { [tag]: true };
	}
	const tags: TagSelection = Object.create(null);
	for (const td of splitDelimitedValue(selector.expression)) {
		if (td && td !== "!") {
			tags[td.startsWith("!") ? td.slice(1) : td] = !td.startsWith("!");
		}
	}
	return Object.keys(tags).length === 0 ? undefined : tags;
}

// 与 Asciidoctor 的 TagDirectiveRx 相同：标记出现在行中任意位置，跟在什么注释符号之后都行
// （//、#、--、<!-- …），其后是行尾或空白。只认 // 会让 Python、SQL 等源文件的选取落空。
const tagDirectivePattern = /\b(?:tag|(e)nd)::(\S+?)\[\](?=$|[ \r])/u;

function selectByTags(
	fileLines: readonly string[],
	selector: Extract<IncludeLineSelector, { kind: "tag" | "tags" }>,
): number[] {
	const chosen = tagSelection(selector);
	if (!chosen) {
		// 没有有效的标签时官方不过滤，按整份引入，标记行也在内。
		return wholeFile(fileLines);
	}
	const tags: TagSelection = { ...chosen };
	let select: boolean;
	let baseSelect: boolean;
	let wildcard: boolean | undefined;
	if ("**" in tags) {
		select = baseSelect = tags["**"] as boolean;
		delete tags["**"];
		if ("*" in tags) {
			wildcard = tags["*"];
			delete tags["*"];
		} else if (!select && Object.values(tags)[0] === false) wildcard = true;
	} else if ("*" in tags) {
		if (Object.keys(tags)[0] === "*") {
			wildcard = tags["*"] as boolean;
			select = baseSelect = !wildcard;
		} else {
			select = baseSelect = false;
			wildcard = tags["*"];
		}
		delete tags["*"];
	} else {
		select = baseSelect = !Object.values(tags).includes(true);
	}

	const selected: number[] = [];
	const tagStack: [name: string, select: boolean][] = [];
	let activeTag: string | null = null;
	for (const [index, line] of fileLines.entries()) {
		if (line.includes("::") && line.includes("[]")) {
			const match = tagDirectivePattern.exec(line);
			if (match?.[2]) {
				const [, isEnd, thisTag] = match;
				if (isEnd) {
					if (thisTag === activeTag) {
						tagStack.pop();
						const top = tagStack.at(-1);
						[activeTag, select] = top ? top : [null, baseSelect];
					} else if (Object.hasOwn(tags, thisTag)) {
						const at = tagStack.findLastIndex(([name]) => name === thisTag);
						if (at >= 0) tagStack.splice(at, 1);
					}
				} else if (Object.hasOwn(tags, thisTag)) {
					select = tags[thisTag] as boolean;
					activeTag = thisTag;
					tagStack.push([activeTag, select]);
				} else if (wildcard !== undefined) {
					select = activeTag && !select ? false : wildcard;
					activeTag = thisTag;
					tagStack.push([activeTag, select]);
				}
				continue;
			}
		}
		if (select) selected.push(index + 1);
	}
	return selected;
}

// 官方 #splitDelimitedValue：有逗号按逗号切，否则按分号切；照 Ruby 的 split 去掉末尾的空段（helpers.js 354 行
// rubySplit），`1;3;` 切出 1 与 3，中间的空段保留。
function splitDelimitedValue(value: string): string[] {
	const fields = value.includes(",") ? value.split(",") : value.split(";");
	while (fields.at(-1) === "") fields.pop();
	return fields;
}
