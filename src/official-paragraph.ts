import type { AsciidoctorBlock } from "./asciidoctor-adapter";
import type { LineSpan } from "./model";
import { type LineTable, lineText } from "./source-lines";

// 列表条目与描述的文字读到哪里，取官方读进的范围（出处补丁）：官方把紧挨着的续行读成段落，再并进条目的文字
// （parser.js 2016-2021 行，ListItem#foldFirst），补丁在并进时把那个段落的范围留在条目上（textSourceRange）。
// 紧挨着的是不是段落、metadata 读到哪一行、段落在哪里停，都由官方定，这里不再移植它的读法。

// rx.js 340 行：术语与分隔符照官方 DescriptionListRx 取，术语里可以带不跟空白的 `::`（如 `std::string`）。
const DescriptionListRx =
	/^(?!\/\/[^/])[ \t]*([^ \t].*?)(:::{0,2}|;;)(?:$|[ \t]+([\s\S]*)$)/;

// 列表条目的文字：标记行加并进来的续行；没有续行时只有标记行。
export function listItemTextEndLine(
	item: AsciidoctorBlock,
	markerLine: number,
): number {
	return item.textSourceRange?.end?.line ?? markerLine;
}

export type DescriptionText = {
	// 文字所在的行：术语行写了文字时从术语行起，否则从并进的段落起。
	span: LineSpan;
	// 文字在第一行从第几列起（按码点计，从 1 起）：术语行上从分隔符之后的第一个字符起；文字另起一行时从行首起，
	// 缩进留在范围里，和后面几行一样（标题字段的值据此去掉公共缩进）。
	startColumn: number;
	// 术语行与并进的段落之间，官方当作 metadata 读掉、随段落丢弃的行。
	discardedSpan?: LineSpan;
	// 普通方式读的缩进段落不跳过行注释，注释行是文字。
	readsLineComments: boolean;
};

// 描述的文字在哪些行（09 号书「描述的文字」）：termLine 是描述所属的最后一个术语的行，description 是描述那个
// list_item（没有描述时为 undefined）。没有文字时返回 undefined。
export function descriptionText(
	lineTable: LineTable,
	termLine: number,
	description: AsciidoctorBlock | undefined,
): DescriptionText | undefined {
	const termText = lineText(lineTable, termLine).trimEnd();
	const itemText = DescriptionListRx.exec(termText)?.[3];
	const hasText = Boolean(itemText);
	// 第 3 组一直取到行尾，起点就是行长减去它的长度。
	const termTextColumn =
		[...termText].length - [...(itemText ?? "")].length + 1;
	const folded = description?.textSourceRange;
	const start = folded?.start?.line;
	const end = folded?.end?.line;
	if (start === undefined || end === undefined) {
		return hasText
			? {
					span: { startLine: termLine, endLine: termLine },
					startColumn: termTextColumn,
					readsLineComments: false,
				}
			: undefined;
	}
	// 术语行写了文字时官方不改用 text_only（parser.js 1998 行），缩进的续行按普通方式读成缩进段落，不跳过行注释。
	const readsLineComments =
		hasText && /^[ \t]/u.test(lineText(lineTable, start));
	return {
		span: { startLine: hasText ? termLine : start, endLine: end },
		startColumn: hasText ? termTextColumn : 1,
		...(hasText && start > termLine + 1
			? { discardedSpan: { startLine: termLine + 1, endLine: start - 1 } }
			: {}),
		readsLineComments,
	};
}

// 术语与描述之间的分隔符：index 是分隔符在这一行里的位置（UTF-16）。
export function descriptionListDelimiter(
	text: string,
): { raw: string; index: number } | undefined {
	const match = DescriptionListRx.exec(text);
	if (!match?.[1] || !match[2]) {
		return undefined;
	}
	const indent = text.length - text.replace(/^[ \t]*/u, "").length;
	return { raw: match[2], index: indent + match[1].length };
}
