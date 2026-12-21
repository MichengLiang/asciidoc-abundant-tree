import type { AbundantDocument } from "./model";
import { serializeRdf12ProjectionToJsonLd } from "./rdf12-projection/json-ld-serializer";
import {
	normalizeRdf12Options,
	type Rdf12Options,
} from "./rdf12-projection/options";
import {
	projectAbundantDocumentToRdf12,
	type Rdf12Projection,
} from "./rdf12-projection/projector";
import { serializeRdf12ProjectionToTurtle } from "./rdf12-projection/turtle-serializer";

export type {
	AbundantDocument,
	AbundantNode,
	AnchorOccurrenceNode,
	AsciidoctorLayer,
	DirectiveNode,
	DiscreteHeadingNode,
	IncludeAttributes,
	IncludeNode,
	IncludeResolution,
	IncludeResolver,
	IncludeResolverRequest,
	InlineLiteralOccurrenceNode,
	InlineLiteralSyntax,
	LineSpan,
	ListingNode,
	MetadataNode,
	NodeBase,
	OutputFormat,
	ParagraphNode,
	ParseAbundantTreeOptions,
	ParserInfo,
	SectionNode,
	SourceFileNode,
	SourceLayer,
	SourcePosition,
	SourceSpan,
	TableNode,
	TargetNode,
	TargetType,
	TextNode,
	TitleNode,
	ToolDiagnostic,
	UnknownNode,
	XrefOccurrenceNode,
} from "./model";
export { parseAbundantTree } from "./parser";
export type {
	Rdf12Graph,
	Rdf12TriplePattern,
} from "./rdf12-projection/graph";
export type { Rdf12PrefixMap } from "./rdf12-projection/namespaces";
export type {
	Rdf12NodeIndex,
	Rdf12NodeIndexEntry,
} from "./rdf12-projection/node-index";
export type { Rdf12Options } from "./rdf12-projection/options";
export type { Rdf12Projection } from "./rdf12-projection/projector";
export type {
	Rdf12IriTerm,
	Rdf12LiteralTerm,
	Rdf12Term,
	Rdf12Triple,
	Rdf12TripleTerm,
} from "./rdf12-projection/terms";
export {
	formatAbundantTree,
	serializeAbundantTree,
	serializeAbundantTreeToJson,
} from "./serializers";

export type Rdf12Result = Rdf12Projection & {
	readonly ttl: string;
	readonly jsonLd: string;
};

export function rdf12(
	document: AbundantDocument,
	options: Rdf12Options,
): Rdf12Result {
	// 06 号书的投影规则建在求过值的文档上（展开的书、生成的 ID、替换过的标题）；照字面读出的文档留着写下的字，
	// 投下去的地址与标签没有意义（09 号书第 13 章）。
	if (document.mode === "literal") {
		throw new Error(
			"rdf12 projects a document as Asciidoctor evaluates it; a literal-mode document keeps the written text and is not projected.",
		);
	}
	const normalizedOptions = normalizeRdf12Options(options);
	const projection = projectAbundantDocumentToRdf12(
		document,
		normalizedOptions,
	);

	return {
		...projection,
		ttl: serializeRdf12ProjectionToTurtle(projection),
		jsonLd: serializeRdf12ProjectionToJsonLd(projection),
	};
}
