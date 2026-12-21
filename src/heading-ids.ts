import { writtenId } from "./metadata-parser";
import type { MetadataNode } from "./model";

// 标题的 ID 规则只写在这里：节、离散标题与文档标题照 Asciidoctor.js 4.4.0 怎样认 ID（09 号书第 5、8、13 章）。

// 标题末尾、前面隔着空格的 [[id]]，照 InlineSectionAnchorRx（rx.js 283 行）。官方只在节的 metadata 里没有 ID 时把它从
// 标题摘下当作节的 ID（parser.js parseSectionTitle）；作者两样都写时，它留在标题里。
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

// 标题这一行里从 index 起写着的 [[id]]，是不是官方从标题末尾摘下的那一个：后面只剩对称写法收尾的记号与空白。
export function isTitleEndAnchor(
	line: string,
	index: number,
	raw: string,
	id: string,
): boolean {
	return (
		sectionAnchorId(line) === id &&
		/^(?:[ \t]+(?:=+|#+))?[ \t]*$/u.test(line.slice(index + raw.length))
	);
}

// 官方认下的 metadata ID：按行读，后写的盖掉先写的。
function metadataId(
	metadata: readonly MetadataNode[] | undefined,
): string | undefined {
	return writtenId((metadata ?? []).map((node) => node.ids));
}

// 节与离散标题的 ID 是 Asciidoctor 认下的、作者写下的 ID：metadata 里最后写下的那个，加上标题末尾的 [[id]]（metadata
// 里没有 ID 时官方把它摘下作节的 ID，有 ID 时它留在标题里成为行内锚点，两样都是）。官方生成的 ID 不是写下的字，不在这里。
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

// 文档的 ID：标题末尾的 [[id]] 官方总是摘下；metadata 里写了 ID 时文档的 ID 取后者，末尾那个就不是任何东西的 ID，
// 没写时取末尾的（parser.js parseDocumentHeader）。文档的 ID 官方不生成，有就是作者写下的。
export function documentTitleIds(
	metadata: readonly MetadataNode[] | undefined,
	titleLine: string,
): string[] {
	const id = metadataId(metadata) ?? sectionAnchorId(titleLine);
	return id === undefined ? [] : [id];
}
