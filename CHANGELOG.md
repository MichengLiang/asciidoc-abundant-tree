# Changelog

All notable changes to this project are documented in this file.

This project uses semantic versioning after `0.1.0`.

## 0.9.4 - 2026-12-21

### Added

- `inlineLiteralOccurrences` on every document, in every mode: each inline monospace (`` `text` ``, ` ``text`` `) and inline passthrough (`+text+`, `++text++`, `+++text+++`, `$$text$$`, `pass:[text]`) Asciidoctor recognizes, with its `syntax`, the written `raw` and `sourceSpan`, and `content`, the unwrapped text with its own `raw` and `sourceSpan`. A reader that hands prose to another convention can hide quoted text with it, and take the unwrapped value of a field written as a literal. Recognition is Asciidoctor's, as for xrefs and anchors: the scanner proposes candidates with Asciidoctor 4.4.0's own patterns, and a candidate counts only when the probe sees Asciidoctor start it at its start sentinel and end its content at its end sentinel. Monospace Asciidoctor recognizes that no candidate matches is reported as `inline-literal.without-source` instead of being guessed (book 09, chapter 8).
- `headingSpan` on sections and on the document title, in every mode: the lines the heading itself takes, one for `= Title` and `## Title`, two for a two-line title with its underline, without the metadata above. Content starts on the next line. How many lines is Asciidoctor's own reading: the bundled core patch records the last line it consumed for the heading (`sourceRange.headingEnd`), so nothing recognizes headings a second time on the source line (book 09, chapters 5 and 7).
- `titleSpan` also for `##` titles, two-line titles and the document title; only `=` section titles had it.
- Literal mode: `governs` on `ifdef`, `ifndef` and `ifeval` directives, the lines that are there only when the condition holds: the line itself for a one-line conditional, the lines up to the matching `endif` for a block, the end of the file when it is never closed. Omitted when no line is in between, or when the directive is malformed. The pairing is Asciidoctor's own conditional stack, which does not depend on whether a condition holds (book 09, chapter 13).

### Changed

- Literal mode: malformed, mismatched, unmatched and unterminated conditional directives are reported in `toolDiagnostics`, as Asciidoctor reports them in the other modes.

### Fixed

- An unterminated delimited block inside a list item, a description or a markdown quote was logged to the console, past the logger: Asciidoctor creates the reader for that content without its document. It is now reported like any other log message, at the line the block starts on.
- Anchors written on the document title are in `anchorOccurrences`, as they are for a section, in every mode: at its end, in the middle, as `anchor:id[]`, or `[[id]]` on the line above. Only the title line's xrefs were scanned, and only when it was written with `=`; a `#` or two-line document title is now scanned too. An anchor in the middle of the title is also a target. A trailing anchor overridden by an ID written above is an occurrence but not a target: Asciidoctor takes it off the title and drops it, so nothing links to it (book 09, chapter 8).

Compared with 0.9.3: 3268 `.adoc` files read in literal mode, and aat's own books 06–12 in book-entry mode, give the same documents apart from the added fields, and the RDF projections of those books are byte-identical. None of these files writes an anchor on its document title.

### Note for TypeScript users

`AbundantDocument` has a new required field, `inlineLiteralOccurrences`: code that builds an `AbundantDocument` by hand needs it, an empty array will do. `InlineLiteralOccurrenceNode` joins the `AbundantNode` union, so an exhaustive `switch` over `kind` needs the new case; the parser puts these nodes only in that field, never among `children`.

## 0.9.3 - 2026-12-10

### Fixed

- A custom ID written for the document title (`[#quick-ref]` above `= Title`, or `= Title [[quick-ref]]`) is now in the model and the graph: the title has `ids` and `metadata` like a section, the ID is a `section` target in the catalog, and the RDF projection gives the document title node `aat:addressLabel` and `aat:metadataStartLine`/`aat:metadataEndLine`, so `xref:quick-ref[]` binds to it. The ID follows Asciidoctor's header rule: the last ID written above wins over a trailing anchor. Same in every mode (book 09, chapters 5 and 8).

Every document with a title now carries `title.ids` (often empty) in JSON. Projections of aat's own books 06–12 are identical to 0.9.2 triple for triple: none of their titles has an ID.

## 0.9.2 - 2026-12-10

### Fixed

- A block's `ids` hold only the ID Asciidoctor recognizes, the last one written in its metadata, in every mode: `[[a]]` then `[#c]` above a listing gives `c` only, as on the page, where `a` anchors nothing. Before, both were handed out and the RDF projection gave `a` an address label (book 09, chapter 8).
- Literal mode: an include before the document title is recorded and taken out, as Asciidoctor replaces it there; `= Title` stays the document title instead of becoming a level-0 section. A file with no document title keeps its includes as blocks (the bundled core patch changes for this).
- Literal mode: the include in a one-line conditional (`ifdef::x[include::y.adoc[]]`) is an `include` node; it used to fall back to a paragraph. Target and attributes come from the directive the patch recorded, not from the source line.
- Literal mode: a trailing `[[id]]` in a symmetric title (`== Title [[id]] ==`) is the section's ID, read on the title as Asciidoctor does.
- Literal mode: `roles` and `options` follow Asciidoctor's order: `role=` before the shorthand roles (`[.a, role=b]` gives `b`, `a`), `opts=` before the shorthand options.
- `--serve --help` printed nothing and waited for stdin; it now prints the usage.
- The browser entry exports the literal-mode types (`IncludeNode`, `DiscreteHeadingNode`, `DirectiveNode`, `IncludeAttributes`) that the `AbundantNode` union already uses.

### Changed

- A literal-mode document is not projected to RDF 1.2: `rdf12()` throws for it and `--mode literal` rejects `--format rdf12` and `rdf12-json-ld`. The projection rules of book 06 work on the evaluated document; written attribute references and missing generated IDs give meaningless labels.
- In literal mode a directive's `sourceSpan` covers only its recorded text (a one-line conditional records the include inside it with its own columns), and an `include` node's `raw` is that recorded text instead of the whole source line.

Projections of aat's own seven books (06–12) in book-entry mode are identical to 0.9.1, triple for triple and in the object model: none of them has a block with two IDs written.

### Note on 0.9.1

0.9.1 added `IncludeNode` and `DiscreteHeadingNode` to the `AbundantNode` union. TypeScript code with an exhaustive `switch` over `kind` needs the two new cases; single-file and book-entry documents never contain them.

## 0.9.1 - 2026-12-10

### Fixed

- Xrefs inside a listing or literal block whose `subs` include macros (`[subs=+macros]`, `subs=normal`) are now found: whether a block's text is scanned follows the block's actual substitutions instead of its kind (book 09, chapter 7).
- `[[[id]]]` outside a bibliography list is an inline anchor, as Asciidoctor converts it (`[` + anchor `id` + `]`); it used to be skipped (book 09, chapter 8).
- The CLI did nothing when run through a symbolic link (as `pnpm`'s `link:` installs it): it now compares real paths to decide whether it was run directly.

Projections of 19 real books in book-entry mode are identical to 0.9.0 triple for triple. Their object models differ only by four inline anchors in book 09, written as `[[[id]]]` inside backticks, which the second fix now reads; their IDs were already address labels of the same heading.

### Added

- Literal mode: `parseAbundantTree({ sourcePath, sourceText, mode: "literal" })` and `--mode literal` read one file as written. Includes are not expanded: an include line in the body becomes an `include` node (`line`, `raw`, `target`, `attrlist`, and the `metadata` written above it); conditional directives are recorded and both branches are read; `:leveloffset:` is recorded and has no effect; titles are the official raw titles, a section's `ids` are the IDs Asciidoctor recognizes (see below), attrlists also give `style` and `options` without substituting attributes, description lists stay in the section's children instead of becoming `descriptionMetadata`, and every directive is listed in the document's `directives`. Values Asciidoctor evaluated (converted titles, substituted attribute values, generated IDs, xref `refid`/`href`) are not handed out. Asciidoctor's log goes to `toolDiagnostics`. The bundled core patch gains a `literal` load option (off by default; with it off, 21 books still convert to HTML byte-identical to the official core). Specified in book 09, chapter 13.
- In literal mode every discrete heading (`[discrete]`, `[float]`) is a `discreteHeading` node in its block sequence (`title`, `line`, the author's `ids`, `metadata`, `span`), with or without an ID; and an `include` node, like every `include` entry in `directives`, carries `target` and `attributes`: the bracket text split by Asciidoctor's `parseAttributes` without substituting attributes (positional ones keyed `"1"`, `"2"`; `opts=` read as `<name>-option`, as Asciidoctor does).
- In literal mode a section's, a discrete heading's and the document title's `ids` are the IDs Asciidoctor recognizes: the last ID written above the title (a later one overrides an earlier one, so `[[a]]` then `[#c]` gives only `c`), plus a trailing `[[id]]` on a section or discrete heading; the document title gets `ids` too. A description list item's `span` ends at the last line Asciidoctor read for it, including blocks attached to or nested in its description.
- `asciidoc-abundant-tree --serve --mode literal` reads one `{"path", "text"}` request per stdin line and answers each with one stdout line `{"path", "document"}` or `{"path", "error"}`, so a batch of files pays Node's start-up once.

## 0.9.0 - 2026-12-07

### Changed (breaking)

- A section's `span` and `source` in the object model are its heading slice in both parse modes: from the heading's metadata up to where the next heading slice starts, without its subsections. In single-file mode they used to cover the whole section including every subsection, so `source.raw` repeated the text of all children. The whole section is what `children` describes. A section used as a target has its `sourceSpan` follow suit. Specified in book 09, chapter 5, and book 06, chapter 3.
- In book-entry mode, a section's and a section target's `source.sourceSpan` is the slice's line and column range instead of the heading text (the heading position stays in `titleSpan`), so `raw`, `span` and `sourceSpan` describe the same slice, as book 09 chapter 6 requires.
- The document title has a real heading slice. In book-entry mode its `raw` in the graph is the entry file's text from the title (or the metadata before it) up to the first section, including the header attributes and include directive lines, instead of a synthesized `= Title` line; its `aat:endLine` changes accordingly and it gains `aat:contentStartLine`/`aat:contentEndLine`. Projections of 21 real books differ from 0.8.3 only in these six triples of the document title node per book.
- The RDF projection no longer reads the source text or assembles `raw` itself: heading slices come from the tree. The `rdf12` option `sourceText` is used only for the provenance digest. A heading without a slice (a hand-built document) is still projected with its title, level and address, but without `aat:raw`.
- Single-file mode: a file without a document header (a chapter file starting with `==`) no longer gets a fictitious document heading named after its first section, which pushed every address one level deeper (book 06, chapter 4 forbids it). The last heading's `aat:endLine` no longer counts the empty string after the file's final newline.
- Block and section metadata lines come from the lines the official reader consumed as metadata, recorded by the bundled core patch, instead of aat scanning backwards from the block and guessing whether a `.Title` across a blank line is a block title. Projections of 21 books are unchanged by this.

### Fixed

- The document title's line comes from where Asciidoctor read the header. A document starting with comments or blank lines no longer reports the title on line 1 with a range covering it, and xrefs in such a title are found on the right line.
- A section title ending with an anchor (`== Braised pork [[hongshao]]`) no longer keeps `[[hongshao]]` in its headline, and its ID is the author's: the graph uses `aat:addressLabel` instead of `aat:generatedAddressLabel`. The headline is Asciidoctor's unsubstituted title, which also gives two-line (setext) titles their written headline.
- The document title's heading slice starts at the metadata written before the title (`[#quick-ref]`), as book 06 chapter 3 says for every heading.

### Upgrading

- If you read a section's `span` or `source.raw` from the JSON as the whole section, walk `children` instead, or read the source lines from the section's own slice start to the end of its last descendant. A section's own text (heading, metadata and body before its first subsection) is now exactly `source.raw`.
- If you located a book-entry heading by `source.sourceSpan`, use `titleSpan` for the heading text.
- Queries over the graph need no change apart from the document title's `aat:raw`, `aat:endLine` and the new content lines.

### Known limitations

- A custom ID written before the document title (`[#quick-ref]` above `= Title`) is not in the target catalog and is not the title's address label (asciidoc-abundant-tree#035; already the case before).
- Description list field values are still read from the source by aat's own continuation rules rather than from the official reader's list item range (asciidoc-abundant-tree#034); this waits for the book-entry single-pass redesign, as does the conditional limitation below.
- In book-entry mode, conditionals that depend on attributes set inside the document are evaluated as if the attribute were unset (unchanged from 0.8.3; book 10, chapter 4 「条件指令的已知限制」).

## 0.8.3 - 2026-12-07

### Changed

- aat bundles its own copy of `@asciidoctor/core` 4.4.0 and no longer installs it as a dependency; `@asciidoctor/core` is a development dependency only, and a copy your project installs is not affected. The bundled copy carries a small patch that records which source lines the official reader consumed for each block, the closing delimiter it recognized, and where every line came from; it does not change how Asciidoctor parses or converts (21 books convert to byte-identical HTML with and without it). The package grows from about 177 kB to about 561 kB. Specified in book 9, chapter 7 「官方读进的范围」 and chapter 11 「带出处的 core」.
- Block end lines, delimited blocks and list item text ranges now come from what the official reader read instead of aat's own re-implementation of Asciidoctor's reading rules, and book-entry line origins come from the reader's per-line origins instead of pairing aat's own include expansion with the reader output. Projections of 21 real books are identical to 0.8.2 triple for triple; the object model differs only by the fix below.

### Fixed

- `descriptionMetadata` of a heading whose description ends with a nested list now covers the list's last item; it stopped one item short.
- Book-entry mode no longer shifts lines when an included file or the entry file contains `ifdef::`/`ifndef::`/`ifeval::` blocks: excluded text no longer appears, body text is no longer duplicated, and xrefs are no longer reported twice. Selected includes whose selected region contains a conditional keep exact coordinates instead of degrading.
- A selected include whose target file starts with another include is no longer reported as selecting no lines, and keeps its selection on the line origins.

### Known limitations

- In book-entry mode, conditionals that depend on attributes set inside the document (a `:flag:` entry in the header or body) are evaluated as if the attribute were unset, unlike a direct Asciidoctor render; attributes passed through the `attributes` option are unaffected. This is a limit of building the logical document before parsing it, and was already the case in 0.8.2. Book 10, chapter 4 「条件指令的已知限制」.

## 0.8.2 - 2026-12-06

### Changed

- The parser runs on `@asciidoctor/core` 4.4.0 (dependency range `^4.4.0`, was `^4.1.1`); `parser.version` reports `4.4.0`. Projections of 21 real books (this repository's bookshelf and five other shelves) are identical to 0.8.1 triple for triple, and the object model differs only in `parser.version`. Projection is about 5–15% faster.

### Fixed

- Selected includes (`lines=`, `tag=`, `tags=`) in book-entry mode follow the Asciidoctor.js 4.4.0 Reader again, so every selected line keeps its source coordinate. A selection that reaches the end of a file ending with a newline no longer includes an extra empty line (asciidoctor.js#1898); a line number that is not a number counts as 0, so `lines=x..3` selects nothing; trailing empty entries are dropped (`lines=1;3;` is lines 1 and 3); and an empty `lines=` is still a selection that includes the whole file, taking precedence over `tag`. `lines=1_0` still selects line 1, as Asciidoctor.js does. Specified in book 10, chapter 4.
- A callout list's source location comes from Asciidoctor, which reports its first item since 4.2.0 (asciidoctor#4892); aat's own correction is removed. The coordinate corrections for blocks inside Markdown-style quotes and for table cells after line comments stay: upstream closed asciidoctor#4891 and #4893 without changing them. Book 9, chapter 7.

## 0.8.1 - 2026-11-02

### Fixed

- A section's style is in the object model again, on its official layer: `section.asciidoctor.style` is Asciidoctor's style of the section (`preface` for `[preface]`, `appendix`, `colophon`, …), and is absent when the section has none. 0.8.0 removed the positional style from `metadata.attributes`, but a section had no other place that carried it, so a renderer telling a preface or an appendix apart could no longer read it. The value comes from the section's `style` attribute, where Asciidoctor.js 4 keeps it (`getStyle()` is null on sections); a named `style=` gives the section that style too, as Asciidoctor reads it. The graph is unchanged. Specified in book 09, chapter 5.

### Upgrading

- Correction to the 0.8.0 Upgrading note, which said to read a positional style from "the node's `style`": a section has no `style` field. For a section, read `section.asciidoctor.style`; for a listing or another block, read the block's own `style` and `language`.

## 0.8.0 - 2026-11-02

### Changed (breaking)

- An attrlist's `attributes` in the object model holds only what Asciidoctor treats as named attributes. The style derived from the first positional attribute (`preface` in `[preface]`, `source` in `[source,ts]`) and the language derived from the second (`ts`) are no longer copied into `attributes.style` and `attributes.language`; they stay on the block or heading as `style` and `language`. A bare `for` or `forSelector` marker in the positional attributes (`[source.配方,json,for]`) is no longer `attributes.for = true`: it is listed in the new `markers` array of the metadata node. A named `style=…` or `for=…` is still a named attribute.

### Fixed

- A positional attribute no longer becomes a heading field. `[preface]`, `[appendix]`, `[bibliography]` and the like gave the heading a `field:style` with field evidence whose `aat:fieldName` was `style`, a name the author never wrote; `[.dish, for]` on a heading gave `field:for "true"`. Only named attributes become fields, as book 06 chapter 2 「标题头部属性」 says; `[.dish, style=炖]` still gives `field:style "炖"`. A heading's remaining field evidences keep their order and are renumbered from 0. (asciidoc-abundant-tree#031)

### Documentation

- Books 06, 09 and 12 state when Asciidoctor reads an xref target as a document path: in the macro form, a target without `#` that ends in `.adoc`, or whose last `.` is not followed by `/`, is a path. `xref:版本 v1.2[]` therefore points to a document named `版本 v1.2` and binds no heading; aat keeps that reading. To reference a heading whose text contains `.` or `#`, write `xref:#版本 v1.2[]`, `xref:#上级::版本 v2.0[]` or `xref:#C# 入门[]`: a leading `#` always means an address in this document. The `<<…>>` form only treats `.adoc` targets as paths. Behavior is unchanged; a contract test pins these readings. (asciidoc-abundant-tree#033)

### Development

- `pnpm lint` and `pnpm format` honor `.gitignore`: generated and cached files that git ignores (such as a `.docparts_cache/` written at the repository root) are no longer linted, and `biome.json` only lists tracked files that should not be linted.

### Upgrading

- Consumers of the object model that read `metadata.attributes.style` or `metadata.attributes.language` for a positional style or language read the node's `style` and `language` instead; consumers that read `attributes.for === true` or `attributes.forSelector === true` read `markers`. Graph consumers that queried `field:style` to find preface or appendix headings no longer find them that way.

## 0.7.0 - 2026-11-01

### Added

- Every heading field has field evidence, an `aat:FieldEvidence` that `rdf:reifies` the field triple (`<<( :heading-5 field:难度 "中" )>>`) and records what the triple loses: `aat:fieldName`, the field name as the author wrote it (the predicate is its transliteration, so a consumer can match fields by name without reimplementing it); `aat:surface`, which surface the field was written on — `attrlist`, `description-list` or `heading-inline` (`hmeta:`); `aat:fieldOrder`, its 0-based source order within the heading (attrlist, then the description list, then `hmeta:` macros); and `aat:relativePath`, `aat:startLine`, `aat:endLine`, the file and lines it was written on, which in a book-entry document may be an included file. The same name and value written twice still give one field triple, reified by two evidences. The evidence IRI is `field-evidence-<documentOrder>-<fieldOrder>`; roles, complex properties and xref fields get no evidence. Field triples themselves are unchanged. Specified in book 06, chapter 6 「字段证据」.

### Fixed

- In a book-entry document, a block or heading metadata node's `source` layer is the file and line the author wrote it on, recovered through the line origin as book 10 chapter 7 requires. Before, it held the line of the logical document (after include expansion) and no path; a metadata line that cannot be traced back (a generated line) now keeps only its `raw`.

## 0.6.1 - 2026-10-31

### Fixed

- In a book-entry document, an xref to a file included into the book is an xref inside the book, as Asciidoctor reads it: `xref:chapters/b.adoc#乙[]` binds `乙` in the book's own label space, gets an `aat:targetHeading`, and its `aat:officialHref` is `#乙`, no longer `chapters/b.html#乙` with `aat:targetDocument`. Includes nested inside chapters count too. aat expands includes itself and then parsed the logical text as a new document whose `catalog.includes` was empty; the logical document now carries the table Asciidoctor recorded while expanding the includes. Paths are read from the entry document's directory, as Asciidoctor reads them: `xref:b.adoc#乙[]` written in `chapters/a.adoc` still points to another document.
- An xref to the current document without a fragment (`xref:book.adoc[]` in a single file, or `xref:chapters/b.adoc[]` to an included chapter) points to the document itself, as Asciidoctor renders it (`#`). It has no `aat:targetSelector` and binds no heading; before, the whole path was used as a selector and could bind a heading that happened to carry that text.

## 0.6.0 - 2026-10-31

### Added

- Every type that appears in a public signature can be imported by name from the package entry: `Rdf12Options`, `Rdf12Projection`, `Rdf12Graph`, `Rdf12TriplePattern`, `Rdf12Triple`, `Rdf12Term`, `Rdf12IriTerm`, `Rdf12LiteralTerm`, `Rdf12TripleTerm`, `Rdf12PrefixMap`, `Rdf12NodeIndex`, `Rdf12NodeIndexEntry`, and the node types `NodeBase` and `UnknownNode` (also from `./browser`). Before, users could only reach them through `Parameters<typeof rdf12>[1]` or `Rdf12Result["graph"]`. `Rdf12PrefixMap` is now a named object type instead of `typeof` an internal constant.

### Fixed

- A block or heading attrlist is split the way Asciidoctor splits it, so only what Asciidoctor treats as a named attribute becomes one, and a field. In `[.dish, 难度=中, 葱、姜=多, a.b=1]`, `葱、姜=多` and `a.b=1` are positional attributes (their names do not match Asciidoctor's attribute name rule) and no longer turn into `field:葱、姜` and `field:a.b`. Commas inside quotes no longer split a value (`[cols="1,2"]` was read as `cols` = `"1`), and a quoted value no longer keeps its quotes. `#id` and `.role` are read only from the first positional attribute, as Asciidoctor does; before, `[source,ts,#late-id]` gave the block the ID `late-id`. Values are kept as written: attribute references in them are not expanded.
- Block metadata attaches the way Asciidoctor attaches it: blank lines, line comments, block comments and attribute entries between a metadata line and its block no longer break the attachment, and metadata separated from a block by another block belongs to that other block. A block title written above a blank line now belongs to the next block, so the xrefs in it are recognized and the block's metadata starts at that line. A title-like last line of a paragraph (`.Foo` right after its text) stays with the paragraph, as in Asciidoctor; a block title reached across blank lines is taken only when Asciidoctor gave the block that title.
- Inline anchors are recognized the way xrefs are: an anchor counts only where Asciidoctor's conversion hands it to `convert_inline_anchor` (type `ref`, or `bibref` for a bibliography entry). Anchors written inside `+++…+++` and `pass:[]` are no longer collected, nor made into targets or address labels; anchors in list items, descriptions, table cells and block titles still are. A block anchor on its own line and a trailing `[[id]]` in a section title count when Asciidoctor registered the block under that ID. In a book-entry document, identical anchors written at the same line and column of different included files are no longer merged into one: duplicates are dropped before the occurrences are mapped back to their files, as for xrefs.

## 0.5.0 - 2026-10-31

### Removed (breaking)

- The animation YAML export is gone: `exportAnimationYaml`, its option and result types, the `animation-yaml-export` bin and the `export:animation-yaml` script. It turned projection facts into one particular adaptation format, which is a downstream reading of the graph, not part of a projector; nothing in use called it any more. `yaml`, which only it needed, is no longer a runtime dependency.

## 0.4.0 - 2026-10-31

### Changed (breaking)

- A heading node's IRI is `<document IRI>#heading-<N>`, `N` being its `aat:documentOrder`, and `aat:name` is gone. In 0.3.0 the IRI was the shortest address that only this heading owned, which made the projector decide which headings counted as duplicates and number the ones it could not tell apart (`-1`, `-2`); a heading's IRI also changed whenever another heading with the same headline appeared elsewhere. Authored text now only appears as labels on the node, and consumers find headings by querying those labels, not by reading IRIs.
- Every address path of two or more segments is written as `aat:addressPath` (`红烧肉::火候`, `家常菜谱::红烧肉::火候`), so the heading label space is the values of four predicates on the graph: `aat:headline`, `aat:addressPath`, `aat:addressLabel`, `aat:generatedAddressLabel`. `Rdf12Projection` loses `labelCatalog`; bind a selector by matching it against those four predicates.
- All resources live directly under `<document IRI>#` again: `/projection#` is gone, since no authored text is left in a local id to collide with `source` or `projection`. `Rdf12Projection` loses `headingNamespace`.
- An xref whose selector has several owners in the label space is bound to all of them: its edge evidence carries one `aat:targetHeading` per owner, the graph asserts one relation triple per owner, and the edge evidence `rdf:reifies` all of them (one reifier may reify several propositions, RDF 1.2 Concepts §1.5). `aat:candidateHeading` is gone, and so is the selector-binding module's bound / unresolved / ambiguous result: whether one reference may point at several headings is the book's convention, and a downstream check counts `aat:targetHeading` per edge evidence. Before, such an xref got `aat:candidateHeading` and no relation at all.
- A heading complex property whose `for=` selector has several owners is written to every one of them, all pointing at the same raw value object with one `aat:forSelector`; before, it was dropped.
- A named xref attribute whose value matches the id of several source value blocks gets one raw value object per block, each with `aat:sourceValueId`; before, it fell back to a string literal. A value that matches no block is still a literal.
- Turtle output declares the empty prefix `:` as `<document IRI>#` instead of writing `@base`, so resources read `:heading-3`, `:xref-edge-l8-c8-o0`; JSON-LD writes full IRIs and no longer carries `@base`.

### Fixed

- A heading whose headline expands to an empty string (`== {empty}`) had no name in 0.3.0 and was dropped from the graph, together with the source heading of every xref it contains. It is a heading node again, with an empty `aat:headline`.

## 0.3.0 - 2026-10-31

### Changed (breaking)

- Field predicates move to their own namespace, `field:` (`https://micheng.dev/ns/asciidoc-field#`), and carry the field name as the book writes it: `难度` is `field:难度`, `status` is `field:status`. Only characters an IRI cannot carry (space, `"`, `#`, `%`, `<`, `>`, `[`, `\`, `]`, `^`, backtick, `{`, `|`, `}`, control characters, code points outside `ucschar`) are percent-encoded, and `%` always is, so one percent-decoding returns the name. Before, ASCII-identifier names were `aat:<name>` and every other name was `aat:field-<encodeURIComponent(name)>`: a query written with the book's own word (`?h 字段:落点 ?v`) matched nothing, and a book field named `role`, `rel` or `headline` shared a predicate with the projector's own vocabulary. A heading's `.role` stays `aat:role`; a field named `role` (`role:: recipe`, `hmeta:role[...]`) is now `field:role`.
- A `rel` value that is neither an absolute IRI nor a known CURIE becomes a `rel:` predicate under the same rule: `rel=依据` is `rel:依据`, `rel="依 据"` is `rel:依%20据`. Only an empty `rel` leaves the edge evidence with `aat:rel` and no relation triple; non-ASCII relation words used to get no relation triple at all.
- The animation YAML export reads fields from `field:` only.
- Whether an xref exists, and what it points to, now comes from Asciidoctor's own substitution: the parser hands each text the official node substitutes back to that node with a sentinel before every `xref:` and `<<`, and keeps the ones Asciidoctor turns into xrefs. Xrefs inside `pass:[…]`, `+++…+++`, `$$…$$` and `+…+` passthroughs, and escaped `\xref:` / `\<<`, are no longer collected; `xref:` targets with spaces are; `xref:#id[]` and `<<#id>>` address `id`; attribute references in targets are expanded with the value at that position; `xref:other#x[]` names another document, as Asciidoctor reads it. Xrefs in the credit line of an air quote or markdown quote are collected, since Asciidoctor substitutes that line. Labels and named attributes are split by Asciidoctor's rules, keeping the written values (`label with = sign` stays a label).
- `XrefOccurrenceNode` gains `selector` (the written target with attribute references expanded and the document part cut off; this is what binds) and `document` (the document part of an xref that names another document), and loses `targetKind`. `scope` is `local` or `external` only: the object model records Asciidoctor's facts and no longer concludes `unresolved`; whether a reference holds is decided by binding the selector in the RDF projection. The official layer gains `refid`, `path`, and `fragment`, and has `resolvedId` only when Asciidoctor found the target.
- RDF: `aat:targetSelector` holds the selector rather than the written target, and an xref naming another document carries `aat:targetDocument` and is not bound in this document.
- The official layer's `reftext` (RDF `aat:officialReftext`) is the text of the link Asciidoctor renders, with markup removed: `` xref:x[`100_body` 与 `200_lab`] `` gives `100_body 与 200_lab`, where it used to keep the written backticks.
- An xref that Asciidoctor expands from an attribute value has no source text; it is reported as an `xref.without-source` warning instead of an occurrence.
- A heading is addressed by its headline as written, by any `::`-joined suffix of its headline path (`xref:红烧肉::火候[]` reaches the 火候 under 红烧肉 when several headings are called 火候), and by its custom or generated ID. Selectors, including heading complex property `for=` values, match these addresses as whole strings, so a headline that itself contains `::` (`std::vector`) is still its own address.
- A heading node is named after its address: its IRI is the document IRI, `#`, and the shortest address that only this heading owns in the whole label space, transcribed by the same rule as field names (`<#炒糖色>`, `<#红烧肉::火候>`, `<#It's%20A%20&%20B%20--%20C>`). Without such an address it takes its own custom ID, and siblings that share a headline under one parent are numbered `-1`, `-2`. The name is also emitted as `aat:name`. Before, heading IRIs were `#heading-l<line>-o<ordinal>` and moved with every edit above them.
- The document IRI is `urn:aat:doc:` plus the source path relative to `documentRoot` (with `?` written `%3F`) instead of the SHA-256 of that path, and `Rdf12Projection` gains `headingNamespace` (`<document IRI>#`). Resources the projector names itself (source, projection, activity, source files, xref edge evidence, raw value objects, JSON-LD statements) move to `<document IRI>/projection#`, so a heading called `Source` no longer shares an IRI with the provenance source.
- Headlines (`aat:headline`, `SectionNode.title`, the document title's `text`) are the source text with attribute references expanded and inline markup kept, not Asciidoctor's converted title: `It's A & B -- C` used to be stored as `It&#8217;s A &amp; B&#8201;&#8212;&#8201;C`, and a reference written with the headline did not bind. The converted title stays in the official layer's `reftext`.
- Turtle output starts with `@base <document IRI>` and writes heading nodes as `<#name>`; JSON-LD carries `@base` and writes heading nodes as `"#name"`.
- The animation YAML export orders the targets of one relation by where their xrefs are written, not by the IRI order of the matched triples, so the first `located-at` target is still the scene's environment.

### Fixed

- Identical xrefs written at the same line and column of different included files were collapsed into one in book-entry mode, because duplicates were removed after the coordinates were mapped back to each file.

## 0.2.6 - 2026-10-23

### Fixed

- Xrefs in ordered, unordered and callout list items carry Asciidoctor's binding (`href`, Asciidoctor's reftext). List items are not nodes in the tree, so nothing requested a binding for them; such xrefs had only the target aat resolved itself, and in the RDF projection their `officialReftext` was the target's title instead of the text the reader sees. Across the 16 books checked, xref edges without `officialHref` went from 131 to 0; where the xref is written with text (`xref:id[text]`), `officialReftext` is now that text.
- A description list's span ends at the last line of its last descendant block. A multi-line paragraph, listing, example or other block attached with `+` under the last description used to fall outside the span after its first line.

## 0.2.5 - 2026-10-22

### Fixed

- A description is read the way Asciidoctor reads it, and its source span covers its whole text. A description written on the term line (`Term:: text`) folds the paragraph directly below it, after Asciidoctor has read off block metadata there (a `.Title` line, an `:attr: value` entry, line comments); a description under a bare term (`Term::`) starts at the first non-blank line, even after blank lines. Xrefs on those continuation lines used to be lost entirely when the description was the last in its list, came after a comment or attribute entry, followed a blank line, or was indented; they now hang under their description.
- The block title Asciidoctor reads off and discards between a term line and its folded paragraph no longer produces an occurrence. Description lists are no longer scanned as a whole; terms and descriptions each scan their own text.
- In an indented continuation of a description written on the term line, a `//` line is text, as Asciidoctor reads it (that paragraph does not skip line comments); its xref produces an occurrence.
- A term is split from its description where Asciidoctor splits it: `std::string:: text` has the term `std::string`, not `std`. A heading field value whose first line held such a `::` used to start in the middle of that line.
- In book-entry mode, the xrefs and anchors on a term line are attributed to the term and the description by comparing source coordinates. They used to be compared across logical and source coordinates and dropped, so these xrefs had no Asciidoctor binding (`href`, Asciidoctor's reftext); in the trestlework design book, xrefs with an `href` went from 353 to 712 of 758.
- In book-entry mode, terms and descriptions carry `source.raw`, cut at their columns as in file mode.

### Changed

- In book-entry mode, a heading field key whose term has inline markup is the term's source text, as in file mode and as specified (`` `100_body` ``, not `100_body`). The `field-` predicate IRIs in the RDF projection change accordingly.

## 0.2.4 - 2026-10-22

### Fixed

- Every block context Asciidoctor converts is classified. Thematic breaks (`'''`), page breaks (`<<<`), `toc::[]`, block images, audio and video, discrete headings and callout lists used to report `official-block-context.unknown` and be skipped with all their descendants. Blocks without content are skipped as content only: their block titles and attribute lines are still scanned, and an ID on them (`[#fig]` before `image::`, a discrete heading's written or generated ID) is a target that xrefs resolve to. Callout list items are scanned like other list items. Only contexts registered by extensions still report the diagnostic.
- A callout list is located at its first item. Asciidoctor (Asciidoctor.js 4.1.1, and Ruby Asciidoctor 2.0.26 alike) marks the reader before every following item, so the list's source location was its last item; a block title or ID line above the list now belongs to it.
- Fixed parsing failing with `RangeError: Maximum call stack size exceeded` when a Markdown quote (`> ...`) ends in a list. A Markdown quote's span is now the paragraph Asciidoctor read it from, computed by Asciidoctor's own paragraph rules instead of asking its last child where it ends.
- The continuation lines of a list item are scanned. Asciidoctor folds the lines directly under an item's marker into the item's text; xrefs and anchors on them used to be missing. As in Asciidoctor, an anchor line or attribute line right under the marker is dropped and the paragraph below it is still folded in, and a `.title`-like line there is text.
- Line comments no longer produce occurrences. An xref in a `//` line inside a paragraph, a cloaked block, a list item, an admonition paragraph or a table cell was taken for a real one; Asciidoctor skips these lines. Content read up to a delimiter is not affected: a `//` line inside a delimited verse block is content and its xref still counts.
- Fixed table cells after a line comment pointing at the wrong source line. Asciidoctor drops the comment lines of a table before numbering its lines, so every cell and every block of an `a|` cell after a comment carried a line number that was too small, and the scanner read the comment instead of the cell. Tables inside Markdown quotes and tables nested in `a|` cells are counted at each level.
- Xrefs and anchors in section titles and discrete heading titles produce occurrences, as those in block titles already did. An xref in a section title belongs to that section and becomes an edge from its heading in the RDF projection; a natural xref written as the target's title (`<<Title>>`) in a heading is resolved by Asciidoctor.

## 0.2.3 - 2026-10-22

### Fixed

- Quotes written as paragraphs are recognized. An air quote (`"..."` followed by a `-- credit` line) and a Markdown quote (`> ...`) used to report `source-interval.delimiter-not-found`; an air quote whose content is a single line is handled too. Their span includes the credit line; xrefs in the credit line are not occurrences, as with an attribution written in the attribute list.
- Fixed blocks inside a Markdown quote losing their coordinates and xrefs. Asciidoctor (Asciidoctor.js 4.1.1, and Ruby Asciidoctor 2.0.26 alike) reads a Markdown quote's lines with a new Reader that has no cursor, so its blocks carry line numbers counted from the quote and no file. They are now relocated onto the source lines of the quote's file. Blocks inside a Markdown quote are read the way Asciidoctor reads them, with one `> ` removed per nesting level: `> ====` opens an example, `> [sidebar]` is a cloaked sidebar, and a delimited `____` quote inside a Markdown quote is no longer taken for another Markdown quote (whose coordinates were then relocated twice).
- Blocks inside an `a|` table cell are scanned by the same rules as the body. Xrefs and anchors in examples, sidebars (including cloaked ones), lists and admonitions in such a cell were missing; only paragraphs and open blocks were scanned.
- Every line of a multi-line plain table cell is scanned again. Since 0.2.0 only its first line was, because Asciidoctor.js 4.x exposes a cell's lines as a method instead of a property.

## 0.2.2 - 2026-10-22

### Changed

- `IncludeResolverRequest.attributes` is typed `Readonly<Record<string, string | null>>`. Asciidoctor passes a blank positional attribute as `null` (the first one in `[,beta]`, the second one in `[beta,,gamma]`) and the parser hands it over unchanged; the type used to say `string`, so a resolver written against it could call a string method on `null`.

### Fixed

- Anchors are now recognized the way Asciidoctor recognizes them (`InlineAnchorScanRx` and `InlineBiblioAnchorRx` of Asciidoctor.js 4.1.1). A bibliography entry `* [[[parnas1972]]] ...` in a `[bibliography]` list used to be read as an anchor with the ID `[parnas1972`; it is now an anchor with syntax `bibliography` and the ID `parnas1972`, so a citation `<<parnas1972>>` binds to the heading that holds the bibliography and becomes a `references` edge in the RDF projection. `[[[id]]]` anywhere else, `[[` right after `[` or `\`, `\anchor:`, and IDs that do not start with a letter, `_` or `:` are not anchors, as in Asciidoctor.
- Fixed book-entry blocks losing their coordinates when an `include::` line sits inside them. A source block written as `[source]`, `----`, `include::code.py[]`, `----`, a table whose rows come from an include, or a paragraph with an included line in the middle, all reported `block-origin.multi-source-span` and had no `source`, `span` or `contentSpan`. A block's author file is now the file of its first and last line: its raw is that file's lines and keeps the `include::` directive, the way a heading's raw already does, and its `contentSpan` is the lines between the delimiters in that file. Only a block that starts in one file and ends in another is still reported, and the message now names both ends as `path:line` instead of logical line numbers.
- Fixed xrefs and anchors from included lines being left out of the block that includes them, and xrefs and anchors in an included file without its own heading (such as a part's `_partintro.adoc`) having no containing section. Which block and which section an occurrence belongs to is now decided on the logical document, as Asciidoctor nests it, rather than by matching source files: in the RDF projection those xref edges get their `aat:sourceHeading`, `aat:officialHref` and `rdf:reifies` triple, and those anchors become address labels of the heading that includes them. A heading no longer has to be in the same file as the xref it is the source of. Occurrences written after an included subsection now belong to that subsection, as they do in Asciidoctor's own tree. Targets that are not headings carry `containingSectionId`.

## 0.2.1 - 2026-10-21

### Added

- Book-entry parsing accepts `includeResolvers`: a host registers a resolver per target prefix (for example `docloom:`) for includes that select by something other than a path, such as a symbol in a TypeScript file. The resolver receives the target, the include attributes as Asciidoctor parses them, and the including file, and returns whole consecutive lines of a file inside `documentRoot` with the line they start at. The text is pushed into Asciidoctor's own Reader at that file and line, so leveloffset, indent and nested includes behave as for a file include, and each line gets its coordinate in that file. Returned text that does not match its source leaves the rest of that include without coordinates (`origin-map.selection-mismatch`); a resolver that throws fails construction (`include.resolver-failed`). Directives that no resolver claims behave as before.

### Fixed

- Fixed part introductions losing their source coordinates. A one-paragraph `[partintro]` got no source location and reported `source-interval.delimiter-not-found` plus `source-location.missing`; plain paragraphs written directly under a part (which Asciidoctor wraps in an intro block it creates itself) disappeared from the tree altogether. The parser now gives these Asciidoctor-created blocks a location the way Asciidoctor gives one to the preamble it creates: a created container takes its first child's location, and the paragraph that receives a `[partintro]` paragraph's lines takes its parent's.
- Fixed delimited-context blocks written as styled paragraphs (`[source,ts]` followed directly by code, `[quote]`, `[sidebar]`, `[example]` and the other paragraph styles) reporting `source-interval.delimiter-not-found`. When the anchor line is the block's first source line, the block spans its paragraph lines; a listing written this way no longer includes the blank line after it.
- Fixed xrefs and anchors inside `[sidebar]`, `[quote]`, `[example]` and `[open]` paragraphs being dropped. Written as a styled paragraph, these blocks hold text rather than child paragraphs (Asciidoctor gives them the simple content model), so they are now scanned like a paragraph; the delimited forms are unchanged.
- Fixed book-entry includes with `leveloffset` losing the blank line Asciidoctor's Reader appends before `:leveloffset!:`. Without it the reset line was read as text of the included file's last paragraph, so that paragraph had no coordinates and the level offset was never undone: in a real book that includes every chapter with `leveloffset=+1`, section levels climbed to 26 and 81 `source-coordinate.generated-line` warnings were reported. The logical document now carries both lines Reader appends, line for line with Reader's output.
- Fixed the preamble (the blocks between the document title and the first section) disappearing from the tree with an `official-block-context.unknown` warning, in articles and books alike; its paragraphs and their xrefs are now projected and scanned, so an xref in the preamble becomes an edge from the document title heading in the RDF projection.
- Fixed paragraphs with a `//` line comment in the middle ending too early, which dropped the xrefs after the comment. Asciidoctor skips line comments when it reads a paragraph without ending it, so a paragraph's last line is now found by counting its source lines past those comments (verbatim blocks keep their comments as content).
- Delimiters are now recognized the way Asciidoctor recognizes them (a port of `Parser.isDelimitedBlock`, checked line by line against it): lengthened delimiters such as `------` or `|=====`, fenced code with a language, and delimiters masquerading as another block (`....` with `[source]` is a listing). A block opened by `------` to show a `----` example used to end at the wrong line with a warning.

## 0.2.0 - 2026-10-21

### Changed

- **Breaking:** the parser now runs on `@asciidoctor/core` 4.x (4.1.1), the native JavaScript rewrite, instead of the Opal-transpiled 3.0.4. `parser.version` in the document reports `4.1.1`. Projections of real books are byte-identical to 3.x apart from that version, and parsing is about 2.5 times faster.
- Selected includes now follow the Asciidoctor.js 4.x Reader line for line where it differs from Ruby Asciidoctor: a file that ends with a newline has one more, empty, line that a selection reaching the end of the file includes; `lines=1_0` is line 1; an empty `lines=` falls back to `tag`/`tags`. Paragraphs marked `[subs=]` get the default substitutions in 4.x, so their xrefs are now collected like any other.
- The browser entry no longer imports `loadFile`: file loading moved to a Node-only adapter, because the 4.x browser build does not export it. `pnpm check` now also runs the projection-teacher app tests; `pnpm check:browser` runs the Chromium browser smoke test and the app's typing e2e.
- Removed the unused `@asciidoctor/docbook-converter` dev dependency; 4.x has a built-in `docbook5` backend.
- **Breaking:** `parseAbundantTree`, `parseAbundantTreeFromSource` and `exportAnimationYaml` now return a `Promise`; `await` them. Parsing calls Asciidoctor, whose 4.x API (`load`, `loadFile`, the Reader, `convert`, `getXrefText`) is asynchronous. `rdf12`, `formatAbundantTree` and `serializeAbundantTreeToJson` do not call Asciidoctor and stay synchronous. `runCli` and `runAnimationYamlCli` return a `Promise` as well.

### Fixed

- Fixed an indented directive-shaped line (such as the context line `     include::a.adoc#part[*]` of a diff shown in a listing) being taken for an include directive: book-entry construction failed with `include.attrlist-unmapped`. Asciidoctor matches include and conditional directives from column 1 only, so these lines are ordinary text. The include directive shape now follows Asciidoctor's `IncludeDirectiveRx` (target without surrounding whitespace, attribute list up to the last `]`), shared with the parser-safe text builder.

## 0.1.21 - 2026-10-21

### Fixed

- Fixed book-entry source coordinates drifting after a `tag=`/`tags=` include whose tag markers are not written with `//` (Python `# tag::x[]`, SQL `-- tag::x[]`, HTML `<!-- tag::x[] -->`). Tag markers are now recognized the way Asciidoctor's `TagDirectiveRx` recognizes them, whatever comment syntax precedes them. Previously no tag was recognized, the include selected nothing, and every later heading and xref was reported that many lines too late.
- Fixed the `lines=` and `tag`/`tags` selections to follow Asciidoctor's selection algorithm line for line (ported from `reader.rb` in Asciidoctor 2.0.26 and checked against Asciidoctor.js 3.0.4): `**` and `*` wildcards, negated tags with an implied wildcard, `8..` and `2..-1` ranges, a reversed or empty `lines=` falling back to the whole file, trailing delimiters, `1_0` style numbers, a trailing newline no longer counted as an extra line, and `lines` taking precedence over `tag` over `tags` with the last repeated key winning.
- Fixed a `leveloffset` include whose selection starts with a blank line losing that line: only the two lines Reader adds are taken as the generated prelude.
- Fixed an include that selects nothing taking over the next adjacent include's lines, a `leveloffset` include that pushes nothing eating the parent's blank lines, and a literal `include::` line inside a selected non-AsciiDoc file (such as `.py`) being expanded: Reader only processes directives in AsciiDoc files.
- Fixed a full-file include of a non-AsciiDoc file failing the whole book with `include.missing-target` when the file contains a literal `include::` line: that line is ordinary content, neither expanded nor checked.
- Fixed directive-shaped literal lines being processed a second time when the logical text is parsed: an `include::` line in an included `.py` became a link, a literal `ifdef::` line swallowed the lines after it, and an escaped conditional directive (`\ifdef::x[]`) in an AsciiDoc file left its block empty. Every line of official Reader output shaped like an include or conditional directive is now handed to the parser escaped, so the parser yields the same line the official Reader did. A literal line that itself starts with `\include::` still loses its first backslash.
- Fixed selected includes losing alignment with the official Reader: each selected line is now paired with the official output only when it comes from the same include push and has the same text. Pushes are told apart by the official Reader's include stack, so two adjacent includes of the same file and the two lines Reader adds around a `leveloffset` include are never taken for selected lines; line numbers are not used, because Reader counts a push's lines from its first selected line and they drift from the source when the selection has gaps. An include directive inside the selected region is expanded with its own file's coordinates. When the selection stops lining up (for example a conditional inside the region that Asciidoctor drops), the rest of that include is recorded as degraded lines without source coordinates, and later lines stay aligned instead of drifting.

### Changed

- Book-entry construction warnings, such as `origin-map.selection-mismatch`, now reach `AbundantDocument.toolDiagnostics` (ahead of parser diagnostics) instead of being dropped, and name the include site and the selection surface.

## 0.1.20 - 2026-10-21

### Changed

- Changed heading description metadata values to the authored source surface of each description, read from the origin file: inline markup such as backticks and `xref:` macros is preserved instead of being replaced by Asciidoctor inline substitutions, and multiline text keeps every line. This aligns the implementation with the RDF 1.2 projection rule that field values are source surface values.
- Changed leading description lists whose descriptions carry `+`-attached blocks (listings, paragraphs, tables) to become heading description metadata. The attached blocks are part of the field value as authored AsciiDoc; the outer continuation lines become blank lines. Previously such a list was kept as content and every field in the run silently disappeared. Decorated lists and runs with nested description lists are still kept as content.

### Fixed

- Fixed description metadata fields whose description is only a list (for example `aliases::` followed by `*` items) projecting as empty strings.
- Fixed the repository lint gate: the book 12 guide case library is formatted with Biome, and its two generated outputs are excluded from Biome.
- Fixed the book 12 guide book-workspace example losing its `include::` lines: the directives are escaped so the bookshelf build no longer reports missing include files and the example shows them as written.

### Documentation

- Specified heading description fields in book 06 (RDF 1.2 heading projection) and book 09 (parser node model), and synchronized the book 12 guide surface tables.

## 0.1.19 - 2026-06-23

### Added

- Added CLI `--format adoc` output for exporting parser input source directly, including include-expanded logical AsciiDoc source in explicit book-entry mode.
- Added CLI regression coverage for single-file ADOC passthrough, book-entry merged source export, selected include expansion, and escaped include preservation.

### Fixed

- Fixed projection-teacher Biome formatting so the repository lint gate passes without changing graph teaching behavior.

## 0.1.18 - 2026-06-18

### Added

- Added heading description metadata attachment for flat leading AsciiDoc description lists under sections, exposing natural single-line and multiline title metadata through `SectionNode.descriptionMetadata`.
- Added RDF 1.2 direct field projection for heading description metadata fields, so description list entries such as `priority:: normal` and multiline `summary::` values appear on heading resources alongside attrlist fields.
- Added heading description metadata samples and implementation notes under `samples/关于描述列表/`, and included those sample documents in the npm package files.

### Changed

- Updated the basic RDF projection sample to demonstrate title metadata written as the first continuous description list under a heading, including regenerated Turtle, SHACL, Python consumer, and Oxigraph output records.
- Ordered pretty tree output so `descriptionMetadata` appears before ordinary section children, keeping absorbed description list metadata visible near heading metadata.

### Fixed

- Preserved decorated or structurally attached description lists as ordinary content instead of absorbing them as heading metadata.

## 0.1.17 - 2026-06-17

### Changed

- Changed RDF 1.2 complex data projection so heading nodes and xref edge evidence expose complex properties through field predicates instead of the generic `aat:payload` query path.
- Updated the canonical cold-chain sample, structural projection sample, README documentation, 06 RDF12 specification book, and cold-chain consumer script to use complex property and raw value object terminology.
- Updated animation YAML export fixtures and query contracts to consume raw value objects through business field predicates such as `aat:policy-risk-profile`, `aat:relation-evidence`, `aat:release-policy-config`, `aat:review-playbook`, and `aat:dependency-evidence`.

### Fixed

- Removed public RDF emission of `aat:payload`, `aat:payloadSelector`, `aat:payloadKind`, raw value object `aat:role`, and `aat:payloadId` from the complex property query contract.
- Added xref named-attribute matching for source value ids, including literal fallback for unmatched or ambiguous values and support for multiple complex properties on the same xref edge evidence.
- Preserved source value ids as local non-heading target aliases for owning headings while keeping xref target selector binding separate from xref complex property source-value binding.

## 0.1.16 - 2026-06-17

### Added

- Added the official Reader book-entry include preprocessing pipeline for local book roots, using `@asciidoctor/core` Reader output as the include text authority while preserving package-owned source-coordinate evidence.
- Added source-aware logical line records for source-preserving, selected-source, transformed-source, generated-control, and degraded logical lines, with column maps for indented include output.
- Added support for mapped include surfaces in book-entry mode: full-file includes, `tag`, `tags`, `lines`, `indent`, `leveloffset`, `opts=optional`, and escaped include directives.
- Added official-reader book fixtures and regression coverage for tagged source-block includes, nested includes, level offsets, escaped includes, optional missing includes, source coordinate recovery, RDF 1.2 source reconstruction, and CLI JSON output.

### Changed

- Switched active `mode: "book-entry"` parsing from the legacy full-file logical-source builder to the official Reader preprocessing path.
- Source reconstruction now emits the original author-owned source files from the source set, including complete tagged and line-range targets, instead of leaking parser-safe logical text.
- Book-entry preprocessing now prevalidates include boundaries against `documentRoot` before running the Reader pass, allowing legal ancestor-style includes inside the document root without noisy Asciidoctor safe-mode stderr output.
- Expanded coverage for source recovery, official block projection, RDF 1.2 projection edges, Turtle serialization, and animation YAML export so the package-level coverage gate passes with branch coverage above the configured threshold.

### Fixed

- Fixed tagged and line-range source includes inside source blocks so book-entry parsing succeeds and listing content comes from the selected target lines.
- Fixed source coordinates for selected, non-contiguous, and indented include output, including column-unmapped diagnostics for inserted indentation columns.
- Fixed multi-source block raw recovery so blocks spanning author files emit `block-origin.multi-source-span` instead of fake raw coordinates.
- Fixed RDF 1.2 source-file projection for official-reader book entries so optional missing targets, generated control lines, escaped include targets, and parser-safe logical text are not reconstructed as source files.

## 0.1.15 - 2026-06-16

### Changed

- Synchronized the RDF 1.2 heading projection payload contract with the 06 specification book, replacing the old payload-block surface with explicit node payload and edge payload object semantics.
- Updated README, RDF12 preview samples, canonical structural payload samples, and animation YAML fixtures to use `for` / `forSelector` node payload markers, xref `payload=` edge selectors, source block language formats, and role-token payload schemas.
- Extended local non-heading target IDs from listings, tables, blocks, inline anchors, and payload blocks into owning heading address labels while keeping xref target selectors separate from xref payload selectors.

### Fixed

- Project node payloads without requiring source payload IDs, including source-owner binding from no-value `for` markers.
- Project payload roles, source block language formats, raw payload literals, source line spans, and edge payload IDs without expanding payload raw content into business RDF predicates.
- Hardened edge payload selector binding so repeated source payload IDs on the same payload object do not create false ambiguity, while multiple payload objects with the same selector remain unconnected.
- Preserved animation YAML export for node payloads that do not have source payload IDs by reading payload objects from heading `aat:payload` links.

## 0.1.14 - 2026-06-10

### Changed

- **Breaking:** RDF 1.2 heading projection now represents the ordered heading tree with `aat:containsDirectly`, `aat:childOrder`, and `aat:documentOrder`. `aat:containsDirectly` expresses direct parent-child heading relationships, `aat:childOrder` orders direct children within the same parent, and `aat:documentOrder` orders all headings by logical preorder.
- **Breaking:** RDF 1.2 heading projection no longer emits `aat:previousSibling`. Consumers should migrate sibling ordering to numeric `aat:childOrder` and whole-document heading traversal to numeric `aat:documentOrder`.
- **Breaking:** Book-entry heading order now comes from the logical `AbundantDocument` heading tree. Source coordinate fields such as `aat:relativePath`, `aat:startLine`, `aat:endLine`, `aat:headingLine`, and `aat:raw` continue to describe origin source location and slices, but they are not valid order fallbacks.

## 0.1.13 - 2026-06-09

### Added

- Added first-class description list nodes with item, term, description, delimiter, metadata, source span, inline occurrence, nested list, and book-entry origin source recovery support.

### Fixed

- Fixed official AST traversal for Asciidoctor description list tuple items so description lists no longer produce unknown `undefined` block diagnostics or disappear from the public tree.
- Fixed description list item and description source spans so direct description text, attached blocks, and nested description lists keep distinct source surfaces.

## 0.1.12 - 2026-06-08

### Fixed

- Fixed book-entry heading slice recovery so table, listing, source-block, and ordinary block metadata surfaces no longer truncate section `source.raw/span` or RDF12 heading `aat:raw/endLine` before the next real same-origin heading.

## 0.1.11 - 2026-06-08

### Added

- Added a business-layer animation YAML exporter that consumes book-entry RDF 1.2 projection facts and emits structured animation adaptation YAML.
- Added the `animation-yaml-export` CLI bin and `exportAnimationYaml` TypeScript API for downstream tools such as `seekwant`.
- Added JSON/YAML payload parsing, animation script block extraction, business role and relation mapping, source coordinates, export warnings, and coverage fixtures for animation profile data.

## 0.1.10 - 2026-06-07

### Fixed

- Fixed RDF 1.2 book-entry heading raw projection so origin-backed section nodes emit the exact source heading slice instead of being sliced again through the single-file fallback path.

### Changed

- Completed the npm publish workflow so both tag-triggered and manual dispatch releases publish the package, keep the version tag aligned with `package.json`, and create the GitHub release record when needed.

## 0.1.9 - 2026-06-04

### Added

- Added explicit `book-entry` parsing mode for the library API and CLI, with `documentRoot`-bounded full-file include construction and origin source coordinates.
- Added CLI `--mode single-file|book-entry` and `--document-root <root>` behavior for JSON, pretty tree, RDF 1.2 Turtle, and RDF 1.2 JSON-LD output.
- Added downstream RDF 1.2 projection coverage for book-entry origin `aat:relativePath` values on heading resources, xref edge evidence, payload resources, and source document provenance.
- Added `samples/book-entry-demo/` as a small book-shaped black-box sample for explicit book-entry parsing.

### Changed

- Extended the CLI smoke gate to cover the book-entry demo JSON path.

### Fixed

- Preserved single-file mode as the default and kept `:doctype: book`, include directives, filenames, and `--document-root` from implicitly switching parser input construction.
- Hardened book-entry construction and recovery diagnostics so construction errors block document creation and unrecoverable origin spans do not emit fake raw text or coordinates.

## 0.1.8 - 2026-05-29

### Fixed

- Allowed node payload blocks to bind from `for` or `forSelector` attributes without requiring a `.payload` role token.
- Allowed xref edge payloads to bind from xref `payload` selectors and matching listing IDs without requiring a `.xref-payload` role token.
- Updated the RDF 1.2 line projection book to document payload binding as attribute-driven behavior, with role tokens treated as source surface fields rather than binding gates.

## 0.1.7 - 2026-05-29

### Fixed

- Aligned the RDF 1.2 provenance projection entity with the heading projection contract by emitting `aat:HeadingProjection`.
- Removed `aat:AsciiDocDocument` and `aat:AbundantDocument` from the public RDF graph while keeping the runtime projection result fields for compatibility.
- Synchronized the provenance, query-contract, serializer, and README coverage with the current heading projection contract.

## 0.1.6 - 2026-05-28

### Fixed

- Parsed shorthand attribute lists such as `[#delivery-policy.section, kind=policy]` as structured attrlists, preserving the explicit ID, role token, and named attributes separately.
- Finalized the RDF 1.2 public graph as a heading projection: heading nodes now carry direct label fields, line slices, containment, sibling order, xref edge evidence, RDF 1.2 reifiers, direct field predicates, and payload complex property objects.
- Removed legacy RDF 1.2 public contract surfaces for structural block resources, label resources, surface attribute resources, xref occurrence resources, and payload block resources.
- Preserved node payload `for` binding and xref `payload` selector binding through `aat:payload` complex property objects while keeping payload raw text opaque.

### Added

- Added regression coverage for section attrlist attributes, attrlist-derived address labels, payload address label source lines, and the `samples/structural-payload.adoc` RDF projection contract.

## 0.1.5 - 2026-05-28

### Fixed

- Reworked inline macro argument binding so `xref:target[rel=is]` treats `rel` as a named attribute instead of a display label.
- Preserved RDF relation predicate selection for leading `rel` macro attributes, so explicit relations use `rel:*` predicates and only missing `rel` falls back to `aat:references`.

### Changed

- Added a dedicated macro argument parser with positional and named argument separation for xref macro parsing.

## 0.1.4 - 2026-05-28

### Added

- Added RDF 1.2 JSON-LD output for frontend consumption through CLI `--format rdf12-json-ld`.
- Added `jsonLd` to the public `rdf12(document, options)` TypeScript API result.
- Added JSON-LD serializer coverage for IRI, literal, language-tagged literal, and RDF 1.2 triple-term objects.

### Changed

- Extended the CLI smoke gate to cover both Turtle `rdf12` and JSON-LD `rdf12-json-ld` output.

## 0.1.3 - 2026-05-28

### Added

- Strengthened RDF 1.2 projection audit coverage for adapter rejection paths, language-tagged literal roundtrip, selector ambiguity, source-span boundaries, payload binding, relation predicate fallback, and source-surface diagnostics.
- Added coverage for serializer edge behavior and source coordinate handling used by downstream RDF projection checks.

### Changed

- Documented coverage verification as part of the development gate for RDF projection releases.

## 0.1.2 - 2026-05-28

### Added

- Completed the RDF 1.2 projection surface from graph primitives through public runtime access.
- Projected identity coordinates, source provenance, structural resources, label catalogs, xref relation reifiers, surface attributes, and opaque payload source text.
- Serialized RDF 1.2 Turtle output with triple-term `rdf:reifies` objects through both the `rdf12(document, options)` API and CLI `--format rdf12`.
- Added query-contract acceptance coverage for the completed RDF projection.

### Changed

- Updated README documentation to describe RDF 1.2 projection as a runtime package capability rather than only a specification artifact.

### Fixed

- Stabilized RDF 1.2 graph ordering, helper label ownership, payload label identity, and indexed xref occurrence coverage.

## 0.1.1 - 2026-05-28

### Added

- Public `rdf12(document, options)` TypeScript API returning both project graph facts and Turtle 1.2 text.
- CLI `--format rdf12` output for RDF 1.2 Turtle serialization.
- RDF 1.2 projection coverage for source locations, labels, selector binding, xref relation reifiers, surface attributes, payload blocks, and query-contract acceptance.

### Known Boundaries

- RDF output is exposed only through the `rdf12` format/API surface; `rdf`, `ttl`, and `turtle` are not public aliases.
- The projection does not lint prose, validate cross-file xref targets by opening external files, or interpret payload raw text.

## 0.1.0 - 2026-05-26

Initial public release.

### Added

- Single-file AsciiDoc parsing through `parseAbundantTree`.
- Source-aware `AbundantDocument` model for sections, paragraphs, listings, tables, metadata, targets, anchors, and xrefs.
- Target catalog for sections, blocks, listings, tables, inline anchors, and block anchors.
- Xref occurrence records with raw target text, labels, source spans, containing section, scope, target kind, and official Asciidoctor binding data.
- Pretty tree output through `formatAbundantTree`.
- JSON-safe serialization through `serializeAbundantTreeToJson`.
- CLI entry point `asciidoc-abundant-tree`.
- Apache-2.0 license, GitHub Actions CI, and npm package metadata.

### Known Boundaries

- The parser reads one source file at a time.
- Include graphs and interdocument target validation are outside the current package boundary.
- The output is an analysis-oriented tree, not a full AsciiDoc CST or replacement for Asciidoctor.
