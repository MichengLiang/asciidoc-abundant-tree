export type OutputFormat = "tree" | "json";

export type SourcePosition = {
	line: number;
	column: number;
};

export type SourceSpan = {
	start: SourcePosition;
	end: SourcePosition;
};

export type LineSpan = {
	startLine: number;
	endLine: number;
};

export type TargetType =
	| "section"
	| "listing"
	| "table"
	| "inline-anchor"
	| "block"
	| "unknown";

export type ParserInfo = {
	name: "@asciidoctor/core";
	version: string;
};

export type SourceLayer = {
	raw?: string;
	relativePath?: string;
	line?: number;
	span?: LineSpan;
	sourceSpan?: SourceSpan;
};

export type SourceFileNode = {
	relativePath: string;
	raw: string;
};

export type AsciidoctorLayer = {
	context?: string;
	nodeName?: string;
	href?: string;
	refid?: string;
	path?: string;
	fragment?: string;
	resolvedId?: string;
	resolvedType?: TargetType;
	reftext?: string;
	// 官方读出的节 style（[preface] 的 preface）：从位置属性推出，不是作者写下的命名属性，只在官方层。
	style?: string;
};

export type ToolDiagnostic = {
	level: "info" | "warning" | "error";
	code: string;
	message: string;
	source?: SourceSpan;
};

export type NodeBase = {
	kind: string;
	source?: SourceLayer;
	asciidoctor?: AsciidoctorLayer;
	children?: AbundantNode[];
};

export type TitleNode = NodeBase & {
	kind: "title";
	text: string;
	// literal mode：标题所在的源行（其余模式看 source.line）。
	line?: number;
	// Asciidoctor 认下的文档 ID（metadata 里最后写下的，没有时取标题末尾的 [[id]]）；官方不为文档生成 ID，有就是作者写下的。
	ids?: string[];
	// 官方读文档头之前确认读掉的 metadata 行。
	metadata?: MetadataNode[];
	// 与节的相同；没有标题行时（标题来自 doctitle 属性等）没有。
	headingSpan?: LineSpan;
	titleSpan?: SourceSpan;
};

export type MetadataNode = NodeBase & {
	kind: "metadata";
	metadataKind: "id" | "title" | "attrlist" | "anchor" | "unknown";
	raw: string;
	line?: number;
	ids?: string[];
	roles?: string[];
	attributes?: Record<string, string | number | boolean>;
	// 位置属性里的 heading complex property marker（`[source,yaml,for]`）。marker 是作者写下的一个词，不是名为
	// `for` 的命名属性，所以不放进 attributes：attributes 只装官方认下的命名属性，标题的字段从那里来。
	markers?: ("for" | "forSelector")[];
	// literal mode：第一个位置属性按简写拆出的 style，与 options（`%名字` 与 options=、opts= 里的名字）。
	style?: string;
	options?: string[];
};

export type SectionNode = NodeBase & {
	kind: "section";
	level: number;
	ids: string[];
	title: string;
	line?: number;
	span?: LineSpan;
	// 标题自己占的行，不含上方的 metadata：两行式标题两行，含下划线那一行。
	headingSpan?: LineSpan;
	titleSpan?: SourceSpan;
	idOrigin: "source" | "asciidoctor-generated" | "unknown";
	metadata?: MetadataNode[];
	descriptionMetadata?: HeadingDescriptionMetadataNode;
};

export type ParagraphNode = NodeBase & {
	kind: "paragraph";
	text?: string;
};

export type ListingNode = NodeBase & {
	kind: "listing";
	ids: string[];
	title?: string;
	style?: string;
	language?: string;
	metadata?: MetadataNode[];
	content?: string;
	metadataSpan?: LineSpan;
	contentSpan?: LineSpan;
	span?: LineSpan;
};

export type TableNode = NodeBase & {
	kind: "table";
	ids: string[];
	title?: string;
	metadata?: MetadataNode[];
	rows?: unknown[];
	cells?: unknown[];
	span?: LineSpan;
};

export type DescriptionListNode = NodeBase & {
	kind: "descriptionList";
	ids: string[];
	title?: string;
	style?: string;
	delimiter?: string;
	metadata?: MetadataNode[];
	metadataSpan?: LineSpan;
	contentSpan?: LineSpan;
	span?: LineSpan;
	items: DescriptionListItemNode[];
};

export type DescriptionListItemNode = NodeBase & {
	kind: "descriptionListItem";
	terms: DescriptionTermNode[];
	description?: DescriptionNode;
	span?: LineSpan;
};

export type DescriptionTermNode = NodeBase & {
	kind: "descriptionTerm";
	text: string;
	line?: number;
	sourceSpan?: SourceSpan;
};

export type DescriptionNode = NodeBase & {
	kind: "description";
	text?: string;
	line?: number;
	sourceSpan?: SourceSpan;
};

export type HeadingDescriptionMetadataNode = NodeBase & {
	kind: "headingDescriptionMetadata";
	fields: Record<string, string>;
	entries: HeadingDescriptionMetadataEntry[];
	source?: SourceLayer;
};

export type HeadingDescriptionMetadataEntry = {
	key: string;
	value: string;
	term: DescriptionTermNode;
	description?: DescriptionNode;
};

export type XrefOccurrenceNode = NodeBase & {
	kind: "xref";
	syntax: "shorthand" | "macro";
	raw: string;
	target: string;
	// 绑定用的地址：target 在那个位置展开属性引用、按官方规则切去文档部分以后的片段（09 号书第 8 章）。
	selector?: string;
	// 指向别的文档时，展开后 # 之前的文档部分。
	document?: string;
	label?: string;
	attributes?: Record<string, string | number | boolean>;
	sourceSpan?: SourceSpan;
	containingSectionId?: string;
	// 只记官方事实：官方节点带 path 时是 external。引用是否成立由 RDF 投影绑定给出。
	scope?: "local" | "external";
};

export type AnchorOccurrenceNode = NodeBase & {
	kind: "anchor";
	// bibliography：参考文献列表项开头的 [[[id]]] 或 [[[id, reftext]]]。
	syntax: "double-bracket" | "macro" | "bibliography";
	raw: string;
	ids: string[];
	reftext?: string;
	sourceSpan?: SourceSpan;
	containingSectionId?: string;
	anchorScope?: "inline" | "block";
};

// 官方认下的一处行内等宽或透传（09 号书第 8 章 Inline Literal Occurrence）：等宽是 ` 与 ``，透传是其余几种。
export type InlineLiteralSyntax =
	| "`"
	| "``"
	| "+"
	| "++"
	| "+++"
	| "$$"
	| "pass:";

export type InlineLiteralOccurrenceNode = NodeBase & {
	kind: "inlineLiteral";
	syntax: InlineLiteralSyntax;
	// 从写法的第一个字（属性列表算在内）到最后一个分隔符。
	raw: string;
	sourceSpan?: SourceSpan;
	// 去掉包装的那一截，坐标与 sourceSpan 在同一个文件里；回源不成时没有坐标。
	content: { raw: string; sourceSpan?: SourceSpan };
	containingSectionId?: string;
};

export type HeadingInlineMetadataOccurrenceNode = NodeBase & {
	kind: "headingInlineMetadata";
	syntax: "macro";
	raw: string;
	field: string;
	value: string;
	label?: string;
	sourceSpan?: SourceSpan;
	containingSectionId?: string;
};

export type TargetNode = NodeBase & {
	kind: "target";
	id: string;
	targetType: TargetType;
	title?: string;
	idOrigin: "source" | "asciidoctor-generated" | "unknown";
	sourceSpan?: SourceSpan;
	// 非标题目标属于哪个 section；标题自身的目标没有这个字段。
	containingSectionId?: string;
};

// literal mode：一个离散标题（[discrete]、[float]）。它不成容器，留在所在的块序列里（09 号书第 13 章）。
export type DiscreteHeadingNode = NodeBase & {
	kind: "discreteHeading";
	// 官方的原始标题，去掉末尾的锚点。
	title: string;
	line: number;
	// Asciidoctor 认下的、作者写下的 ID：metadata 里最后写下的那个，加标题末尾的 [[id]]；官方生成的不放。
	ids: string[];
	metadata?: MetadataNode[];
	span?: LineSpan;
};

// include 方括号里的原文经官方 parseAttributes（不替换属性）拆出的结果：位置属性以 "1"、"2" 为键，命名属性照官方的
// 名字（opts=、options= 官方读成 `名字-option`），留空的位置属性是 null。
export type IncludeAttributes = Record<string, string | null>;

// literal mode：留在行流里、由名为 include 的块宏读成块的 include 指令行（09 号书第 13 章）。
export type IncludeNode = NodeBase & {
	kind: "include";
	line: number;
	// 补丁记下的指令原文（同 DirectiveNode.raw）。
	raw: string;
	// 写下的目标与方括号里的原文，不替换属性。
	target: string;
	attrlist: string;
	attributes: IncludeAttributes;
	metadata?: MetadataNode[];
	span?: LineSpan;
};

// literal mode：一条预处理指令（ifdef、ifndef、ifeval、endif、include）或没有生效的 :leveloffset: 条目。补丁记下的种类里
// 只有这几种交出。
export const literalDirectiveNames = [
	"ifdef",
	"ifndef",
	"ifeval",
	"endif",
	"include",
	"leveloffset",
] as const;

export type DirectiveNode = {
	kind: "directive";
	name: (typeof literalDirectiveNames)[number];
	line: number;
	// 补丁记下的指令原文：单行的条件指令里，include 是方括号里的那一截，sourceSpan 只盖它。
	raw: string;
	sourceSpan?: SourceSpan;
	// name 为 include 时：写下的目标与方括号里的参数（同 IncludeNode）。listing、段落里的 include 没有节点，只有这一条。
	target?: string;
	attributes?: IncludeAttributes;
	// name 为 ifdef、ifndef、ifeval 时：条件成立才在的那几行。单行的写法是它自己那一行；成块的到配对的 endif 的上一行，
	// 没有收尾的到文件末尾。中间一行也没有的、写坏了官方不算数的没有。
	governs?: LineSpan;
};

export type TextNode = NodeBase & {
	kind: "text";
	value: string;
};

export type UnknownNode = NodeBase & {
	kind: "unknown";
	raw?: string;
};

export type AbundantNode =
	| SectionNode
	| ParagraphNode
	| ListingNode
	| TableNode
	| IncludeNode
	| DiscreteHeadingNode
	| DescriptionListNode
	| DescriptionListItemNode
	| DescriptionTermNode
	| DescriptionNode
	| HeadingDescriptionMetadataNode
	| MetadataNode
	| XrefOccurrenceNode
	| AnchorOccurrenceNode
	| InlineLiteralOccurrenceNode
	| HeadingInlineMetadataOccurrenceNode
	| TargetNode
	| TitleNode
	| TextNode
	| UnknownNode;

export type AbundantDocument = {
	kind: "document";
	sourcePath: string;
	sourceText?: string;
	sourceFiles?: SourceFileNode[];
	mode: "single-file" | "book-entry" | "literal";
	parser: ParserInfo;
	title?: TitleNode;
	children: AbundantNode[];
	targets: TargetNode[];
	xrefOccurrences: XrefOccurrenceNode[];
	anchorOccurrences: AnchorOccurrenceNode[];
	inlineLiteralOccurrences: InlineLiteralOccurrenceNode[];
	headingInlineMetadataOccurrences: HeadingInlineMetadataOccurrenceNode[];
	toolDiagnostics: ToolDiagnostic[];
	// literal mode：文件里每一条预处理指令，按行号排。
	directives?: DirectiveNode[];
};

export type ParseAbundantTreeOptions =
	| {
			sourcePath: string;
			mode?: "single-file";
	  }
	| {
			// literal mode 照写下的样子读一个文件（09 号书第 13 章）。给了 sourceText 时不读文件系统，
			// sourcePath 只作文档名：include 不展开，相对路径也就不解析。
			sourcePath: string;
			sourceText?: string;
			mode: "literal";
	  }
	| {
			sourcePath: string;
			mode: "book-entry";
			documentRoot: string;
			includeResolvers?: readonly IncludeResolver[];
	  };

// 宿主登记的 include 解析器：书按调用方自定的选择器引入内容，例如按符号取一个声明
// （10 号书「宿主登记的 include 解析器」）。
export type IncludeResolver = {
	readonly prefix: string;
	resolve(
		request: IncludeResolverRequest,
	): IncludeResolution | Promise<IncludeResolution>;
};

export type IncludeResolverRequest = {
	// 去掉前缀的目标。
	readonly target: string;
	// Asciidoctor 解析出的属性，与书架构建时 Asciidoctor 的 include 处理器收到的相同：位置属性以序号为键，
	// opts 展开为 `<名字>-option`。留空的位置属性值为 null：`[,beta]` 的 1、`[beta,,gamma]` 的 2。
	// 原样转交、不删键，因为 Asciidoctor.js 3 对后一种直接丢掉空位，宿主无从还原，两侧只能在 null 上对齐。
	readonly attributes: Readonly<IncludeAttributes>;
	// directive 所在源文件的绝对路径。
	readonly sourcePath: string;
};

export type IncludeResolution = {
	// 来源文件中连续的整行；第 n 行对应来源的第 startLine + n - 1 行。
	readonly text: string;
	readonly origin: {
		// 绝对路径，或相对于 documentRoot。
		readonly path: string;
		readonly startLine: number;
	};
};

export type ParseAbundantTreeFromSourceOptions = {
	readonly sourceText: string;
	readonly sourcePath?: string;
};
