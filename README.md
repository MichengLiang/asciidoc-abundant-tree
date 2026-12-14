# asciidoc-abundant-tree

[![npm version](https://img.shields.io/npm/v/asciidoc-abundant-tree.svg)](https://www.npmjs.com/package/asciidoc-abundant-tree)
[![CI](https://github.com/MichengLiang/asciidoc-abundant-tree/actions/workflows/ci.yml/badge.svg)](https://github.com/MichengLiang/asciidoc-abundant-tree/actions/workflows/ci.yml)
[![Pages](https://github.com/MichengLiang/asciidoc-abundant-tree/actions/workflows/pages.yml/badge.svg)](https://github.com/MichengLiang/asciidoc-abundant-tree/actions/workflows/pages.yml)
[![License](https://img.shields.io/npm/l/asciidoc-abundant-tree.svg)](./LICENSE)
[![Node.js](https://img.shields.io/node/v/asciidoc-abundant-tree.svg)](./package.json)

`asciidoc-abundant-tree` turns an AsciiDoc source file, or an explicit book-entry include graph, into a source-aware, analysis-ready document tree.

The package exists for tools that need more than rendered HTML and less than a full AsciiDoc language server. Asciidoctor is excellent at conversion and official reference resolution, but its public output surfaces are not shaped as a compact source map for downstream static analysis. This package keeps Asciidoctor as the authority for AsciiDoc semantics, then adds a TypeScript object model that preserves the authored surface, source spans, block structure, target catalog, xref occurrences, and official xref bindings in one object.

The pretty tree format is designed for terminal reading. Its shape is intentionally close to the `docutils` `pformat()` style: object headlines carry compact scalar attributes, nested objects keep stable indentation, and multiline source text is printed as an indented body instead of being squeezed into an escaped attribute.

## What It Gives You

- A single `AbundantDocument` object for a `.adoc` file.
- Section, paragraph, description list, listing, table, title, metadata, target, anchor, and xref nodes.
- Raw source text and source spans for recoverable authored surfaces.
- A target catalog for sections, blocks, listings, tables, inline anchors, and block anchors.
- Xref occurrence records for exactly the xrefs Asciidoctor recognizes, keeping raw target text, the selector they address, the document they name, labels, local/external scope, containing section, and resolved target kind.
- Official Asciidoctor binding data for xrefs: `href`, `refid`, `path`, `fragment`, `resolvedId`, `resolvedType`, and `reftext`.
- Pretty tree output for terminal inspection and JSON output for automation.
- Explicit book-entry mode for parsing an entry file plus supported full-file includes with origin source coordinates.
- Literal mode for reading one file as written: includes stay include nodes, every branch of a conditional is read, and only text the author wrote is handed out, never values Asciidoctor evaluated.
- RDF 1.2 graph, Turtle, and JSON-LD output through the single `rdf12` projection for source-aware graph queries, frontend consumption, and line-based edit loops.

The primary artifact is the TypeScript object. Pretty text, JSON, RDF 1.2 Turtle, and RDF 1.2 JSON-LD are projections of the same parsed document.

## Documentation

- Live bookshelf: <https://michengliang.github.io/asciidoc-abundant-tree/>
- RDF 1.2 heading projection specification: [AsciiDoc `AbundantDocument` 到 RDF 1.2 标题投影图规约](https://michengliang.github.io/asciidoc-abundant-tree/books/06-rdf12-line-projection/book.html)
- Compact preview sample: [`samples/rdf12-projection-preview.adoc`](./samples/rdf12-projection-preview.adoc)
- Basic RDF toolchain sample: [`samples/basic-rdf-projection/README.md`](./samples/basic-rdf-projection/README.md)
- Complex property consumer sample: [`samples/cold-chain-payload/README.md`](./samples/cold-chain-payload/README.md)
- Book-entry sample: [`samples/book-entry-demo/book.adoc`](./samples/book-entry-demo/book.adoc)
- Source: [`bookshelf`](./bookshelf/)

The RDF 1.2 projection book specifies the graph vocabulary and query contract used by the package runtime. The public runtime surface exposes that projection through the `rdf12(document, options)` API and CLI `--format rdf12` / `--format rdf12-json-ld`.

## When To Use It

Use this package when you are building:

- documentation analyzers
- xref and anchor audits
- source-aware migration tools
- documentation inventory scripts
- authoring diagnostics that need line and column evidence
- experiments that compare authored AsciiDoc with Asciidoctor's resolved model

It is especially useful when a tool needs to answer questions such as:

- Where is this xref written in the source file?
- Does this target come from a section, listing, table, block ID, or inline anchor?
- Which section contains this occurrence?
- What did Asciidoctor resolve this xref to?
- What source text produced this block or metadata layer?
- Which RDF resources and reified relations represent the same source interval, xref occurrence, or authored surface?

## RDF 1.2 Projection

The `rdf12` projection derives an RDF 1.2 graph from an `AbundantDocument`. The source document remains the fact source, `AbundantDocument` is the input contract, and the RDF graph is the queryable projection.

Every resource in the graph is named `<document IRI>#<local id>`, where the document IRI is `urn:aat:doc:` plus the source path relative to `documentRoot`. The projector picks the local ids itself and never puts authored text in them: a heading is `heading-<N>`, `N` being its `aat:documentOrder`; xref edge evidence and raw value objects are named after their source coordinates. What authors write is attached to the heading as labels: the headline (`aat:headline`), every `::`-joined suffix of its headline path with two or more segments (`aat:addressPath`, e.g. `红烧肉::火候`), and its custom or generated ID (`aat:addressLabel`, `aat:generatedAddressLabel`). These four predicates are the heading label space; a selector binds to the headings whose label equals it as a whole string. The projector does not decide which headings count as duplicates, and consumers find headings by querying labels, not by parsing IRIs. An xref whose selector has several owners gets an `aat:targetHeading` and an asserted relation for each of them, all reified by its one edge evidence; whether one reference may point at several headings is the book's convention, checked downstream by counting `aat:targetHeading`. Query code can then read `relativePath`, `startLine`, and `endLine` for source inspection or patching.

The graph includes source document provenance, heading nodes, direct heading containment, same-parent child order, global heading preorder, selector binding, xref edge evidence, RDF 1.2 reifiers for resolved xref relations, direct field predicates, and raw value objects. `aat:containsDirectly` expresses direct parent-child heading relationships, `aat:childOrder` orders direct children within the same parent, and `aat:documentOrder` orders all headings by logical preorder. Source coordinate fields such as `relativePath`, `startLine`, `endLine`, `headingLine`, and `raw` describe the origin source location and slice; they are not a heading order fallback. Xref edges keep raw selectors and official Asciidoctor evidence as separate facts. Attribute lists such as `[#delivery.policy, status=active]` preserve the explicit ID as `aat:addressLabel`, `.policy` as `aat:role`, and named fields as field predicates written as named, such as `field:status`; book-defined field names live under `field:`, apart from the projector's own `aat:` vocabulary.

Local non-heading target IDs from listings, tables, blocks, inline anchors, and source value blocks become `aat:addressLabel` values on the owning heading. They participate in the heading label space without creating listing, table, block, anchor, or source-value-block structure resources.

The RDF 1.2 heading projection does not emit `aat:previousSibling`. Consumers that need ordered document trees should read `aat:containsDirectly`, sort each parent’s direct children by numeric `aat:childOrder`, and use numeric `aat:documentOrder` for whole-document preorder. IRI lexical order, Turtle textual order, `relativePath`, and source line values are not ordering contracts.

Heading complex properties use a `for` or `forSelector` marker to bind a raw value object to a heading through a field predicate. A marker with a selector value queries the heading label space; a no-value marker binds by source ownership. Edge complex properties use a named xref attribute such as `relation-evidence=<source-value-id>` and a source value block id to bind a raw value object to xref edge evidence through a field predicate. Field names come from source roles or xref named attribute keys; they determine the public query entry. Raw value format comes from the source block language such as `[source,json]` or `[source,yaml]`; raw value objects preserve raw text and source coordinates without separate kind, id, or role predicates. Raw value objects are opaque and are not expanded into business RDF predicates.

Ordinary xref target selectors and xref field values use separate spaces. The xref selector is the written target with its attribute references expanded and any document part cut off; it queries the heading label space: `aat:headline`, `aat:addressPath`, `aat:addressLabel`, and `aat:generatedAddressLabel`. An xref that names another document records it as `aat:targetDocument` and is not bound in this document. A named xref attribute value queries source value ids. The `rel` control field is retained as `aat:rel` while selecting the main relation predicate, and xref named attribute keys become field predicates; neither is emitted as a legacy surface-attribute resource.

JSON-LD output is a frontend-friendly projection of the same RDF graph. RDF 1.2 triple terms are represented as structured `rdf12:TripleTerm` objects rather than flattened strings.

The preview sample below keeps the source small enough to skim while still showing the main projection surfaces. It is trimmed from the actual CLI output of [`samples/rdf12-projection-preview.adoc`](./samples/rdf12-projection-preview.adoc).

Source AsciiDoc:

```adoc
= 投影预览

[#delivery.policy, status=active]
== 配送策略

配送策略依赖 xref:capacity[运力规则, rel=depends-on, relation-evidence=rel-delivery-capacity]。

[.policy-risk-profile, for=delivery]
[source,json]
----
{"owner":{"team":"ops"},"risk":{"signals":["capacity"]}}
----

[#rel-delivery-capacity]
[source,yaml]
----
reason: risk-control
signals:
  - capacity
----

[#capacity.rule, status=active]
== 运力规则

运力规则决定是否降级。
```

Projected Turtle:

```turtle
@prefix aat: <https://micheng.dev/ns/asciidoc-abundant-tree#>.
@prefix rel: <https://micheng.dev/ns/asciidoc-relation#>.
@prefix field: <https://micheng.dev/ns/asciidoc-field#>.
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix : <urn:aat:doc:book.adoc#>.

:heading-2 a aat:Heading;
    aat:addressLabel "delivery", "rel-delivery-capacity";
    aat:addressPath "投影预览::配送策略";
    aat:headline "配送策略";
    aat:role "policy";
    field:policy-risk-profile :payload-l8-o0;
    rel:depends-on :heading-3.

:payload-l8-o0 aat:forSelector "delivery";
    aat:format "json";
    aat:raw "{\"owner\":{\"team\":\"ops\"},\"risk\":{\"signals\":[\"capacity\"]}}".

:xref-edge-l6-c8-o0 rdf:reifies <<(:heading-2 rel:depends-on :heading-3)>>;
    a aat:XrefEdge;
    aat:sourceHeading :heading-2;
    aat:targetHeading :heading-3;
    aat:targetSelector "capacity";
    field:relation-evidence :payload-l14-o0;
    aat:rel "depends-on".

:payload-l14-o0 aat:sourceValueId "rel-delivery-capacity";
    aat:format "yaml";
    aat:raw "reason: risk-control\nsignals:\n  - capacity".
```

Release validation covers the RDF projection with semantic graph comparison, Turtle roundtrip checks, JSON-LD shape checks, selectors with several owners, source-span boundary cases, complex property binding rules, relation predicate fallback, and CLI `rdf12` / `rdf12-json-ld` smoke output.

## Current Boundaries

This package is intentionally narrow.

- By default it reads one source file at a time.
- It expands a supported full-file include graph only when `mode: "book-entry"` or `--mode book-entry` is explicitly selected; `mode: "literal"` never expands includes.
- It does not validate interdocument xref targets by opening other files.
- It does not expose a complete inline CST.
- It does not lint prose style.
- It does not interpret raw value text or expand raw value data into a business RDF graph.
- It does not generate HTML, PDF, EPUB, or a static site.
- It does not replace Asciidoctor; it uses Asciidoctor as the official parser and resolver layer.

The model is designed for static analysis and source inspection. It is not a complete AsciiDoc implementation.

## Install

```bash
pnpm add asciidoc-abundant-tree
```

```bash
npm install asciidoc-abundant-tree
```

The package bundles its own copy of `@asciidoctor/core` (the version reported in the output's `<parser>` line), so it does not install Asciidoctor.js as a dependency and does not interact with a copy your project installs. The bundled copy carries a small patch that records which source lines the official reader consumed for each block and where every line came from; it does not change how Asciidoctor parses or converts a document.

## CLI

Try it without installing a project dependency:

```bash
npx asciidoc-abundant-tree path/to/file.adoc --format tree
```

```bash
asciidoc-abundant-tree <file.adoc>
asciidoc-abundant-tree <file.adoc> --json
asciidoc-abundant-tree <file.adoc> --format tree
asciidoc-abundant-tree <file.adoc> --format json
asciidoc-abundant-tree <file.adoc> --format adoc
asciidoc-abundant-tree <file.adoc> --format rdf12
asciidoc-abundant-tree <file.adoc> --format rdf12-json-ld
asciidoc-abundant-tree <file.adoc> --mode book-entry --document-root <root> --format json
asciidoc-abundant-tree --help
```

Default output is a pretty tree:

```text
<document mode="single-file" sourcePath="samples/reference-links.adoc">
    <parser name="@asciidoctor/core" version="4.4.0">
    children[]
        <section idOrigin="source" ids="section-basics" level=1 title="基础概念">
            <source>
                <sourceSpan>
                    <end column=10 line=19>
                    <start column=1 line=19>
            children[]
```

JSON output preserves the same object fields and omits `undefined` values:

```bash
asciidoc-abundant-tree docs/index.adoc --json > tree.json
```

ADOC output writes the parser input source directly to stdout. In single-file mode it returns the input file source; in book-entry mode it returns the include-expanded logical document:

```bash
asciidoc-abundant-tree samples/book-entry-demo/book.adoc \
  --mode book-entry \
  --document-root samples/book-entry-demo \
  --format adoc > book-expanded.adoc
```

RDF 1.2 output writes Turtle text directly to stdout:

```bash
asciidoc-abundant-tree docs/index.adoc --format rdf12 > projection.ttl
```

RDF 1.2 JSON-LD output writes the same graph as a JSON document for frontend consumers:

```bash
asciidoc-abundant-tree docs/index.adoc --format rdf12-json-ld > projection.jsonld
```

Book-entry mode parses an entry file and supported include directives into one logical document. It is always explicit:

```bash
asciidoc-abundant-tree samples/book-entry-demo/book.adoc \
  --mode book-entry \
  --document-root samples/book-entry-demo \
  --format json
```

When `--document-root` is omitted in book-entry mode, the CLI uses the current working directory. In single-file mode, `--document-root` does not change parser input construction; RDF output still uses it as the projection root.

The demo book keeps the entry file, included chapters, and an assets directory under one sample tree. Its JSON, pretty tree, and RDF 1.2 outputs expose origin `relativePath` values such as `chapters/01-overview.adoc` and `chapters/02-operations.adoc` instead of treating the entry file as the source for every node. Its `--format adoc` output is the same include-expanded logical source used by the parser.

Literal mode reads one file as written, for tools that model a file's own text: `include` lines are not expanded but become `include` nodes (carrying the block attributes written above them), both branches of `ifdef`/`ifndef` are read, `:leveloffset:` has no effect, and titles, attrlist values, xref targets and include targets keep their attribute references unexpanded. Every preprocessor directive is listed in the document's `directives`. Structure still comes from Asciidoctor, running on the bundled core with its `literal` switch on. To read many files in one process:

```bash
asciidoc-abundant-tree --serve --mode literal
```

Each stdin line is a request `{"path": "...", "text": "..."}`; each answer is one stdout line `{"path": "...", "document": ...}` or `{"path": "...", "error": "..."}`. The process exits when stdin ends and writes nothing to stderr; Asciidoctor's log is in the document's `toolDiagnostics`. Specified in book 09, chapter 13.

The CLI exposes only `rdf12` and `rdf12-json-ld` for RDF output. It does not accept `rdf`, `ttl`, or `turtle` as public format aliases.

## Library API

```ts
import {
	formatAbundantTree,
	parseAbundantTree,
	rdf12,
	serializeAbundantTreeToJson,
} from "asciidoc-abundant-tree";

const document = await parseAbundantTree({
	sourcePath: "docs/index.adoc",
});

const book = await parseAbundantTree({
	sourcePath: "samples/book-entry-demo/book.adoc",
	mode: "book-entry",
	documentRoot: "samples/book-entry-demo",
});

const literal = await parseAbundantTree({
	sourcePath: "docs/index.adoc",
	sourceText: "= Title\n\ninclude::chapter.adoc[]\n",
	mode: "literal",
});

const prettyText = formatAbundantTree(document);
const jsonData = serializeAbundantTreeToJson(document);
const projection = rdf12(document, {
	documentRoot: process.cwd(),
});

const graph = projection.graph;
const ttl = projection.ttl;
const jsonLd = projection.jsonLd;
```

Book-entry callers can register include resolvers for includes that select by something other than a file path, such as a symbol in a TypeScript file. A resolver claims targets by prefix and returns whole consecutive lines of a source file inside `documentRoot`, plus the line they start at; the lines get coordinates in that file just like a file include:

```ts
const book = await parseAbundantTree({
	sourcePath: "bookshelf/books/08-design/book.adoc",
	mode: "book-entry",
	documentRoot: ".",
	includeResolvers: [
		{
			// include::docloom:examples/replay.ts[symbol=replay,part=source]
			prefix: "docloom:",
			resolve: ({ target, attributes }) => {
				// Your own selector: find the declaration, widen it to whole lines.
				const { text, startLine } = selectWholeLines(target, attributes);
				return { text, origin: { path: target, startLine } };
			},
		},
	],
});
```

`attributes` are the include attributes as Asciidoctor parses them, the same an Asciidoctor include processor receives, so the bookshelf build and this parser can register the same selector. A blank positional attribute is `null`: the first one in `[,beta]`, the second one in `[beta,,gamma]`. A resolver that throws fails construction with `include.resolver-failed`; returned text that does not match its source leaves those lines without coordinates and reports `origin-map.selection-mismatch`.

`parseAbundantTree` reads only the supplied source file. Interdocument xrefs keep their raw target, the document and selector they name, and the official href, but this package does not open the referenced `.adoc` file.

Browser tools that already hold AsciiDoc source text can use the browser-safe subpath:

```ts
import { parseAbundantTreeFromSource } from "asciidoc-abundant-tree/browser";

const document = await parseAbundantTreeFromSource({
	sourceText,
	sourcePath: "document.adoc",
});
```

`parseAbundantTreeFromSource` is the `sourceText -> AbundantDocument` API. `sourcePath` is a source identity and display coordinate for diagnostics, source surfaces, and frontend views; when omitted, it defaults to `document.adoc`.

Frontend graph and projection tools, including `projection-teacher` style consumers, should treat `AbundantDocument` as the upstream fact object. Graphs, teaching views, audits, and other projections are downstream derived data.

The public `rdf12(document, options)` call returns one projection result containing `graph`, `ttl`, and `jsonLd`. The `graph` is the project-owned RDF 1.2 graph model; the Turtle 1.2 text in `ttl` preserves RDF 1.2 reifier semantics by writing `rdf:reifies` objects as triple terms, not string literals. The JSON-LD text in `jsonLd` preserves the same triple-term structure with explicit `rdf12:TripleTerm` objects. The projection is for source-aware query contracts: it records heading slices, xref edge evidence, direct field predicates, and opaque raw value text, but it does not lint documents, validate cross-file targets, or interpret raw value content.

## Object Layers

The output separates authored source facts from official Asciidoctor facts.

Source-layer fields describe the file surface: raw text, source line, line span, source span, syntax, target, label, IDs, roles, attributes, metadata span, and content span.

Official-layer fields describe Asciidoctor results: context, node name, href, resolved ID, resolved type, and reftext.

The separation matters. Raw xref targets are not overwritten by official bindings, and official xref data is not inferred from ordinary links in converted HTML. An xref exists where Asciidoctor's own substitution recognizes one, so passthroughs, escapes, attribute references, and fragments read the way Asciidoctor reads them; the parser only locates each one in the source, and the occurrence carries the facts of the xref node Asciidoctor created at that position.

## Example Tasks

List the xrefs that name another document:

```ts
import { parseAbundantTree } from "asciidoc-abundant-tree";

const document = await parseAbundantTree({ sourcePath: "docs/index.adoc" });

for (const xref of document.xrefOccurrences) {
	if (xref.scope === "external") {
		console.log(
			`${xref.document}#${xref.selector ?? ""} at line ${xref.sourceSpan?.start.line}`,
		);
	}
}
```

Inspect target kinds:

```ts
import { parseAbundantTree } from "asciidoc-abundant-tree";

const document = await parseAbundantTree({ sourcePath: "docs/index.adoc" });

const byKind = new Map<string, number>();
for (const target of document.targets) {
	byKind.set(target.targetType, (byKind.get(target.targetType) ?? 0) + 1);
}

console.log(Object.fromEntries(byKind));
```

## Development

```bash
pnpm install
pnpm test
pnpm test:coverage
pnpm typecheck
pnpm lint
pnpm build
pnpm pack:check
```

Run the CLI from source:

```bash
pnpm dev samples/reference-links.adoc
pnpm dev samples/reference-links.adoc --json
pnpm dev samples/reference-links.adoc --format rdf12
pnpm dev samples/book-entry-demo/book.adoc --mode book-entry --document-root samples/book-entry-demo --format json
```

The source-range patch for `@asciidoctor/core` lives in `patches/` and is applied by pnpm (`patchedDependencies` in `pnpm-workspace.yaml`). What it records, why it is bundled, and how to carry it to a new Asciidoctor.js release are specified in the parser spec (`bookshelf/books/09-asciidoc-abundant-tree-parser-spec`, chapter 7 "官方读进的范围" and chapter 11 "带出处的 core").

Maintainer notes — gates, releasing, and comparing a change against the previous version — live in [`maintenance/`](./maintenance/index.md).

## Release State

The package is usable for single-file source analysis, explicit book-entry include graphs, xref/target auditing, and RDF 1.2 heading projection. The object model and RDF vocabulary are intentionally small and conservative. Prefer pinning a minor version in production workflows and checking the JSON and RDF shapes against your own fixtures before relying on it for large document systems.

The GitHub Actions publish workflow runs on `v*` tag pushes, publishes to npm with provenance, and creates a GitHub Release from `CHANGELOG.md` when the release does not already exist.

## License

Apache-2.0. See [LICENSE](./LICENSE).

## Changelog

See [CHANGELOG.md](./CHANGELOG.md).
