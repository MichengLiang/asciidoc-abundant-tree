import {
	Extensions,
	loadFile,
	type PreprocessorReader,
} from "@asciidoctor/core";
import {
	type AsciidoctorAdapter,
	type AsciidoctorBlock,
	createAsciidoctorAdapter,
	createExtensionRegistry,
	type OfficialIncludes,
	xrefProbeLoadOptions,
} from "./asciidoctor-adapter";
import {
	type ResolvedInclude,
	registerIncludeResolvers,
} from "./book-entry/include-resolvers";
import type { ReaderLineCursor } from "./book-entry/line-origin-model";
import { includeDirectivePattern } from "./book-entry/reader-directive-patterns";
import type { IncludeResolver } from "./model";

// 只在 Node 上用的这一层：从文件加载（single-file）与逐行读官方 Reader 的预处理输出（book-entry）。
// 与 asciidoctor-adapter.ts 分开，因为 4.x 的浏览器构建不导出 loadFile。

export type OfficialReaderLine = {
	readonly text: string;
	readonly cursor: ReaderLineCursor;
	// 这一行在源文里的出处（出处补丁按行携带）：Reader 补出来的行（leveloffset 前后的属性行与空行）没有出处。
	readonly origin: ReaderLineOrigin | null;
	readonly push: ReaderPush;
};

export type ReaderLineOrigin = {
	readonly file: string;
	readonly line: number;
};

// 官方读掉的一条 include 指令行：它的出处与原文。
export type ReaderIncludeDirective = {
	readonly text: string;
	readonly origin: ReaderLineOrigin;
};

// 这一行出自官方 Reader 的哪一次推入。include 每展开一次，Reader 就把当时的状态压进 includeStack，压进去的
// 帧对象每次都是新的，所以以栈顶帧的身份区分推入：紧挨着两次引入同一个文件也分得开，leveloffset 补的前后
// 两行也落在这次推入里。行号不能拿来分界：一次推入的行号从首条选中行逐行累加，选取有空隙时就对不上源行。
// depth 是 includeStack 的深度，根文档为 0、id 为 0。
// 宿主登记的解析器认领的 include，推入上带着解析器交回的来源。
export type ReaderPush = {
	readonly id: number;
	readonly depth: number;
	readonly resolved?: ResolvedInclude;
	// 引起这次推入的 include 指令；根文档没有。
	readonly directive?: ReaderIncludeDirective;
};

// 官方 Reader 展开 include 的结果：逐行的输出，以及展开时登记下的 catalog.includes。逻辑文档交给官方解析时要带上
// 这张表，官方才把指向被拼进来的文件的 xref 认作本文档（10 号书「Asciidoctor 调用」）。
export type OfficialPreprocessing = {
	readonly lines: readonly OfficialReaderLine[];
	// 官方读掉、却没有推入任何行的 include 指令：选取为空、可选的文件不存在、解析器交回空文本。被条件指令排除的
	// 指令官方不读，不在这里。
	readonly unpushedDirectives: readonly ReaderIncludeDirective[];
	readonly includes: OfficialIncludes;
};

export type AsciidoctorFileAdapter = AsciidoctorAdapter & {
	loadFile(sourcePath: string): Promise<AsciidoctorBlock>;
	readPreprocessedLines(options: {
		readonly sourcePath: string;
		readonly baseDir: string;
		readonly attributes?: Record<string, unknown> | undefined;
		readonly includeResolution?: {
			readonly resolvers: readonly IncludeResolver[];
			readonly documentRoot: string;
		};
	}): Promise<OfficialPreprocessing>;
};

export function createAsciidoctorFileAdapter(): AsciidoctorFileAdapter {
	const extensionRegistry = createExtensionRegistry();
	return {
		...createAsciidoctorAdapter(extensionRegistry),
		async loadFile(sourcePath) {
			const probing = xrefProbeLoadOptions();
			const document = (await loadFile(sourcePath, {
				safe: "secure",
				sourcemap: true,
				to_file: false,
				extension_registry: extensionRegistry,
				converter: probing.converter,
			})) as unknown as AsciidoctorBlock;
			probing.register(document);
			return document;
		},
		async readPreprocessedLines(options) {
			const resolutions = new WeakMap<object, ResolvedInclude>();
			const registry = Extensions.create();
			if (options.includeResolution) {
				registerIncludeResolvers(
					registry,
					options.includeResolution.resolvers,
					options.includeResolution.documentRoot,
					resolutions,
				);
			}
			const document = await loadFile(options.sourcePath, {
				// Book-entry preprocessing prevalidates every local include against its
				// documentRoot. The Reader still needs unsafe mode here because Asciidoctor
				// safe mode treats legal `..` includes inside that root as jail ancestors.
				safe: "unsafe",
				base_dir: options.baseDir,
				sourcemap: true,
				parse: false,
				to_file: false,
				attributes: options.attributes ?? {},
				extension_registry: registry,
			});
			const reader = document.getReader() as PreprocessorReader & TracedReader;
			const lines: OfficialReaderLine[] = [];
			const pushIds = new WeakMap<object, number>();
			const pushDirectives = new Map<number, ReaderIncludeDirective>();
			const unpushedDirectives: ReaderIncludeDirective[] = [];
			let pending: ReaderIncludeDirective[] = [];
			let traced = 0;
			let pushes = 0;
			while (true) {
				const before = readerCursorEvidence(reader.getCursor());
				const text = await reader.readLine();
				// 这次读进来时官方读掉的 include 指令（出处补丁的已读记录里标为 directive 的行）。
				for (const entry of reader._shifted.slice(traced)) {
					if (
						entry.directive &&
						entry.origin &&
						includeDirectivePattern.test(entry.text)
					) {
						pending.push({ text: entry.text, origin: entry.origin });
					}
				}
				traced = reader._shifted.length;
				if (text === undefined || text === null) {
					break;
				}
				const after = readerCursorEvidence(reader.getCursor());
				// 读完这一行之后的栈就是这一行所在的推入：Reader 在读下一行时才弹出读尽的推入。
				const stack: readonly object[] = reader.includeStack;
				// 这次新压进栈的推入，自底向上依次由最近读掉的那几条指令引起：被引入文件的第一行又是 include 时，
				// 一次 readLine 里会压进几层。更早读掉的指令没有推入任何行。
				const fresh = stack.filter((pushed) => !pushIds.has(pushed));
				if (fresh.length > 0) {
					const causes = pending.splice(
						Math.max(0, pending.length - fresh.length),
					);
					unpushedDirectives.push(...pending);
					pending = [];
					const offset = fresh.length - causes.length;
					fresh.forEach((pushed, index) => {
						pushes += 1;
						pushIds.set(pushed, pushes);
						const cause = causes[index - offset];
						if (cause) pushDirectives.set(pushes, cause);
					});
				}
				const frame = stack.at(-1);
				const id = frame ? (pushIds.get(frame) ?? 0) : 0;
				const resolved = frame ? resolutions.get(frame) : undefined;
				const directive = pushDirectives.get(id);
				lines.push({
					text,
					cursor: cursorForReturnedReaderLine(before, after),
					origin: reader.lastOrigin,
					push: {
						id,
						depth: stack.length,
						...(resolved ? { resolved } : {}),
						...(directive ? { directive } : {}),
					},
				});
			}
			unpushedDirectives.push(...pending);
			return {
				lines,
				unpushedDirectives,
				includes: { ...document.catalog.includes },
			};
		},
	};
}

// 出处补丁给 Reader 加的读取口（patches/@asciidoctor__core）：已读记录逐行带着出处与原文，预处理指令行另有标记。
type TracedReader = {
	readonly lastOrigin: ReaderLineOrigin | null;
	readonly _shifted: readonly {
		readonly origin: ReaderLineOrigin | null;
		readonly text: string;
		readonly directive: boolean;
	}[];
};

function readerCursorEvidence(
	cursor: ReturnType<PreprocessorReader["getCursor"]>,
): ReaderLineCursor {
	return definedReaderCursor({
		file: cursor.getFile(),
		directory: cursor.getDirectory(),
		path: cursor.getPath(),
		lineNumber: cursor.getLineNumber(),
	});
}

function definedReaderCursor(cursor: ReaderLineCursor): ReaderLineCursor {
	return {
		...(typeof cursor.file === "string" ? { file: cursor.file } : {}),
		...(typeof cursor.directory === "string"
			? { directory: cursor.directory }
			: {}),
		...(typeof cursor.path === "string" ? { path: cursor.path } : {}),
		...(typeof cursor.lineNumber === "number"
			? { lineNumber: cursor.lineNumber }
			: {}),
	};
}

function cursorForReturnedReaderLine(
	before: ReaderLineCursor,
	after: ReaderLineCursor,
): ReaderLineCursor {
	if (
		before.file === after.file &&
		before.lineNumber !== undefined &&
		after.lineNumber === before.lineNumber + 1
	) {
		return before;
	}
	// The first line emitted from an include is only discoverable after Reader
	// enters the target file; the post-read cursor then points one line ahead.
	if (after.lineNumber !== undefined && after.lineNumber > 1) {
		return definedReaderCursor({
			...after,
			lineNumber: after.lineNumber - 1,
		});
	}
	return before;
}
