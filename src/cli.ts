#!/usr/bin/env node

import { existsSync, realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { rdf12 } from "./index";
import type { OutputFormat, ParseAbundantTreeOptions } from "./model";
import { parseAbundantTree } from "./parser";
import { formatAbundantTree, serializeAbundantTreeToJson } from "./serializers";

type CliOutputFormat = OutputFormat | "adoc" | "rdf12" | "rdf12-json-ld";
type CliMode = "single-file" | "book-entry" | "literal";

export type CliResult = {
	code: number;
	stdout: string;
	stderr: string;
};

const USAGE = `Usage:
  asciidoc-abundant-tree <file.adoc> [--json]
  asciidoc-abundant-tree <file.adoc> [--format tree|json|adoc|rdf12|rdf12-json-ld]
  asciidoc-abundant-tree <file.adoc> [--mode single-file|book-entry|literal]
  asciidoc-abundant-tree <file.adoc> [--document-root <root>]
  asciidoc-abundant-tree --serve --mode literal
  asciidoc-abundant-tree --help

Default mode is single-file. Literal mode reads a file as written: include is not expanded, every branch of a conditional is read, :leveloffset: has no effect and attribute references keep their written text. --serve --mode literal reads one JSON request per stdin line, {"path": "...", "text": "..."}, and writes one JSON line per request to stdout, {"path": "...", "document": ...} or {"path": "...", "error": "..."}; it exits when stdin ends. In book-entry mode, --document-root is the relativePath basis and path boundary; when omitted it defaults to the current working directory. JSON is a machine-friendly projection of the same TypeScript document model. ADOC output writes the parser input source; in book-entry mode that source is the include-expanded logical document. RDF 1.2 output is available as Turtle text or JSON-LD.`;

export async function runCli(args: string[]): Promise<CliResult> {
	let parsed: ReturnType<typeof parseArgs>;

	try {
		parsed = parseArgs(args);
	} catch (error) {
		return {
			code: 1,
			stdout: "",
			stderr: formatError(error),
		};
	}

	if (parsed.help) {
		return {
			code: 0,
			stdout: USAGE,
			stderr: "",
		};
	}

	if (parsed.serve) {
		return {
			code: 1,
			stdout: "",
			stderr: "--serve reads requests from stdin; run it as a process.",
		};
	}

	if (parsed.sourcePath === undefined) {
		return {
			code: 1,
			stdout: "",
			stderr: `${USAGE}\n\nMissing input file.`,
		};
	}

	const inputPath = resolve(parsed.sourcePath);
	const documentRoot = resolve(parsed.documentRoot ?? process.cwd());

	if (parsed.mode !== "book-entry" && !existsSync(inputPath)) {
		return {
			code: 1,
			stdout: "",
			stderr: `Input file not found: ${parsed.sourcePath}`,
		};
	}

	try {
		if (
			parsed.mode === "book-entry" &&
			isOutsideRoot(documentRoot, inputPath)
		) {
			return {
				code: 1,
				stdout: "",
				stderr: `Input source path is outside documentRoot: ${inputPath}`,
			};
		}
		if (
			isRdf12Format(parsed.format) &&
			isOutsideRoot(documentRoot, inputPath)
		) {
			return {
				code: 1,
				stdout: "",
				stderr: `Input source path is outside document root: ${inputPath}`,
			};
		}
		const document = await parseAbundantTree(
			parserOptions(parsed, inputPath, documentRoot),
		);
		if (parsed.format === "rdf12") {
			const projection = rdf12(document, { documentRoot });
			return {
				code: 0,
				stdout: projection.ttl,
				stderr: "",
			};
		}
		if (parsed.format === "rdf12-json-ld") {
			const projection = rdf12(document, { documentRoot });
			return {
				code: 0,
				stdout: projection.jsonLd,
				stderr: "",
			};
		}
		if (parsed.format === "adoc") {
			return {
				code: 0,
				stdout: document.sourceText ?? "",
				stderr: "",
			};
		}
		return {
			code: 0,
			stdout:
				parsed.format === "json"
					? `${JSON.stringify(serializeAbundantTreeToJson(document), null, 2)}\n`
					: `${formatAbundantTree(document)}\n`,
			stderr: "",
		};
	} catch (error) {
		return {
			code: 1,
			stdout: "",
			stderr: formatError(error),
		};
	}
}

function parseArgs(args: string[]): {
	help: boolean;
	serve: boolean;
	sourcePath: string | undefined;
	format: CliOutputFormat;
	mode: CliMode;
	documentRoot: string | undefined;
} {
	let help = false;
	let serve = false;
	let sourcePath: string | undefined;
	let format: CliOutputFormat = "tree";
	let mode: CliMode = "single-file";
	let documentRoot: string | undefined;

	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];

		if (arg === undefined) {
			continue;
		}

		if (arg === "--help" || arg === "-h") {
			help = true;
			continue;
		}

		if (arg === "--serve") {
			serve = true;
			continue;
		}

		if (arg === "--json") {
			format = "json";
			continue;
		}

		if (arg === "--format") {
			const next = args[index + 1];
			requireOptionValue(next, "--format");
			if (
				next !== "tree" &&
				next !== "json" &&
				next !== "adoc" &&
				next !== "rdf12" &&
				next !== "rdf12-json-ld"
			) {
				throw new Error(
					`Unsupported format: ${next}. Expected tree, json, adoc, rdf12, or rdf12-json-ld.`,
				);
			}
			format = next;
			index += 1;
			continue;
		}

		if (arg === "--mode") {
			const next = args[index + 1];
			requireOptionValue(next, "--mode");
			if (
				next !== "single-file" &&
				next !== "book-entry" &&
				next !== "literal"
			) {
				throw new Error(
					`Unsupported mode: ${next}. Expected single-file, book-entry, or literal.`,
				);
			}
			mode = next;
			index += 1;
			continue;
		}

		if (arg === "--document-root") {
			const next = args[index + 1];
			requireOptionValue(next, "--document-root");
			documentRoot = next;
			index += 1;
			continue;
		}

		if (arg.startsWith("-")) {
			throw new Error(`Unknown argument: ${arg}`);
		}

		if (!sourcePath) {
			sourcePath = arg;
			continue;
		}

		throw new Error(`Unexpected extra argument: ${arg}`);
	}

	if (serve && mode !== "literal") {
		throw new Error("--serve requires --mode literal.");
	}
	if (serve && sourcePath !== undefined) {
		throw new Error("--serve reads its files from stdin; do not pass a file.");
	}
	if (
		mode === "literal" &&
		(format === "rdf12" || format === "rdf12-json-ld")
	) {
		throw new Error("--mode literal has no RDF 1.2 output.");
	}

	return { help, serve, sourcePath, format, mode, documentRoot };
}

// 连读（09 号书第 13 章「连读」）：stdin 一行一个请求，stdout 对每个请求交回一行，按请求的先后。一个进程读一批文件，
// Node 启动与导入只付一次。读失败的请求交回 error，下一个照常读；stderr 不写。
export async function serveLiteral(
	input: Readable,
	output: Writable,
): Promise<void> {
	const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
	for await (const line of lines) {
		if (line.trim() === "") {
			continue;
		}
		output.write(`${JSON.stringify(await serveRequest(line))}\n`);
	}
}

async function serveRequest(line: string): Promise<{
	path: string | null;
	document?: unknown;
	error?: string;
}> {
	let path: string | null = null;
	try {
		const request: unknown = JSON.parse(line);
		if (request === null || typeof request !== "object") {
			throw new Error(
				'A request is a JSON object {"path": "...", "text": "..."}.',
			);
		}
		const { path: requestPath, text } = request as Record<string, unknown>;
		if (typeof requestPath === "string") {
			path = requestPath;
		}
		if (typeof requestPath !== "string" || typeof text !== "string") {
			throw new Error('A request needs a string "path" and a string "text".');
		}
		const document = await parseAbundantTree({
			sourcePath: requestPath,
			sourceText: text,
			mode: "literal",
		});
		return { path, document: serializeAbundantTreeToJson(document) };
	} catch (error) {
		return { path, error: formatError(error) };
	}
}

function requireOptionValue(
	value: string | undefined,
	optionName: string,
): asserts value is string {
	if (!value || value.startsWith("-")) {
		throw new Error(`${optionName} requires a value`);
	}
}

function parserOptions(
	parsed: ReturnType<typeof parseArgs>,
	inputPath: string,
	documentRoot: string,
): ParseAbundantTreeOptions {
	if (parsed.mode === "book-entry") {
		return {
			sourcePath: inputPath,
			mode: "book-entry",
			documentRoot,
		};
	}
	if (parsed.mode === "literal") {
		return { sourcePath: inputPath, mode: "literal" };
	}
	return {
		sourcePath: inputPath,
		mode: "single-file",
	};
}

function isRdf12Format(format: CliOutputFormat): boolean {
	return format === "rdf12" || format === "rdf12-json-ld";
}

function isOutsideRoot(documentRoot: string, sourcePath: string): boolean {
	const relativePath = relative(documentRoot, sourcePath);
	return relativePath === ".." || relativePath.startsWith(`..${sep}`);
}

function formatError(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}

	return "Unknown error";
}

// 被直接运行时才跑 CLI。经符号链接运行（pnpm 的 link: 把包链进 node_modules）时，argv[1] 是链接路径，
// import.meta.url 是真实路径，两边都取真实路径再比。
export function isDirectRun(
	argvPath: string | undefined,
	moduleUrl: string = import.meta.url,
): boolean {
	if (argvPath === undefined) {
		return false;
	}
	try {
		return realpathSync(argvPath) === realpathSync(fileURLToPath(moduleUrl));
	} catch {
		return false;
	}
}

// 带 --serve 的命令行：参数读对了才开始读 stdin；--help 只交回用法，不等 stdin。
export async function runServing(
	args: string[],
	input: Readable,
	output: Writable,
): Promise<CliResult> {
	let help: boolean;
	try {
		help = parseArgs(args).help;
	} catch (error) {
		return { code: 1, stdout: "", stderr: formatError(error) };
	}
	if (help) {
		return { code: 0, stdout: USAGE, stderr: "" };
	}
	await serveLiteral(input, output);
	return { code: 0, stdout: "", stderr: "" };
}

/* c8 ignore start */
if (isDirectRun(process.argv[1])) {
	const args = process.argv.slice(2);
	const result = args.includes("--serve")
		? await runServing(args, process.stdin, process.stdout)
		: await runCli(args);
	if (result.stdout) {
		process.stdout.write(
			result.stdout.endsWith("\n") ? result.stdout : `${result.stdout}\n`,
		);
	}
	if (result.stderr) {
		process.stderr.write(
			result.stderr.endsWith("\n") ? result.stderr : `${result.stderr}\n`,
		);
	}
	process.exitCode = result.code;
}
/* c8 ignore end */
