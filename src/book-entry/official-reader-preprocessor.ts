import { existsSync, readFileSync } from "node:fs";
import type {
	AsciidoctorFileAdapter,
	OfficialReaderLine,
	ReaderIncludeDirective,
} from "../asciidoctor-file-adapter";
import type { IncludeResolver } from "../model";
import {
	createIdentityColumnMap,
	createIndentOffsetColumnMap,
} from "./column-map";
import type { BookEntryDiagnostic } from "./diagnostics";
import { constructionError } from "./diagnostics";
import {
	hasOptionalSurface,
	type IncludeAttributes,
	indentSurface,
	parseIncludeAttributes,
	selectionSurface,
} from "./include-attribute-model";
import { claimingResolver } from "./include-resolvers";
import {
	assertSourceAwareLogicalDocumentInvariants,
	type IncludeDirectiveEvidence,
	type IncludeSelector,
	type LogicalLineRecord,
	type SourceAwareLogicalDocument,
} from "./line-origin-model";
import { buildParserSafeLogicalText } from "./parser-safe-logical-text";
import {
	normalizeDocumentRoot,
	relativePathWithinDocumentRoot,
	resolveEntryPath,
	resolveIncludeTarget,
} from "./path-boundary";
import {
	classifyReaderBoundaryDiagnostic,
	isUriTarget,
	readerPreprocessingOptions,
} from "./reader-boundary-policy";
import { includeDirectivePattern } from "./reader-directive-patterns";
import { createSourceSet } from "./source-set";

export type PreprocessBookEntryOptions = {
	readonly adapter: AsciidoctorFileAdapter;
	readonly sourcePath: string;
	readonly documentRoot: string;
	readonly attributes?: Record<string, unknown> | undefined;
	readonly includeResolvers?: readonly IncludeResolver[] | undefined;
};

type IncludeDirective = {
	readonly target: string;
	readonly attrlist: string;
	readonly escaped: boolean;
};

const asciidocExtensionPattern = /\.(?:adoc|asciidoc|asc|ad|txt)$/u;

function validateIncludeGraph(
	absolutePath: string,
	documentRoot: string,
	stack: string[],
	includeResolvers: readonly IncludeResolver[],
): void {
	const cycleStart = stack.indexOf(absolutePath);
	if (cycleStart !== -1) {
		const cycle = [...stack.slice(cycleStart), absolutePath];
		throw constructionError(
			"include.cycle",
			`Include graph contains a cycle: ${cycle.join(" -> ")}.`,
		);
	}
	const nextStack = [...stack, absolutePath];
	for (const line of authoredTextLines(readFileSync(absolutePath, "utf8"))) {
		const directive = parseReaderIncludeDirective(line);
		if (!directive || directive.escaped) {
			continue;
		}
		// 解析器认领的 directive 不指向文件：存在与边界由解析器交回的来源决定，在 Reader 推入时检查。
		if (claimingResolver(includeResolvers, directive.target)) {
			continue;
		}
		const attributes = parseIncludeAttributes(directive.attrlist);
		if (attributes.classification === "unmapped") {
			continue;
		}
		if (isUriTarget(directive.target) || directive.target.includes("{")) {
			throwDiagnostic(
				classifyReaderBoundaryDiagnostic({
					target: directive.target,
					attrlist: directive.attrlist,
					containingFilePath: absolutePath,
					documentRoot,
					missing: false,
				}),
			);
		}
		const includePath = resolveIncludeTarget(absolutePath, directive.target);
		try {
			relativePathWithinDocumentRoot(documentRoot, includePath);
		} catch {
			throwDiagnostic(
				classifyReaderBoundaryDiagnostic({
					target: directive.target,
					attrlist: directive.attrlist,
					containingFilePath: absolutePath,
					documentRoot,
					missing: false,
				}),
			);
		}
		if (!existsSync(includePath)) {
			if (hasOptionalSurface(attributes)) {
				continue;
			}
			throwDiagnostic(
				classifyReaderBoundaryDiagnostic({
					target: directive.target,
					attrlist: directive.attrlist,
					containingFilePath: absolutePath,
					documentRoot,
					missing: true,
				}),
			);
		}
		// 被引入的非 AsciiDoc 文件，Reader 不处理其中的指令（10 号书「字面指令行」），里面字面写着的
		// include:: 不是图的一部分；入口文件不论扩展名都处理。选取引入的目标不在这里递归：选取可能排除其中的
		// include，官方真正读到的那些在 Reader 推入时检查。
		if (
			selectionSurface(attributes) ||
			!asciidocExtensionPattern.test(includePath)
		) {
			continue;
		}
		validateIncludeGraph(
			includePath,
			documentRoot,
			nextStack,
			includeResolvers,
		);
	}
}

export async function preprocessBookEntryWithOfficialReader(
	options: PreprocessBookEntryOptions,
): Promise<SourceAwareLogicalDocument> {
	const entryPath = resolveEntryPath(options.sourcePath);
	const documentRoot = normalizeDocumentRoot(options.documentRoot);
	relativePathWithinDocumentRoot(documentRoot, entryPath);
	if (!existsSync(entryPath)) {
		throw constructionError(
			"entry.missing-source",
			`Entry source file does not exist: ${entryPath}.`,
		);
	}
	const includeResolvers = options.includeResolvers ?? [];
	validateIncludeGraph(entryPath, documentRoot, [], includeResolvers);
	const official = await options.adapter.readPreprocessedLines({
		...readerPreprocessingOptions({
			sourcePath: entryPath,
			attributes: options.attributes,
		}),
		includeResolution: { resolvers: includeResolvers, documentRoot },
	});
	const sourceSet = createSourceSet({ documentRoot });
	sourceSet.registerFile(entryPath);
	const diagnostics: BookEntryDiagnostic[] = [];
	const optionalIncludes: IncludeDirectiveEvidence[] = [];
	const records: LogicalLineRecord[] = [];

	// 官方读掉却没有推入行的指令：缺失的可选文件记为 optional include，选取为空报一条 warning。
	for (const directive of official.unpushedDirectives) {
		const checked = checkDirective(directive, documentRoot, includeResolvers);
		diagnostics.push(...checked.diagnostics);
		if (checked.kind !== "file") {
			continue;
		}
		if (!existsSync(checked.includePath)) {
			optionalIncludes.push(checked.evidence);
		} else if (checked.selector) {
			diagnostics.push({
				level: "warning",
				code: "origin-map.selection-mismatch",
				message: `Include '${relativePathWithinDocumentRoot(documentRoot, checked.includePath)}' at ${checked.evidence.relativePath}:${checked.evidence.sourceLine} with ${selectorSurface(checked.selector)} selects no source lines.`,
			});
		}
	}

	// 逐条照官方 Reader 的输出登记：每一行带着它的出处（出处补丁，09 号书「官方读进的范围」）。
	const pushes = new Map<number, PushReading>();
	const mismatches = new Map<number, Mismatch>();
	let skippingDepth: number | undefined;
	for (const line of official.lines) {
		if (skippingDepth !== undefined && line.push.depth > skippingDepth) {
			continue;
		}
		skippingDepth = undefined;
		const push = readPush(
			line,
			pushes,
			documentRoot,
			includeResolvers,
			diagnostics,
		);
		if (push.rejected) {
			// 属性 aat 不映射的 include：它的输出（连同嵌套的推入）不进 logical document。
			skippingDepth = line.push.depth - 1;
			continue;
		}
		const sourceFile = line.origin
			? sourceSet.registerFile(line.origin.file)
			: undefined;
		const originText =
			line.origin && sourceFile
				? (sourceFile.lineTable.lines[line.origin.line - 1]?.text ?? "")
				: undefined;
		// 官方原地替换掉的 include 指令（不能读的 URI、缺失的文件……）：交出来的是替换文字，指令本身照样分类。
		if (
			line.origin &&
			originText !== undefined &&
			line.text !== originText.trimEnd() &&
			isUnescapedIncludeDirective(originText)
		) {
			const checked = checkDirective(
				{ text: originText, origin: line.origin },
				documentRoot,
				includeResolvers,
			);
			diagnostics.push(...checked.diagnostics);
			if (checked.kind === "rejected") {
				continue;
			}
		}
		// 一行对不上以后，这次推入余下的行也不再可信：宿主交回的文本可能整段错位，`}`、空行这类行会碰巧与源文相同。
		if (
			mismatches.has(line.push.id) ||
			(line.origin &&
				originText !== undefined &&
				!readsAsSource(line.text, originText, push))
		) {
			records.push(
				degradedRecord(
					line,
					records.length + 1,
					mismatchOf(line, mismatches, documentRoot, push),
				),
			);
			continue;
		}
		records.push(lineRecord(line, push, records.length + 1, sourceSet));
	}
	for (const mismatch of mismatches.values()) {
		mismatch.diagnostic.message = mismatch.message(mismatch.count);
		diagnostics.push(mismatch.diagnostic);
	}

	const safe = buildParserSafeLogicalText(records);
	const document: SourceAwareLogicalDocument = {
		entryPath,
		documentRoot,
		logicalText: safe.text,
		lines: safe.lineRecords,
		sourceFiles: sourceSet.records(),
		officialIncludes: official.includes,
		diagnostics,
		...(optionalIncludes.length > 0 ? { optionalIncludes } : {}),
	};
	assertSourceAwareLogicalDocumentInvariants(document);
	return document;
}

// 一次推入怎样登记它的行：引起它的指令选了哪些行、加了多少缩进，或由哪个解析器交回。
type PushReading = {
	readonly rejected: boolean;
	readonly selector?: IncludeSelector;
	readonly indent?: ReturnType<typeof indentSurface>;
};

function readPush(
	line: OfficialReaderLine,
	pushes: Map<number, PushReading>,
	documentRoot: string,
	includeResolvers: readonly IncludeResolver[],
	diagnostics: BookEntryDiagnostic[],
): PushReading {
	const known = pushes.get(line.push.id);
	if (known) {
		return known;
	}
	const directive = line.push.directive;
	let reading: PushReading = { rejected: false };
	if (directive) {
		const checked = checkDirective(directive, documentRoot, includeResolvers);
		diagnostics.push(...checked.diagnostics);
		const indent = indentSurface(checked.attributes);
		reading = {
			rejected: checked.kind === "rejected",
			...(line.push.resolved
				? { selector: { kind: "resolver", target: line.push.resolved.target } }
				: checked.kind === "file" && checked.selector
					? { selector: checked.selector }
					: {}),
			...(indent ? { indent } : {}),
		};
	}
	pushes.set(line.push.id, reading);
	return reading;
}

type CheckedDirective =
	| {
			readonly kind: "resolver" | "rejected";
			readonly attributes: IncludeAttributes;
			readonly diagnostics: readonly BookEntryDiagnostic[];
	  }
	| {
			readonly kind: "file";
			readonly attributes: IncludeAttributes;
			readonly diagnostics: readonly BookEntryDiagnostic[];
			readonly includePath: string;
			readonly selector: ReturnType<typeof selectionSurface>;
			readonly evidence: IncludeDirectiveEvidence;
	  };

// 官方读掉的一条 include 指令：照 10 号书「Reader 边界」分类，越界、URI、带属性引用的目标与缺失的非可选文件
// 都是构建错误；属性 aat 不映射的 include 不进 logical document。
function checkDirective(
	directive: ReaderIncludeDirective,
	documentRoot: string,
	includeResolvers: readonly IncludeResolver[],
): CheckedDirective {
	const parsed = parseReaderIncludeDirective(directive.text);
	const target = parsed?.target ?? "";
	const attributes = parseIncludeAttributes(parsed?.attrlist ?? "");
	const containingFilePath = directive.origin.file;
	if (claimingResolver(includeResolvers, target)) {
		return { kind: "resolver", attributes, diagnostics: [] };
	}
	if (attributes.classification === "unmapped") {
		return {
			kind: "rejected",
			attributes,
			diagnostics: attributes.diagnostics,
		};
	}
	const boundary = (missing: boolean) =>
		throwDiagnostic(
			classifyReaderBoundaryDiagnostic({
				target,
				attrlist: parsed?.attrlist ?? "",
				containingFilePath,
				documentRoot,
				missing,
			}),
		);
	if (isUriTarget(target) || target.includes("{")) {
		boundary(false);
	}
	const includePath = resolveIncludeTarget(containingFilePath, target);
	try {
		relativePathWithinDocumentRoot(documentRoot, includePath);
	} catch {
		boundary(false);
	}
	if (!existsSync(includePath) && !hasOptionalSurface(attributes)) {
		boundary(true);
	}
	return {
		kind: "file",
		attributes,
		diagnostics: attributes.diagnostics,
		includePath,
		selector: selectionSurface(attributes),
		evidence: {
			absolutePath: containingFilePath,
			relativePath: relativePathWithinDocumentRoot(
				documentRoot,
				containingFilePath,
			),
			sourceLine: directive.origin.line,
			target,
			attrlist: attributes.raw,
		},
	};
}

function lineRecord(
	line: OfficialReaderLine,
	push: PushReading,
	logicalLine: number,
	sourceSet: ReturnType<typeof createSourceSet>,
): LogicalLineRecord {
	if (!line.origin) {
		// Reader 补出来的行：leveloffset 推入前后的属性行与空行（Reader 的 pushInclude）。
		if (line.text === "" || line.text.startsWith(":leveloffset")) {
			return {
				kind: "generated-control",
				logicalLine,
				text: line.text,
				generatedKind:
					line.text === ":leveloffset!:"
						? "leveloffset-pop"
						: "leveloffset-push",
			};
		}
		return {
			kind: "degraded",
			logicalLine,
			text: line.text,
			evidence: line.cursor,
			diagnostic: {
				level: "warning",
				code: "source-coordinate.degraded-line",
				message:
					"Official Reader emitted a line without source mapping evidence.",
			},
		};
	}
	const sourceFile = sourceSet.registerFile(line.origin.file);
	const origin = {
		absolutePath: sourceFile.absolutePath,
		relativePath: sourceFile.relativePath,
		sourceLine: line.origin.line,
	};
	const originText =
		sourceFile.lineTable.lines[line.origin.line - 1]?.text ?? "";
	if (push.indent && line.text !== originText) {
		return {
			kind: "transformed-source",
			logicalLine,
			text: line.text,
			originText,
			origin,
			transform: { kind: "indent", columns: push.indent.columns },
			columnMap: createIndentOffsetColumnMap({
				insertedColumns: Math.max(0, push.indent.columns),
			}),
		};
	}
	if (push.selector) {
		return {
			kind: "selected-source",
			logicalLine,
			text: line.text,
			origin,
			selector: push.selector,
			columnMap: createIdentityColumnMap(),
		};
	}
	return {
		kind: "source-preserving",
		logicalLine,
		text: line.text,
		origin,
		columnMap: createIdentityColumnMap(),
	};
}

// 官方交出的行与它的出处那一行源文是同一行：官方读 AsciiDoc 文件时去掉行尾空白，indent 改行首，转义的指令去掉反斜杠。
function readsAsSource(
	text: string,
	originText: string,
	push: PushReading,
): boolean {
	const official = text.trimEnd();
	const source = originText.trimEnd();
	return (
		official === source ||
		text === originText ||
		(push.indent !== undefined &&
			official.trimStart() === source.trimStart()) ||
		(source.startsWith("\\") && official === source.slice(1))
	);
}

function isUnescapedIncludeDirective(text: string): boolean {
	return parseReaderIncludeDirective(text)?.escaped === false;
}

type Mismatch = {
	count: number;
	readonly diagnostic: {
		level: "warning";
		code: "origin-map.selection-mismatch";
		message: string;
	};
	readonly message: (count: number) => string;
};

// 官方交出的行与出处对不上（宿主的解析器交回的文本不是来源的原文）：这一行没有可信的坐标，登记为 degraded，
// 每次推入汇总一条 warning（10 号书「宿主登记的 include 解析器」）。
function mismatchOf(
	line: OfficialReaderLine,
	mismatches: Map<number, Mismatch>,
	documentRoot: string,
	push: PushReading,
): Mismatch {
	const known = mismatches.get(line.push.id);
	if (known) {
		known.count += 1;
		return known;
	}
	const directive = line.push.directive;
	const target = line.origin
		? relativePathWithinDocumentRoot(documentRoot, line.origin.file)
		: "?";
	const site = directive
		? `${relativePathWithinDocumentRoot(documentRoot, directive.origin.file)}:${directive.origin.line}`
		: "the entry";
	const how = push.selector ? ` with ${selectorSurface(push.selector)}` : "";
	const mismatch: Mismatch = {
		count: 1,
		diagnostic: {
			level: "warning",
			code: "origin-map.selection-mismatch",
			message: "",
		},
		message: (count) =>
			`Include '${target}' at ${site}${how}: the selected source lines do not line up with the official Reader output; ${count} line(s) are left without source coordinates.`,
	};
	mismatches.set(line.push.id, mismatch);
	return mismatch;
}

function degradedRecord(
	line: OfficialReaderLine,
	logicalLine: number,
	mismatch: Mismatch,
): LogicalLineRecord {
	return {
		kind: "degraded",
		logicalLine,
		text: line.text,
		evidence: line.cursor,
		diagnostic: mismatch.diagnostic,
	};
}

function selectorSurface(selector: IncludeSelector): string {
	switch (selector.kind) {
		case "tag":
			return `tag=${selector.name}`;
		case "resolver":
			return `the resolver for ${selector.target}`;
		default:
			return `${selector.kind}=${selector.expression}`;
	}
}

function throwDiagnostic(diagnostic: BookEntryDiagnostic): never {
	throw constructionError(
		diagnostic.code,
		diagnostic.message,
		diagnostic.source,
	);
}

function parseReaderIncludeDirective(
	line: string,
): IncludeDirective | undefined {
	const match = includeDirectivePattern.exec(line);
	if (!match?.groups) {
		return undefined;
	}
	return {
		target: match.groups.target ?? "",
		attrlist: match.groups.attrlist ?? "",
		escaped: match.groups.escape === "\\",
	};
}

function authoredTextLines(sourceText: string): readonly string[] {
	const lines = sourceText.split(/\r?\n/u);
	if (sourceText.endsWith("\n") && lines.at(-1) === "") {
		return lines.slice(0, -1);
	}
	return lines;
}
