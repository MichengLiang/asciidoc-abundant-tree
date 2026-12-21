import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type {
	AbundantDocument,
	ListingNode,
	XrefOccurrenceNode,
} from "../../src/model";
import { parseAbundantTree } from "../../src/parser";
import { fieldPredicate } from "../../src/rdf12-projection/field-predicate";
import { type Rdf12Graph, rdf12Triple } from "../../src/rdf12-projection/graph";
import {
	integerLiteral,
	stringLiteral,
} from "../../src/rdf12-projection/literals";
import { parseTurtleToRdf12Graph } from "../../src/rdf12-projection/n3-adapter";
import { namespaces } from "../../src/rdf12-projection/namespaces";
import { projectAbundantDocumentToRdf12 } from "../../src/rdf12-projection/projector";
import {
	iriTerm,
	type Rdf12IriTerm,
	rdf12TripleTerm,
} from "../../src/rdf12-projection/terms";
import { serializeRdf12ProjectionToTurtle } from "../../src/rdf12-projection/turtle-serializer";
import { writeFixture } from "../helpers";
import { documentResource, headingStartingAt } from "./helpers/graph-matchers";

const projectRoot = process.cwd();
const referencePath = join(projectRoot, "samples/reference-links.adoc");
const interdocumentPath = join(projectRoot, "samples/interdocument-xref.adoc");

describe("rdf12 xref edge projection", () => {
	it("projects local xref edge evidence, default relation triple, and reifier", async () => {
		const projection = projectAbundantDocumentToRdf12(
			await referenceDocument(),
			{
				documentRoot: projectRoot,
			},
		);
		const edge = resourcesOfType(
			projection.graph,
			`${namespaces.aat}XrefEdge`,
		).find((iri) => iri.includes("#xref-edge-l10-c60-o0"));
		const source = headingStartingAt(projection.graph, 8);
		const target = headingStartingAt(projection.graph, 25);
		const predicate = iriTerm(`${namespaces.aat}references`);
		const relation = rdf12Triple(source, predicate, target);

		expect(edge).toBeDefined();
		expectResourceTypeCount(
			projection.graph,
			`${namespaces.aat}XrefOccurrence`,
			0,
		);
		expectStringTriple(
			projection.graph,
			edge ?? "",
			"targetSelector",
			"3. 核心引擎设计",
		);
		expectStringTriple(projection.graph, edge ?? "", "displayLabel", undefined);
		expectStringTriple(
			projection.graph,
			edge ?? "",
			"sourceSelector",
			"_1_引言",
		);
		expectStringTriple(
			projection.graph,
			edge ?? "",
			"raw",
			"<<3. 核心引擎设计>>",
		);
		expectStringTriple(projection.graph, edge ?? "", "syntax", "shorthand");
		expectNumberTriple(projection.graph, edge ?? "", "startLine", 10);
		expectNumberTriple(projection.graph, edge ?? "", "endLine", 10);
		expectNumberTriple(projection.graph, edge ?? "", "startColumn", 60);
		expectNumberTriple(projection.graph, edge ?? "", "endColumn", 73);
		expectTriple(projection.graph, edge ?? "", "sourceHeading", source);
		expectTriple(projection.graph, edge ?? "", "targetHeading", target);
		expect(projection.graph.has(relation)).toBe(true);
		expectTripleTerm(projection.graph, edge ?? "", relation);
	});

	it("writes xref display text as a literal field on the edge evidence", async () => {
		const projection = projectAbundantDocumentToRdf12(
			await referenceDocument(),
			{
				documentRoot: projectRoot,
			},
		);
		const edge = resourcesOfType(
			projection.graph,
			`${namespaces.aat}XrefEdge`,
		).find((iri) => iri.includes("#xref-edge-l10-c100-o0"));

		expect(edge).toBeDefined();
		expectStringTriple(
			projection.graph,
			edge ?? "",
			"displayLabel",
			"最终结论",
		);
		expect(
			projection.graph.match({
				subject: iriTerm(edge ?? ""),
				predicate: iriTerm(`${namespaces.aat}hasLabel`),
			}),
		).toHaveLength(0);
		expect(
			projection.graph.match({
				predicate: iriTerm(`${namespaces.rdf}value`),
				object: stringLiteral("最终结论"),
			}),
		).toHaveLength(0);
	});

	it("keeps same-line xref display labels as separate edge literals", () => {
		const projection = projectAbundantDocumentToRdf12(
			sameLineXrefLabelsDocument(),
			{ documentRoot: projectRoot },
		);
		const firstEdge = documentResource(
			projection.documentIri,
			"xref-edge-l3-c1-o0",
		).value;
		const secondEdge = documentResource(
			projection.documentIri,
			"xref-edge-l3-c12-o0",
		).value;

		expectStringTriple(projection.graph, firstEdge, "displayLabel", "A");
		expectStringTriple(projection.graph, secondEdge, "displayLabel", "B");
		expect(
			resourcesOfType(projection.graph, `${namespaces.aat}XrefEdge`),
		).toEqual([firstEdge, secondEdge]);
	});

	it("keeps interdocument xrefs unbound without opening external files", async () => {
		const projection = projectAbundantDocumentToRdf12(
			await parseAbundantTree({ sourcePath: interdocumentPath }),
			{ documentRoot: projectRoot },
		);
		const edge = resourcesOfType(
			projection.graph,
			`${namespaces.aat}XrefEdge`,
		).find((iri) => hasSelector(projection.graph, iri, "remote-target"));

		expect(edge).toBeDefined();
		expectStringTriple(
			projection.graph,
			edge ?? "",
			"targetDocument",
			"other.adoc",
		);
		expect(
			projection.graph.match({
				subject: iriTerm(edge ?? ""),
				predicate: iriTerm(`${namespaces.aat}targetHeading`),
			}),
		).toHaveLength(0);
		expect(
			projection.graph.match({
				subject: iriTerm(edge ?? ""),
				predicate: iriTerm(`${namespaces.rdf}reifies`),
			}),
		).toHaveLength(0);
	});

	it("projects xrefs to local non-heading targets as owning heading relation edges", async () => {
		const projection = projectAbundantDocumentToRdf12(
			await referenceDocument(),
			{
				documentRoot: projectRoot,
			},
		);
		const core = headingStartingAt(projection.graph, 25);
		const troubleshooting = headingStartingAt(projection.graph, 40);
		const conclusion = headingStartingAt(projection.graph, 58);
		const engineFromConclusion = edgeForSelector(
			projection.graph,
			"engine-code",
			"#xref-edge-l63-c11-o0",
		);
		const warningFromConclusion = edgeForSelector(
			projection.graph,
			"warning-text",
			"#xref-edge-l64-c22-o0",
		);
		const perfTableSelfEdge = edgeForSelector(
			projection.graph,
			"perf-table",
			"#xref-edge-l54-c4-o0",
		);

		expectTriple(
			projection.graph,
			engineFromConclusion,
			"sourceHeading",
			conclusion,
		);
		expectTriple(projection.graph, engineFromConclusion, "targetHeading", core);
		expectStringTriple(
			projection.graph,
			engineFromConclusion,
			"officialResolvedType",
			"listing",
		);
		expectTripleTerm(
			projection.graph,
			engineFromConclusion,
			rdf12Triple(conclusion, iriTerm(`${namespaces.aat}references`), core),
		);

		expectTriple(
			projection.graph,
			warningFromConclusion,
			"sourceHeading",
			conclusion,
		);
		expectTriple(
			projection.graph,
			warningFromConclusion,
			"targetHeading",
			troubleshooting,
		);
		expectStringTriple(
			projection.graph,
			warningFromConclusion,
			"officialResolvedType",
			"inline-anchor",
		);

		expectTriple(
			projection.graph,
			perfTableSelfEdge,
			"sourceHeading",
			troubleshooting,
		);
		expectTriple(
			projection.graph,
			perfTableSelfEdge,
			"targetHeading",
			troubleshooting,
		);
		expectStringTriple(
			projection.graph,
			perfTableSelfEdge,
			"officialResolvedType",
			"table",
		);
	});

	it("projects paragraph and block target xrefs to the containing heading", async () => {
		for (const [fixture, selector, edgeFragment] of [
			["paragraph-id-audit.adoc", "para-target", "#xref-edge-l8-c5-o0"],
			["block-anchor-audit.adoc", "block-para", "#xref-edge-l9-c25-o0"],
		] as const) {
			const projection = projectAbundantDocumentToRdf12(
				await parseAbundantTree({
					sourcePath: join(projectRoot, "test/fixtures", fixture),
				}),
				{ documentRoot: projectRoot },
			);
			const edge = edgeForSelector(projection.graph, selector, edgeFragment);
			const section = headingStartingAt(projection.graph, 3);

			expectTriple(projection.graph, edge, "sourceHeading", section);
			expectTriple(projection.graph, edge, "targetHeading", section);
			expectStringTriple(projection.graph, edge, "targetSelector", selector);
			expectStringTriple(
				projection.graph,
				edge,
				"officialResolvedType",
				"block",
			);
			expectTripleTerm(
				projection.graph,
				edge,
				rdf12Triple(section, iriTerm(`${namespaces.aat}references`), section),
			);
		}
	});

	it("does not use ordinary xref named attributes as target bindings", () => {
		const projection = projectAbundantDocumentToRdf12(
			payloadSelectorOnlyDocument(),
			{
				documentRoot: projectRoot,
			},
		);
		const edge = onlyXrefEdge(projection.graph);

		expectStringTriple(
			projection.graph,
			edge,
			"targetSelector",
			"missing-target",
		);
		expectStringTriple(
			projection.graph,
			edge,
			fieldPredicate("payload"),
			"delivery",
		);
		expectStringTriple(projection.graph, edge, "payloadSelector", undefined);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.aat}targetHeading`),
			}),
		).toHaveLength(0);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.rdf}reifies`),
			}),
		).toHaveLength(0);
	});

	it("separates source value id use as local target alias from xref complex property binding", () => {
		const projection = projectAbundantDocumentToRdf12(
			sourceValueIdAliasDocument(),
			{
				documentRoot: projectRoot,
			},
		);
		const delivery = headingStartingAt(projection.graph, 1);
		const capacity = headingStartingAt(projection.graph, 20);
		const aliasTargetEdge = edgeForSelector(
			projection.graph,
			"rel-delivery-capacity",
			"#xref-edge-l4-c1-o0",
		);
		const complexPropertyEdge = edgeForSelector(
			projection.graph,
			"capacity",
			"#xref-edge-l5-c1-o0",
		);
		const evidence = onlyObjectIri(
			projection.graph,
			complexPropertyEdge,
			fieldPredicate("dependency-evidence"),
		);

		expectTriple(projection.graph, aliasTargetEdge, "sourceHeading", delivery);
		expectTriple(projection.graph, aliasTargetEdge, "targetHeading", delivery);
		expectTriple(
			projection.graph,
			complexPropertyEdge,
			"targetHeading",
			capacity,
		);
		expectTriple(
			projection.graph,
			complexPropertyEdge,
			fieldPredicate("dependency-evidence"),
			evidence,
		);
		expectStringTriple(
			projection.graph,
			evidence.value,
			"sourceValueId",
			"rel-delivery-capacity",
		);
	});

	it("keeps unresolved selectors as edge evidence without relation triples", () => {
		const projection = projectAbundantDocumentToRdf12(unresolvedDocument(), {
			documentRoot: projectRoot,
		});
		const edge = onlyXrefEdge(projection.graph);

		expectStringTriple(
			projection.graph,
			edge,
			"targetSelector",
			"missing-target",
		);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.aat}targetHeading`),
			}),
		).toHaveLength(0);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.rdf}reifies`),
			}),
		).toHaveLength(0);
	});

	it("projects xref edges from the document-level xref index", () => {
		const projection = projectAbundantDocumentToRdf12(indexedXrefDocument(), {
			documentRoot: projectRoot,
		});
		const edge = onlyXrefEdge(projection.graph);

		expect(edge).toContain("#xref-edge-l9-c3-o0");
		expectStringTriple(
			projection.graph,
			edge,
			"targetSelector",
			"indexed-target",
		);
		expectNumberTriple(projection.graph, edge, "startLine", 9);
		expectNumberTriple(projection.graph, edge, "startColumn", 3);
	});

	it("deduplicates the same xref object appearing in index and children", () => {
		const projection = projectAbundantDocumentToRdf12(
			indexedAndNestedSameObjectDocument(),
			{ documentRoot: projectRoot },
		);

		expect(
			resourcesOfType(projection.graph, `${namespaces.aat}XrefEdge`),
		).toHaveLength(1);
	});

	it("ignores xref occurrences without source spans", () => {
		const projection = projectAbundantDocumentToRdf12(spanlessXrefDocument(), {
			documentRoot: projectRoot,
		});

		expect(
			resourcesOfType(projection.graph, `${namespaces.aat}XrefEdge`),
		).toHaveLength(0);
	});

	it("binds a selector with several owners to all of them, reified by one edge evidence", () => {
		const projection = projectAbundantDocumentToRdf12(ambiguousDocument(), {
			documentRoot: projectRoot,
		});
		const edge = iriTerm(onlyXrefEdge(projection.graph));
		const source = headingStartingAt(projection.graph, 7);
		const references = iriTerm(`${namespaces.aat}references`);
		const owners = [
			headingStartingAt(projection.graph, 1),
			headingStartingAt(projection.graph, 4),
		];

		expect(
			projection.graph
				.match({
					subject: edge,
					predicate: iriTerm(`${namespaces.aat}targetHeading`),
				})
				.map((triple) => triple.object.value)
				.toSorted(),
		).toEqual(owners.map((owner) => owner.value).toSorted());
		for (const owner of owners) {
			const relation = rdf12Triple(source, references, owner);
			expect(projection.graph.has(relation)).toBe(true);
			expect(
				projection.graph.has(
					rdf12Triple(
						edge,
						iriTerm(`${namespaces.rdf}reifies`),
						rdf12TripleTerm(relation),
					),
				),
			).toBe(true);
		}
		expect(
			projection.graph.match({
				subject: edge,
				predicate: iriTerm(`${namespaces.rdf}reifies`),
			}),
		).toHaveLength(2);
		expect(
			projection.graph.match({
				predicate: iriTerm(`${namespaces.aat}candidateHeading`),
			}),
		).toHaveLength(0);
	});

	it("writes one reifier of several relations as Turtle that reads back to the same graph", () => {
		const projection = projectAbundantDocumentToRdf12(ambiguousDocument(), {
			documentRoot: projectRoot,
		});
		const reread = parseTurtleToRdf12Graph(
			serializeRdf12ProjectionToTurtle(projection),
		);

		expect(reread.size).toBe(projection.graph.size);
		for (const triple of projection.graph.toArray()) {
			expect(reread.has(triple)).toBe(true);
		}
	});

	it("resolves source heading from containing slice when source labels are ambiguous", () => {
		const projection = projectAbundantDocumentToRdf12(
			duplicateSourceLabelDocument(),
			{ documentRoot: projectRoot },
		);
		const edge = onlyXrefEdge(projection.graph);
		const actualSource = headingStartingAt(projection.graph, 4);
		const otherDuplicate = headingStartingAt(projection.graph, 1);
		const target = headingStartingAt(projection.graph, 8);
		const relation = rdf12Triple(
			actualSource,
			iriTerm(`${namespaces.aat}references`),
			target,
		);

		expectTriple(projection.graph, edge, "sourceHeading", actualSource);
		expectTriple(projection.graph, edge, "targetHeading", target);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.aat}sourceHeading`),
				object: otherDuplicate,
			}),
		).toHaveLength(0);
		expect(projection.graph.has(relation)).toBe(true);
		expectTripleTerm(projection.graph, edge, relation);
	});

	it("resolves document-title preamble xrefs to the document title heading", () => {
		const projection = projectAbundantDocumentToRdf12(
			documentTitlePreambleXrefDocument(),
			{ documentRoot: projectRoot },
		);
		const edge = onlyXrefEdge(projection.graph);
		const source = headingStartingAt(projection.graph, 1);
		const target = headingStartingAt(projection.graph, 5);
		const relation = rdf12Triple(
			source,
			iriTerm(`${namespaces.aat}references`),
			target,
		);

		expectStringTriple(projection.graph, edge, "sourceSelector", undefined);
		expectTriple(projection.graph, edge, "sourceHeading", source);
		expectTriple(projection.graph, edge, "targetHeading", target);
		expect(projection.graph.has(relation)).toBe(true);
		expectTripleTerm(projection.graph, edge, relation);
	});

	it("maps rel control fields without payload selector projection", () => {
		const projection = projectAbundantDocumentToRdf12(relPayloadDocument(), {
			documentRoot: projectRoot,
		});
		const edge = onlyXrefEdge(projection.graph);
		const source = headingStartingAt(projection.graph, 1);
		const target = headingStartingAt(projection.graph, 1);
		const predicate = iriTerm(`${namespaces.rel}depends-on`);
		const relation = rdf12Triple(source, predicate, target);

		expectStringTriple(projection.graph, edge, "rel", "depends-on");
		expectStringTriple(projection.graph, edge, "displayLabel", "Target");
		expectStringTriple(projection.graph, edge, "payloadSelector", undefined);
		expect(projection.graph.has(relation)).toBe(true);
		expectTripleTerm(projection.graph, edge, relation);
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.aat}hasAttribute`),
			}),
		).toHaveLength(0);
	});

	it("leaves an empty rel as edge evidence without a relation triple", () => {
		const projection = projectAbundantDocumentToRdf12(emptyRelDocument(), {
			documentRoot: projectRoot,
		});
		const edge = onlyXrefEdge(projection.graph);

		expectStringTriple(projection.graph, edge, "rel", "");
		expect(
			projection.graph.match({
				subject: iriTerm(edge),
				predicate: iriTerm(`${namespaces.rdf}reifies`),
			}),
		).toHaveLength(0);
		expect(
			projection.graph
				.toArray()
				.filter((triple) => triple.predicate.value.startsWith(namespaces.rel)),
		).toHaveLength(0);
	});

	it("writes a rel value with spaces as written, percent-encoding the spaces", () => {
		const projection = projectAbundantDocumentToRdf12(spacedRelDocument(), {
			documentRoot: projectRoot,
		});

		expect(
			projection.graph
				.toArray()
				.filter(
					(triple) => triple.predicate.value === `${namespaces.rel}依%20据`,
				),
		).toHaveLength(1);
	});

	it("uses leading macro rel attributes as relation predicates", async () => {
		const sourcePath = writeFixture(
			"leading-macro-rel.adoc",
			`= 我的笔记本

== 水果

=== 苹果

他应该是xref:水果[rel=is, weight=0.8, payload=rel-delivery-capacity]
`,
		);
		const projection = projectAbundantDocumentToRdf12(
			await parseAbundantTree({
				sourcePath,
			}),
			{ documentRoot: projectRoot },
		);
		const expectedRelation = projection.graph
			.toArray()
			.find((triple) => triple.predicate.value === `${namespaces.rel}is`);

		expect(expectedRelation).toBeDefined();
		expect(expectedRelation?.subject.value).toBe(
			`${projection.documentIri}#heading-3`,
		);
		expect(expectedRelation?.object.value).toBe(
			`${projection.documentIri}#heading-2`,
		);
		expect(
			projection.graph.has(
				rdf12Triple(
					expectedRelation?.subject ?? iriTerm("urn:missing"),
					iriTerm(`${namespaces.aat}references`),
					expectedRelation?.object ?? iriTerm("urn:missing"),
				),
			),
		).toBe(false);
		expectTripleTerm(
			projection.graph,
			onlyXrefEdge(projection.graph),
			expectedRelation ??
				rdf12Triple(
					iriTerm("urn:missing-source"),
					iriTerm("urn:missing-predicate"),
					iriTerm("urn:missing-target"),
				),
		);
		expectStringTriple(
			projection.graph,
			onlyXrefEdge(projection.graph),
			"rel",
			"is",
		);
		expectStringTriple(
			projection.graph,
			onlyXrefEdge(projection.graph),
			fieldPredicate("payload"),
			"rel-delivery-capacity",
		);
		expectStringTriple(
			projection.graph,
			onlyXrefEdge(projection.graph),
			"payloadSelector",
			undefined,
		);
	});

	it("projects xrefs found in non-paragraph inline-substituted contexts", async () => {
		const sourcePath = writeFixture(
			"rdf-xref-inline-contexts.adoc",
			`= Probe

[#source]
== Source

* List item points to xref:target-list[List Target, rel=precedes].

NOTE: Note points to xref:target-note[Note Target, rel=warns].

[#target-list]
== List Target

[#target-note]
== Note Target
`,
		);
		const projection = projectAbundantDocumentToRdf12(
			await parseAbundantTree({ sourcePath }),
			{ documentRoot: projectRoot },
		);
		const source = headingStartingAt(projection.graph, 3);
		const listTarget = headingStartingAt(projection.graph, 10);
		const noteTarget = headingStartingAt(projection.graph, 13);
		const listRelation = rdf12Triple(
			source,
			iriTerm(`${namespaces.rel}precedes`),
			listTarget,
		);
		const noteRelation = rdf12Triple(
			source,
			iriTerm(`${namespaces.rel}warns`),
			noteTarget,
		);
		const edges = resourcesOfType(
			projection.graph,
			`${namespaces.aat}XrefEdge`,
		);

		expect(edges).toHaveLength(2);
		expect(projection.graph.has(listRelation)).toBe(true);
		expect(projection.graph.has(noteRelation)).toBe(true);
		for (const relation of [listRelation, noteRelation]) {
			const reifier = projection.graph.match({
				predicate: iriTerm(`${namespaces.rdf}reifies`),
				object: rdf12TripleTerm(relation),
			});
			expect(reifier).toHaveLength(1);
			expect(edges).toContain(reifier[0]?.subject.value);
		}
	});
});

async function referenceDocument(): Promise<AbundantDocument> {
	return await parseAbundantTree({ sourcePath: referencePath });
}

function resourcesOfType(graph: Rdf12Graph, typeIri: string): string[] {
	return graph
		.match({
			predicate: iriTerm(`${namespaces.rdf}type`),
			object: iriTerm(typeIri),
		})
		.map((triple) => triple.subject.value);
}

function expectResourceTypeCount(
	graph: Rdf12Graph,
	typeIri: string,
	count: number,
): void {
	expect(resourcesOfType(graph, typeIri)).toHaveLength(count);
}

function hasSelector(
	graph: Rdf12Graph,
	subject: string,
	selector: string,
): boolean {
	return graph.has(
		rdf12Triple(
			iriTerm(subject),
			iriTerm(`${namespaces.aat}targetSelector`),
			stringLiteral(selector),
		),
	);
}

function edgeForSelector(
	graph: Rdf12Graph,
	selector: string,
	localIdFragment: string,
): string {
	const edge = resourcesOfType(graph, `${namespaces.aat}XrefEdge`).find(
		(iri) => iri.includes(localIdFragment) && hasSelector(graph, iri, selector),
	);
	if (edge === undefined) {
		throw new Error(`expected xref edge for selector ${selector}`);
	}
	return edge;
}

function onlyXrefEdge(graph: Rdf12Graph): string {
	const [edge] = resourcesOfType(graph, `${namespaces.aat}XrefEdge`);
	if (edge === undefined) {
		throw new Error("expected one xref edge");
	}
	return edge;
}

function expectTriple(
	graph: Rdf12Graph,
	subject: string,
	predicate: string | Rdf12IriTerm,
	object: Rdf12IriTerm,
): void {
	expect(
		graph.has(rdf12Triple(iriTerm(subject), predicateTerm(predicate), object)),
	).toBe(true);
}

function expectTripleTerm(
	graph: Rdf12Graph,
	subject: string,
	relation: ReturnType<typeof rdf12Triple>,
): void {
	expect(
		graph.has(
			rdf12Triple(
				iriTerm(subject),
				iriTerm(`${namespaces.rdf}reifies`),
				rdf12TripleTerm(relation),
			),
		),
	).toBe(true);
	expect(
		graph.match({
			subject: iriTerm(subject),
			predicate: iriTerm(`${namespaces.rdf}reifies`),
		})[0]?.object.termType,
	).toBe("triple");
}

function onlyObjectIri(
	graph: Rdf12Graph,
	subject: string,
	predicate: string | Rdf12IriTerm,
): Rdf12IriTerm {
	const objects = graph
		.match({
			subject: iriTerm(subject),
			predicate: predicateTerm(predicate),
		})
		.map((triple) => triple.object)
		.filter((object): object is Rdf12IriTerm => object.termType === "iri");

	expect(objects).toHaveLength(1);
	return objects[0] ?? iriTerm("urn:missing-object");
}

function expectStringTriple(
	graph: Rdf12Graph,
	subject: string,
	predicate: string | Rdf12IriTerm,
	value: string | undefined,
): void {
	if (value === undefined) {
		expect(
			graph.match({
				subject: iriTerm(subject),
				predicate: predicateTerm(predicate),
			}),
		).toHaveLength(0);
		return;
	}

	expect(
		graph.has(
			rdf12Triple(
				iriTerm(subject),
				predicateTerm(predicate),
				stringLiteral(value),
			),
		),
	).toBe(true);
}

function expectNumberTriple(
	graph: Rdf12Graph,
	subject: string,
	predicate: string | Rdf12IriTerm,
	value: number,
): void {
	expect(
		graph.has(
			rdf12Triple(
				iriTerm(subject),
				predicateTerm(predicate),
				integerLiteral(value),
			),
		),
	).toBe(true);
}

function unresolvedDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(1, "source", "Source", [
				{
					kind: "paragraph",
					text: "Missing target.",
					source: { span: { startLine: 3, endLine: 3 } },
					children: [
						{
							kind: "xref",
							syntax: "shorthand",
							raw: "<<missing-target>>",
							target: "missing-target",
							selector: "missing-target",
							containingSectionId: "source",
							sourceSpan: {
								start: { line: 3, column: 1 },
								end: { line: 3, column: 19 },
							},
						},
					],
				},
			]),
		],
	};
}

function indexedXrefDocument(): AbundantDocument {
	return {
		...baseDocument(),
		xrefOccurrences: [indexedXref()],
	};
}

function indexedAndNestedSameObjectDocument(): AbundantDocument {
	const xref = indexedXref();
	return {
		...baseDocument(),
		xrefOccurrences: [xref],
		children: [
			{
				kind: "paragraph",
				text: "Indexed and nested.",
				source: { span: { startLine: 9, endLine: 9 } },
				children: [xref],
			},
		],
	};
}

function spanlessXrefDocument(): AbundantDocument {
	return {
		...baseDocument(),
		xrefOccurrences: [
			{
				kind: "xref",
				syntax: "shorthand",
				raw: "<<target>>",
				target: "target",
				selector: "target",
			},
		],
	};
}

function indexedXref(): XrefOccurrenceNode {
	return {
		kind: "xref",
		syntax: "shorthand",
		raw: "<<indexed-target>>",
		target: "indexed-target",
		selector: "indexed-target",
		sourceSpan: {
			start: { line: 9, column: 3 },
			end: { line: 9, column: 21 },
		},
	};
}

function ambiguousDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(1, "duplicate-target", "First"),
			sectionNode(4, "duplicate-target", "Second"),
			sectionNode(7, "source", "Source", [
				{
					kind: "paragraph",
					text: "Ambiguous target.",
					source: { span: { startLine: 9, endLine: 9 } },
					children: [
						{
							kind: "xref",
							syntax: "shorthand",
							raw: "<<duplicate-target>>",
							target: "duplicate-target",
							selector: "duplicate-target",
							containingSectionId: "source",
							sourceSpan: {
								start: { line: 9, column: 1 },
								end: { line: 9, column: 21 },
							},
						},
					],
				},
			]),
		],
	};
}

function duplicateSourceLabelDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(1, "dup", "First"),
			sectionNode(
				4,
				"dup",
				"Second",
				[
					{
						kind: "paragraph",
						text: "Second points to target.",
						source: { span: { startLine: 6, endLine: 6 } },
						children: [
							{
								kind: "xref",
								syntax: "shorthand",
								raw: "<<target>>",
								target: "target",
								selector: "target",
								containingSectionId: "dup",
								sourceSpan: {
									start: { line: 6, column: 1 },
									end: { line: 6, column: 11 },
								},
							},
						],
					},
				],
				7,
			),
			sectionNode(8, "target", "Target"),
		],
	};
}

function documentTitlePreambleXrefDocument(): AbundantDocument {
	return {
		...baseDocument(),
		sourceText: "= Root\n\nSee <<target>>.\n\n== Target\n",
		title: {
			kind: "title",
			text: "Root",
			source: {
				line: 1,
				span: { startLine: 1, endLine: 4 },
				sourceSpan: {
					start: { line: 1, column: 1 },
					end: { line: 4, column: 1 },
				},
				raw: "= Root\n\nSee <<target>>.\n\n",
			},
		},
		children: [
			{
				kind: "paragraph",
				text: "See target.",
				source: { span: { startLine: 3, endLine: 3 } },
				children: [
					{
						kind: "xref",
						syntax: "shorthand",
						raw: "<<target>>",
						target: "target",
						selector: "target",
						sourceSpan: {
							start: { line: 3, column: 5 },
							end: { line: 3, column: 15 },
						},
					},
				],
			},
			sectionNode(5, "target", "Target"),
		],
	};
}

function sourceValueIdAliasDocument(): AbundantDocument {
	const aliasTargetXref: XrefOccurrenceNode = {
		kind: "xref",
		syntax: "macro",
		raw: "xref:rel-delivery-capacity[Evidence target]",
		target: "rel-delivery-capacity",
		selector: "rel-delivery-capacity",
		label: "Evidence target",
		containingSectionId: "delivery",
		attributes: {},
		sourceSpan: {
			start: { line: 4, column: 1 },
			end: { line: 4, column: 42 },
		},
	};
	const complexPropertyXref: XrefOccurrenceNode = {
		kind: "xref",
		syntax: "macro",
		raw: "xref:capacity[Capacity, dependency-evidence=rel-delivery-capacity]",
		target: "capacity",
		selector: "capacity",
		label: "Capacity",
		containingSectionId: "delivery",
		attributes: {
			"dependency-evidence": "rel-delivery-capacity",
		},
		sourceSpan: {
			start: { line: 5, column: 1 },
			end: { line: 5, column: 70 },
		},
	};

	return {
		...baseDocument(),
		children: [
			sectionNode(
				1,
				"delivery",
				"Delivery",
				[
					{
						kind: "paragraph",
						text: "Alias target and complex property target.",
						source: { span: { startLine: 4, endLine: 5 } },
						children: [aliasTargetXref, complexPropertyXref],
					},
					sourceValueListing("rel-delivery-capacity", 8, 11),
				],
				18,
			),
			sectionNode(20, "capacity", "Capacity"),
		],
		xrefOccurrences: [aliasTargetXref, complexPropertyXref],
		targets: [
			{
				kind: "target",
				id: "rel-delivery-capacity",
				targetType: "listing",
				idOrigin: "source",
				sourceSpan: {
					start: { line: 8, column: 1 },
					end: { line: 8, column: 25 },
				},
			},
		],
	};
}

function sourceValueListing(
	id: string,
	startLine: number,
	contentLine: number,
): ListingNode {
	return {
		kind: "listing",
		ids: [id],
		style: "source",
		language: "yaml",
		span: { startLine, endLine: startLine + 4 },
		contentSpan: { startLine: contentLine, endLine: contentLine },
		content: "evidence: true",
		metadata: [
			{
				kind: "metadata",
				metadataKind: "id",
				raw: `[#${id}]`,
				line: startLine,
				ids: [id],
			},
			{
				kind: "metadata",
				metadataKind: "attrlist",
				raw: "[source,yaml]",
				line: startLine + 1,
				attributes: { style: "source", language: "yaml" },
			},
		],
	};
}

function relPayloadDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(
				1,
				"target",
				"Target",
				[
					{
						kind: "paragraph",
						text: "Rel target.",
						source: { span: { startLine: 4, endLine: 4 } },
						children: [
							{
								kind: "xref",
								syntax: "macro",
								raw: "xref:target[Target, rel=depends-on, payload=payload-one]",
								target: "target",
								selector: "target",
								label: "Target",
								containingSectionId: "target",
								attributes: {
									rel: "depends-on",
									payload: "payload-one",
								},
								sourceSpan: {
									start: { line: 4, column: 1 },
									end: { line: 4, column: 56 },
								},
							},
						],
					},
				],
				4,
			),
		],
	};
}

function emptyRelDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(
				1,
				"target",
				"Target",
				[
					{
						kind: "paragraph",
						text: "Empty rel target.",
						source: { span: { startLine: 4, endLine: 4 } },
						children: [
							{
								kind: "xref",
								syntax: "macro",
								raw: "xref:target[Target, rel=]",
								target: "target",
								selector: "target",
								label: "Target",
								containingSectionId: "target",
								attributes: {
									rel: "",
								},
								sourceSpan: {
									start: { line: 4, column: 1 },
									end: { line: 4, column: 26 },
								},
							},
						],
					},
				],
				4,
			),
		],
	};
}

function spacedRelDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(
				1,
				"target",
				"Target",
				[
					{
						kind: "paragraph",
						text: "Spaced rel target.",
						source: { span: { startLine: 4, endLine: 4 } },
						children: [
							{
								kind: "xref",
								syntax: "macro",
								raw: 'xref:target[Target, rel="依 据"]',
								target: "target",
								selector: "target",
								label: "Target",
								containingSectionId: "target",
								attributes: {
									rel: "依 据",
								},
								sourceSpan: {
									start: { line: 4, column: 1 },
									end: { line: 4, column: 33 },
								},
							},
						],
					},
				],
				4,
			),
		],
	};
}

function payloadSelectorOnlyDocument(): AbundantDocument {
	return {
		...baseDocument(),
		children: [
			sectionNode(
				1,
				"delivery",
				"Delivery",
				[
					{
						kind: "paragraph",
						text: "Payload selector must not bind target.",
						source: { span: { startLine: 4, endLine: 4 } },
						children: [
							{
								kind: "xref",
								syntax: "macro",
								raw: "xref:missing-target[Missing, payload=delivery]",
								target: "missing-target",
								selector: "missing-target",
								label: "Missing",
								containingSectionId: "delivery",
								attributes: {
									payload: "delivery",
								},
								sourceSpan: {
									start: { line: 4, column: 1 },
									end: { line: 4, column: 47 },
								},
							},
						],
					},
				],
				4,
			),
		],
	};
}

function sameLineXrefLabelsDocument(): AbundantDocument {
	const firstXref: XrefOccurrenceNode = {
		kind: "xref",
		syntax: "shorthand",
		raw: "<<missing-a,A>>",
		target: "missing-a",
		selector: "missing-a",
		label: "A",
		sourceSpan: {
			start: { line: 3, column: 1 },
			end: { line: 3, column: 14 },
		},
	};
	const secondXref: XrefOccurrenceNode = {
		kind: "xref",
		syntax: "shorthand",
		raw: "<<missing-b,B>>",
		target: "missing-b",
		selector: "missing-b",
		label: "B",
		sourceSpan: {
			start: { line: 3, column: 12 },
			end: { line: 3, column: 25 },
		},
	};

	return {
		...baseDocument(),
		children: [
			{
				kind: "paragraph",
				text: "two same-line xrefs",
				source: { span: { startLine: 3, endLine: 3 } },
				children: [firstXref, secondXref],
			},
		],
		xrefOccurrences: [firstXref, secondXref],
	};
}

function sectionNode(
	startLine: number,
	id: string,
	title: string,
	children: AbundantDocument["children"] = [],
	endLine = startLine + 1,
): NonNullable<AbundantDocument["children"][number]> {
	return {
		kind: "section",
		level: 1,
		ids: [id],
		title,
		idOrigin: "source",
		span: { startLine, endLine },
		metadata: [
			{
				kind: "metadata",
				metadataKind: "id",
				raw: `[#${id}]`,
				line: startLine,
				ids: [id],
			},
		],
		titleSpan: {
			start: { line: startLine, column: 4 },
			end: { line: startLine, column: 4 + title.length },
		},
		children,
	};
}

function baseDocument(): AbundantDocument {
	return {
		kind: "document",
		sourcePath: referencePath,
		mode: "single-file",
		parser: { name: "@asciidoctor/core", version: "test" },
		children: [],
		targets: [],
		xrefOccurrences: [],
		anchorOccurrences: [],
		inlineLiteralOccurrences: [],
		headingInlineMetadataOccurrences: [],
		toolDiagnostics: [],
	};
}

// 字符串是投影器词表（aat:）里的名字；书的字段由调用处用 fieldPredicate 给出完整的谓词。
function predicateTerm(predicate: string | Rdf12IriTerm): Rdf12IriTerm {
	return typeof predicate === "string"
		? iriTerm(`${namespaces.aat}${predicate}`)
		: predicate;
}
